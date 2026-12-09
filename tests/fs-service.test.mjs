import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  assertSafePath,
  createEntry,
  getWorkspaceGitStatus,
  listDirectory,
  readFilePreview,
  readRawImage,
  renameEntry,
  resolveWorkspaces,
  searchContent,
  searchFiles,
  trashEntry,
  writeFileContent,
} from '../sidecars/panel/fs-service.mjs';
import { renderMarkdown } from '../sidecars/panel/markdown-renderer.mjs';
import {
  detectLanguage,
  highlightCode,
} from '../sidecars/panel/syntax-highlighter.mjs';

function makeTmpDir(prefix = 'file-tree-test-') {
  return mkdtempSync(join(tmpdir(), prefix));
}

test('1. Multi-workspace resolution, empty fallback & path traversal / symlink protection', () => {
  const base = makeTmpDir();
  try {
    const repo1 = join(base, 'repo1');
    const repo2 = join(base, 'repo2');
    const outside = join(base, 'outside');
    mkdirSync(repo1);
    mkdirSync(repo2);
    mkdirSync(outside);
    writeFileSync(join(outside, 'secret.txt'), 'secret');
    symlinkSync(join(outside, 'secret.txt'), join(repo1, 'evil-link.txt'));

    // Empty workspaces must return []
    assert.deepEqual(resolveWorkspaces([], []), []);

    const list = resolveWorkspaces(
      [pathToFileURL(repo1).href, pathToFileURL(repo1).href],
      [`${repo2}/`, join(base, 'nonexistent')]
    );
    assert.equal(list.length, 2);
    assert.equal(list[0].isExtra, false);
    assert.equal(list[1].isExtra, true);
    assert.equal(list[1].rawInput, `${repo2}/`);
    assert.equal(list[1].rootPath.endsWith('/'), false);

    assert.throws(() => assertSafePath(repo1, '../outside/secret.txt'), /目录穿越/);
    assert.throws(() => assertSafePath(repo1, '/etc/passwd'), /绝对路径/);
    assert.throws(
      () => assertSafePath(repo1, 'evil-link.txt', { mustExist: true }),
      /符号链接指向工作区外部/
    );
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('2. Directory listing sorting, hidden filter & Git status aggregation', async () => {
  const base = makeTmpDir();
  try {
    const repo = join(base, 'proj');
    mkdirSync(join(repo, 'src', 'service'), { recursive: true });
    mkdirSync(join(repo, 'node_modules', 'pkg'), { recursive: true });
    writeFileSync(join(repo, 'README.md'), '# hello');
    writeFileSync(join(repo, '.gitignore'), 'node_modules/');
    writeFileSync(join(repo, 'src', 'service', 'OrderService.java'), 'class OrderService {}');
    writeFileSync(join(repo, 'node_modules', 'pkg', 'index.js'), 'module.exports = {};');

    execFileSync('git', ['init'], { cwd: repo });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repo });
    execFileSync('git', ['config', 'user.name', 'Tester'], { cwd: repo });
    execFileSync('git', ['add', 'README.md', '.gitignore'], { cwd: repo });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: repo });
    writeFileSync(join(repo, 'README.md'), '# updated');

    const rootList = await listDirectory(repo, '', { showHidden: false, gitOnly: false });
    const names = rootList.items.map((i) => i.name);
    assert.equal(names[0], 'src'); // dir before files
    assert.ok(names.includes('.gitignore')); // config dotfile preserved
    assert.ok(!names.includes('node_modules')); // noise dir hidden
    assert.ok(!names.includes('.git'));

    const withHidden = await listDirectory(repo, '', { showHidden: true, gitOnly: false });
    assert.ok(withHidden.items.some((i) => i.name === 'node_modules'));

    const gitStatus = await getWorkspaceGitStatus(repo, { force: true });
    assert.equal(gitStatus.files['README.md'], 'M');
    assert.equal(gitStatus.files['src/service/OrderService.java'], 'U');
    assert.equal(gitStatus.dirs['src'], 'U');
    assert.equal(gitStatus.dirs['src/service'], 'U');

    const gitOnlyList = await listDirectory(repo, '', { showHidden: false, gitOnly: true });
    assert.deepEqual(
      gitOnlyList.items.map((i) => i.name).sort(),
      ['README.md', 'src']
    );
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('3. Dual-mode search (Files fuzzy & Text content) via rg and pure-Node fallback', async () => {
  const base = makeTmpDir();
  try {
    const repo = join(base, 'search-proj');
    mkdirSync(join(repo, 'src', 'order'), { recursive: true });
    mkdirSync(join(repo, 'docs'), { recursive: true });
    writeFileSync(
      join(repo, 'src', 'order', 'OrderService.java'),
      'public class OrderService {\n  public String findOrderById(Long id) { return "OK"; }\n}\n'
    );
    writeFileSync(join(repo, 'docs', 'guide.md'), 'OrderService guide\nfindOrderById usage\n');

    const roots = resolveWorkspaces([pathToFileURL(repo).href]);

    // rg path
    const fRes = await searchFiles(roots, 'ordsvc');
    assert.ok(fRes.items.some((i) => i.relPath === 'src/order/OrderService.java'));

    const fExactMiss = await searchFiles(roots, 'ordsvc', { exact: true });
    assert.equal(fExactMiss.total, 0);

    const fExactHit = await searchFiles(roots, 'OrderService', { exact: true, caseSensitive: true });
    assert.equal(fExactHit.total, 1);

    const fExactCaseMiss = await searchFiles(roots, 'orderservice', { exact: true, caseSensitive: true });
    assert.equal(fExactCaseMiss.total, 0);

    const cRes = await searchContent(roots, 'findOrderById');
    assert.equal(cRes.totalMatches, 2);

    const cExactMiss = await searchContent(roots, 'findOrder', { exact: true });
    assert.equal(cExactMiss.totalMatches, 0);

    const cExactHit = await searchContent(roots, 'findOrderById', { exact: true });
    assert.equal(cExactHit.totalMatches, 2);

    const scoped = await searchContent(roots, 'findOrderById', {
      scopeRoot: repo,
      scopeRelDir: 'src/order',
    });
    assert.equal(scoped.totalMatches, 1);

    // Pure Node fallback path
    process.env.FILE_TREE_DISABLE_RG = '1';
    try {
      const fNode = await searchFiles(roots, 'ordsvc');
      assert.ok(fNode.items.some((i) => i.relPath === 'src/order/OrderService.java'));
      const cNode = await searchContent(roots, 'findOrderById');
      assert.equal(cNode.totalMatches, 2);
      const cNodeExactMiss = await searchContent(roots, 'findOrder', { exact: true });
      assert.equal(cNodeExactMiss.totalMatches, 0);
      const cNodeExactHit = await searchContent(roots, 'findOrderById', { exact: true });
      assert.equal(cNodeExactHit.totalMatches, 2);
    } finally {
      delete process.env.FILE_TREE_DISABLE_RG;
    }
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('4. Safe file operations: create, duplicate guard, rename, trash (no hard delete)', async () => {
  const base = makeTmpDir();
  const trashDir = join(base, '.trash-bin');
  process.env.FILE_TREE_TRASH_DIR = trashDir;
  try {
    const repo = join(base, 'ops');
    mkdirSync(repo);

    const created = createEntry(repo, '', 'a/b/Test.java', 'file');
    assert.equal(created.relPath, 'a/b/Test.java');
    assert.ok(existsSync(join(repo, 'a', 'b', 'Test.java')));
    assert.throws(() => createEntry(repo, '', 'a/b/Test.java', 'file'), /目标已存在/);

    const renamed = renameEntry(repo, 'a/b/Test.java', 'Order.java');
    assert.equal(renamed.newRelPath, 'a/b/Order.java');
    assert.ok(existsSync(join(repo, 'a', 'b', 'Order.java')));

    const trashed = await trashEntry(repo, 'a/b/Order.java');
    assert.ok(trashed.ok);
    assert.ok(!existsSync(join(repo, 'a', 'b', 'Order.java')));
    assert.ok(existsSync(trashed.trashedTo));
  } finally {
    delete process.env.FILE_TREE_TRASH_DIR;
    rmSync(base, { recursive: true, force: true });
  }
});

test('5. Lightweight edit writeFileContent with mtimeMs conflict detection & force overwrite', () => {
  const base = makeTmpDir();
  try {
    const repo = join(base, 'edit');
    mkdirSync(repo);
    writeFileSync(join(repo, 'notes.md'), '# Title\n\nv1');
    const preview = readFilePreview(repo, 'notes.md');
    assert.equal(preview.editable, true);
    assert.ok(Array.isArray(preview.highlightedLines));
    assert.ok(preview.renderedHtml.includes('<h1'));
    assert.equal(preview.toc.length, 1);

    // Simulate external modification
    writeFileSync(join(repo, 'notes.md'), 'external-v2');
    const staleMtime = preview.mtimeMs - 5000;
    const conflictRes = writeFileContent(repo, 'notes.md', 'my-v3', { expectedMtimeMs: staleMtime });
    assert.equal(conflictRes.ok, false);
    assert.equal(conflictRes.conflict, true);

    const forceRes = writeFileContent(repo, 'notes.md', '# New Heading\nmy-v3', {
      expectedMtimeMs: staleMtime,
      force: true,
    });
    assert.equal(forceRes.ok, true);
    assert.ok(forceRes.renderedHtml.includes('New Heading'));
    assert.equal(readFileSync(join(repo, 'notes.md'), 'utf8'), '# New Heading\nmy-v3');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('6. File preview protection (truncation, binary, image & Markdown relative image)', () => {
  const base = makeTmpDir();
  try {
    const repo = join(base, 'preview');
    mkdirSync(join(repo, 'docs', 'img'), { recursive: true });
    writeFileSync(join(repo, 'big.log'), 'a\n'.repeat(5000));
    writeFileSync(join(repo, 'bin.dat'), Buffer.from([0x00, 0x01, 0x02, 0x03]));
    const pngBytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64'
    );
    writeFileSync(join(repo, 'docs', 'img', 'dot.png'), pngBytes);

    const big = readFilePreview(repo, 'big.log', { maxLines: 100 });
    assert.equal(big.truncated, true);
    assert.equal(big.editable, false);

    const bin = readFilePreview(repo, 'bin.dat');
    assert.equal(bin.kind, 'binary');

    const img = readRawImage(repo, './img/dot.png', 'docs');
    assert.equal(img.mimeType, 'image/png');
    assert.ok(img.dataUrl.startsWith('data:image/png;base64,'));
    assert.throws(() => readRawImage(repo, '../../outside.png', 'docs'), /目录穿越/);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('7. GFM Markdown renderer & syntax highlighter', () => {
  const md = [
    '# Title One',
    '',
    '> [!IMPORTANT]',
    '> Alert body with `inline` and **bold**',
    '',
    '| Col A | Col B |',
    '| :--- | ---: |',
    '| val \\| 1 | 42 |',
    '',
    '- [x] Done task',
    '  - Nested item',
    '',
    '![shot](./img/shot.png)',
    '<script>alert(1)</script>',
    '',
    '```java',
    'public class Demo { int x = 1; }',
    '```',
  ].join('\n');

  const { html, toc } = renderMarkdown(md, { baseRelDir: 'docs' });
  assert.equal(toc.length, 1);
  assert.equal(toc[0].id, 'title-one');
  assert.ok(html.includes('md-alert-important'));
  assert.ok(html.includes('<th style="text-align:right">Col B</th>'));
  assert.ok(html.includes('val | 1'));
  assert.ok(html.includes('md-task-item'));
  assert.ok(html.includes('data-local-path="docs/img/shot.png"'));
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('tok-keyword'));

  assert.equal(detectLanguage('Mapper.xml'), 'xml');
  assert.equal(detectLanguage('query.sql'), 'sql');
  const sqlHtml = highlightCode('SELECT id FROM orders WHERE status = 1', 'sql');
  assert.ok(sqlHtml.includes('tok-keyword'));
  assert.ok(sqlHtml.includes('tok-number'));
});

test('8. Multiline XML & block comment highlighting stays balanced per line', () => {
  const xml = [
    '<project>',
    '  <!-- single line note -->',
    '  <!-- first comment line',
    '       second comment line with <tag> & "quote"',
    '',
    '       closing comment line -->',
    '  <item id="1"><!-- inline start',
    '       inline end --><value>ok</value>',
    '  <!-- a --><x/><!-- b -->',
    '  <![CDATA[if (a > b) return true;]]>',
    '</project>',
  ].join('\n');

  const lines = highlightCode(xml, 'xml').split('\n');
  assert.equal(lines.length, 11);

  // Every line must have balanced <span> / </span> tags
  for (const [idx, line] of lines.entries()) {
    const opens = (line.match(/<span\b/g) || []).length;
    const closes = (line.match(/<\/span>/g) || []).length;
    assert.equal(opens, closes, `Line ${idx + 1} has unbalanced spans: ${line}`);
  }

  // Single-line comment
  assert.equal(lines[1], '  <span class="tok-comment">&lt;!-- single line note --&gt;</span>');

  // Multiline comment: opening, middle (with escaped HTML), empty, and closing lines
  assert.equal(lines[2], '  <span class="tok-comment">&lt;!-- first comment line</span>');
  assert.equal(
    lines[3],
    '<span class="tok-comment">       second comment line with &lt;tag&gt; &amp; &quot;quote&quot;</span>'
  );
  assert.equal(lines[4], '');
  assert.equal(lines[5], '<span class="tok-comment">       closing comment line --&gt;</span>');

  // Code before <!-- and code after --> on the same line
  assert.ok(lines[6].includes('<span class="tok-tag">&lt;item</span>'));
  assert.ok(lines[6].endsWith('<span class="tok-comment">&lt;!-- inline start</span>'));
  assert.ok(lines[7].startsWith('<span class="tok-comment">       inline end --&gt;</span>'));
  assert.ok(lines[7].includes('<span class="tok-tag">&lt;value</span>'));

  // Multiple comments on one line
  assert.equal(
    lines[8],
    '  <span class="tok-comment">&lt;!-- a --&gt;</span><span class="tok-tag">&lt;x</span><span class="tok-tag">/&gt;</span><span class="tok-comment">&lt;!-- b --&gt;</span>'
  );

  // CDATA with '>' inside stays meta
  assert.equal(
    lines[9],
    '  <span class="tok-meta">&lt;![CDATA[if (a &gt; b) return true;]]&gt;</span>'
  );

  // Unclosed comment (e.g. truncated preview or typing in edit mode) stays comment instead of meta
  const unclosedLines = highlightCode('<!-- unclosed\n  <tag>text</tag>', 'xml').split('\n');
  assert.equal(unclosedLines[0], '<span class="tok-comment">&lt;!-- unclosed</span>');
  assert.equal(unclosedLines[1], '<span class="tok-comment">  &lt;tag&gt;text&lt;/tag&gt;</span>');

  // CRLF multiline comment keeps \r outside the closing </span>
  const crlfLines = highlightCode('<!-- crlf line 1\r\n  crlf line 2 -->', 'xml').split('\n');
  assert.equal(crlfLines[0], '<span class="tok-comment">&lt;!-- crlf line 1</span>\r');
  assert.equal(crlfLines[1], '<span class="tok-comment">  crlf line 2 --&gt;</span>');

  // Java multiline block comment also stays balanced per line
  const javaLines = highlightCode('/* doc line 1\n * doc line 2\n */\nint x = 1;', 'java').split('\n');
  assert.equal(javaLines[0], '<span class="tok-comment">/* doc line 1</span>');
  assert.equal(javaLines[1], '<span class="tok-comment"> * doc line 2</span>');
  assert.equal(javaLines[2], '<span class="tok-comment"> */</span>');
  assert.ok(javaLines[3].includes('<span class="tok-keyword">int</span>'));

  // Integration check through readFilePreview
  const base = makeTmpDir();
  try {
    const repo = join(base, 'xml-comment');
    mkdirSync(repo);
    writeFileSync(join(repo, 'pom.xml'), xml);
    const preview = readFilePreview(repo, 'pom.xml');
    assert.equal(preview.language, 'xml');
    assert.equal(preview.highlightedLines[2], '  <span class="tok-comment">&lt;!-- first comment line</span>');
    assert.equal(preview.highlightedLines[5], '<span class="tok-comment">       closing comment line --&gt;</span>');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
