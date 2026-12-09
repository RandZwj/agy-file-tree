import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  consumePendingOpenRequest,
  extractConversationReferences,
  getOpenRequestPath,
  listConversationArtifacts,
  parseFileHref,
  resolveLinkTarget,
  sanitizeConversationId,
} from '../sidecars/panel/context-service.mjs';
import {
  deleteAnnotation,
  listAnnotations,
  markAnnotationsSent,
  upsertAnnotation,
} from '../sidecars/panel/annotation-service.mjs';
import { renderMarkdown } from '../sidecars/panel/markdown-renderer.mjs';
import { resolveWorkspaces } from '../sidecars/panel/fs-service.mjs';

function makeTmpDir(prefix = 'file-tree-ctx-test-') {
  return mkdtempSync(join(tmpdir(), prefix));
}

test('1. context-service: conversationId sanitization, Plan artifact discovery & transcript reference extraction', () => {
  const base = makeTmpDir();
  const brainBase = join(base, 'brain');
  const convId = 'conv-abc-123';
  const convDir = join(brainBase, convId);
  const logsDir = join(convDir, '.system_generated', 'logs');
  const repoDir = join(base, 'my-repo');
  const externalDir = join(base, 'outside-repo');

  process.env.FILE_TREE_BRAIN_ROOT = brainBase;
  try {
    mkdirSync(logsDir, { recursive: true });
    mkdirSync(join(repoDir, 'src'), { recursive: true });
    mkdirSync(externalDir, { recursive: true });

    // Security check
    assert.equal(sanitizeConversationId('../etc/passwd'), '');
    assert.equal(sanitizeConversationId('default'), '');
    assert.equal(sanitizeConversationId(convId), convId);

    // Artifacts
    writeFileSync(join(convDir, 'implementation_plan.md'), '# 升级实施计划\n\n详细内容');
    writeFileSync(join(convDir, 'walkthrough.md'), '# 交付说明\n\n测试通过');
    writeFileSync(join(convDir, '.system_generated', 'internal.md'), '# ignore me');

    const { brainRoot, artifacts } = listConversationArtifacts(convId);
    assert.ok(brainRoot);
    assert.equal(artifacts.length, 2);
    const planArt = artifacts.find((a) => a.relPath === 'implementation_plan.md');
    assert.ok(planArt);
    assert.equal(planArt.title, '升级实施计划');
    assert.equal(planArt.badge, 'Plan');

    // Referenced files inside and outside workspace
    const repoFile = join(repoDir, 'src', 'app.js');
    const externalFile = join(externalDir, 'notes.md');
    writeFileSync(repoFile, 'line1\nline2\nline3\nline4\n');
    writeFileSync(externalFile, '# External Notes\n');

    const repoUrl = `${pathToFileURL(repoFile).href}#L2-L4`;
    const extUrl = `${pathToFileURL(externalFile).href}#L1`;
    const sysUrl = pathToFileURL(join(convDir, '.system_generated', 'internal.md')).href;

    const transcriptLines = [
      JSON.stringify({ type: 'USER_INPUT', content: `[ignore](${repoUrl})` }),
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        step_index: 5,
        content: `查看 [app.js](${repoUrl})、外部 [notes.md](${extUrl}) 与日志 [internal.md](${sysUrl})`,
      }),
    ];
    writeFileSync(join(logsDir, 'transcript.jsonl'), transcriptLines.join('\n') + '\n');

    const workspaces = resolveWorkspaces([pathToFileURL(repoDir).href]);
    const { references, allowedFiles } = extractConversationReferences(convId, workspaces);
    assert.equal(references.length, 2);
    assert.equal(allowedFiles.length, 2);

    const repoRef = references.find((r) => r.name === 'app.js');
    assert.ok(repoRef);
    assert.equal(repoRef.inWorkspace, true);
    assert.equal(repoRef.lineStart, 2);
    assert.equal(repoRef.lineEnd, 4);
    assert.equal(repoRef.relPath, 'src/app.js');

    const extRef = references.find((r) => r.name === 'notes.md');
    assert.ok(extRef);
    assert.equal(extRef.inWorkspace, false);
    assert.equal(extRef.virtualRoot, true);
    assert.equal(extRef.readOnly, true);

    // Link resolution (file:// with line range, relative path, anchor, out-of-scope rejection)
    const parsed = parseFileHref(repoUrl);
    assert.equal(parsed.lineStart, 2);
    assert.equal(parsed.lineEnd, 4);

    const resFile = resolveLinkTarget(repoUrl, { workspaces, brainRoot });
    assert.equal(resFile.kind, 'file');
    assert.equal(resFile.relPath, 'src/app.js');
    assert.equal(resFile.lineStart, 2);
    assert.equal(resFile.lineEnd, 4);

    const resRel = resolveLinkTarget('./app.js#L3', {
      currentRootPath: repoDir,
      currentRelPath: 'src/other.js',
      workspaces,
      brainRoot,
    });
    assert.equal(resRel.kind, 'file');
    assert.equal(resRel.relPath, 'src/app.js');
    assert.equal(resRel.lineStart, 3);

    const resAnchor = resolveLinkTarget('#section-one', { workspaces, brainRoot });
    assert.equal(resAnchor.kind, 'anchor');
    assert.equal(resAnchor.anchor, 'section-one');

    const resBlocked = resolveLinkTarget(extUrl, {
      workspaces,
      brainRoot,
      allowBrainExternalReadOnly: false,
    });
    assert.equal(resBlocked.kind, 'out_of_scope');

    const resAllowedBrainLink = resolveLinkTarget(extUrl, {
      workspaces,
      brainRoot,
      allowBrainExternalReadOnly: true,
    });
    assert.equal(resAllowedBrainLink.kind, 'file');
    assert.equal(resAllowedBrainLink.readOnly, true);
    assert.equal(resAllowedBrainLink.virtualRoot, true);
  } finally {
    delete process.env.FILE_TREE_BRAIN_ROOT;
    rmSync(base, { recursive: true, force: true });
  }
});

test('2. annotation-service: CRUD persistence, filtering & mark-sent workflow', () => {
  const base = makeTmpDir('file-tree-anno-test-');
  process.env.FILE_TREE_DATA_DIR = base;
  try {
    const convId = 'conv-anno-01';
    const created1 = upsertAnnotation(convId, {
      rootPath: '/repo/a',
      rootName: 'a',
      relPath: 'plan.md',
      targetType: 'md-selection',
      blockId: 'blk-3',
      lineStart: 12,
      lineEnd: 15,
      quote: 'Mermaid 图表渲染',
      comment: '建议默认离线内置',
    });
    assert.ok(created1.annotation.id);
    assert.equal(created1.annotation.status, 'pending');

    const created2 = upsertAnnotation(convId, {
      rootPath: '/repo/a',
      rootName: 'a',
      relPath: 'src/app.js',
      targetType: 'code-lines',
      lineStart: 40,
      lineEnd: 45,
      quote: 'function openFileTab()',
      comment: '这里补充空值保护',
    });

    // Update existing comment
    const updated = upsertAnnotation(convId, {
      id: created1.annotation.id,
      rootPath: '/repo/a',
      relPath: 'plan.md',
      comment: '已确认离线内置并懒加载',
    });
    assert.equal(updated.annotation.comment, '已确认离线内置并懒加载');

    // Filter by file
    const planAnnos = listAnnotations(convId, { rootPath: '/repo/a', relPath: 'plan.md' });
    assert.equal(planAnnos.length, 1);
    assert.equal(planAnnos[0].comment, '已确认离线内置并懒加载');

    // Mark sent & clear sent
    const marked = markAnnotationsSent(convId, [created1.annotation.id]);
    assert.equal(marked.updatedCount, 1);
    assert.equal(listAnnotations(convId, { status: 'sent' }).length, 1);
    assert.equal(listAnnotations(convId, { status: 'pending' }).length, 1);

    const cleared = deleteAnnotation(convId, {
      clearSent: true,
      rootPath: '/repo/a',
      relPath: 'plan.md',
    });
    assert.equal(cleared.removedCount, 1);
    assert.equal(listAnnotations(convId).length, 1);
    assert.equal(listAnnotations(convId)[0].id, created2.annotation.id);

    // Delete single
    deleteAnnotation(convId, { id: created2.annotation.id });
    assert.equal(listAnnotations(convId).length, 0);
  } finally {
    delete process.env.FILE_TREE_DATA_DIR;
    rmSync(base, { recursive: true, force: true });
  }
});

test('3. markdown-renderer: block line numbers, Plan badges, Alerts, File Pills, Diff, Mermaid & XSS guard', () => {
  const md = [
    '# 方案概览',
    '',
    '#### [NEW] context-service.mjs',
    '',
    '> [!IMPORTANT] 同行提示内容',
    '> 第二行说明',
    '',
    '查看 [app.js](file:///tmp/app.js#L10-L20) 并按 <kbd>Cmd+S</kbd> 保存 <script>alert(1)</script>',
    '',
    '```mermaid',
    'flowchart LR',
    '  A --> B',
    '```',
    '',
    '```diff',
    '- old line',
    '+ new line',
    '```',
    '',
    '<details>',
    '<summary>展开细节</summary>',
    '内部段落',
    '</details>',
  ].join('\n');

  const { html, toc } = renderMarkdown(md);
  assert.equal(toc.length, 2);
  assert.ok(html.includes('data-block-id="blk-1"'));
  assert.ok(html.includes('data-line-start="1"'));
  assert.ok(html.includes('md-plan-badge-new'));
  assert.ok(html.includes('md-alert-important'));
  assert.ok(html.includes('同行提示内容'));
  assert.ok(html.includes('md-file-pill'));
  assert.ok(html.includes('md-file-pill-line">L10-20<'));
  assert.ok(html.includes('<kbd class="md-kbd">Cmd+S</kbd>'));
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('md-mermaid-canvas'));
  assert.ok(html.includes('md-diff-add'));
  assert.ok(html.includes('md-diff-del'));
  assert.ok(html.includes('<details class="md-details">'));
});

test('4. context-service: consumePendingOpenRequest handles sub-repos, conv isolation, virtual fallback & expiry', () => {
  const base = makeTmpDir('file-tree-handoff-');
  const dataDir = join(base, 'data');
  const monoRoot = join(base, 'monorepo');
  const subRepo = join(monoRoot, 'service-a');
  const outsideRepo = join(base, 'external-repo');
  mkdirSync(join(subRepo, 'src'), { recursive: true });
  mkdirSync(outsideRepo, { recursive: true });
  const nestedFile = join(subRepo, 'src', 'Main.java');
  const outsideFile = join(outsideRepo, 'notes.md');
  writeFileSync(nestedFile, 'class Main {}\n', 'utf8');
  writeFileSync(outsideFile, '# External\n', 'utf8');

  process.env.FILE_TREE_DATA_DIR = dataDir;
  try {
    const workspaces = resolveWorkspaces([pathToFileURL(monoRoot).href], []);
    const reqPath = getOpenRequestPath();
    mkdirSync(dataDir, { recursive: true });

    // 1) Conversation mismatch must NOT consume another conversation's request
    writeFileSync(
      reqPath,
      JSON.stringify({
        id: 'req-1',
        createdAt: Date.now(),
        source: 'git-tree',
        conversationId: 'conv-alpha',
        repoRoot: subRepo,
        relPath: 'src/Main.java',
        absPath: nestedFile,
        locateInTree: true,
      }),
      'utf8'
    );
    assert.equal(consumePendingOpenRequest('conv-beta', { workspaces }), null);
    assert.equal(existsSync(reqPath), true);

    // 2) Matching conversation consumes once and maps sub-repo file to parent workspace root
    const matched = consumePendingOpenRequest('conv-alpha', { workspaces });
    assert.equal(matched?.kind, 'file');
    assert.equal(matched?.relPath, 'service-a/src/Main.java');
    assert.equal(matched?.virtualRoot, false);
    assert.equal(matched?.locateInTree, true);
    assert.equal(existsSync(reqPath), false);
    assert.equal(consumePendingOpenRequest('conv-alpha', { workspaces }), null);

    // 3) External repo outside mounted workspaces falls back to virtualRoot read-only preview
    writeFileSync(
      reqPath,
      JSON.stringify({
        id: 'req-2',
        createdAt: Date.now(),
        source: 'git-tree',
        conversationId: 'conv-alpha',
        repoRoot: outsideRepo,
        relPath: 'notes.md',
        absPath: outsideFile,
      }),
      'utf8'
    );
    const external = consumePendingOpenRequest('conv-alpha', { workspaces });
    assert.equal(external?.kind, 'file');
    assert.equal(external?.virtualRoot, true);
    assert.equal(external?.readOnly, true);
    assert.equal(external?.relPath, 'notes.md');

    // 4) Expired request is discarded silently
    writeFileSync(
      reqPath,
      JSON.stringify({
        id: 'req-expired',
        createdAt: Date.now() - 10 * 60 * 1000,
        source: 'git-tree',
        conversationId: 'conv-alpha',
        absPath: nestedFile,
      }),
      'utf8'
    );
    assert.equal(consumePendingOpenRequest('conv-alpha', { workspaces }), null);
    assert.equal(existsSync(reqPath), false);
  } finally {
    delete process.env.FILE_TREE_DATA_DIR;
    rmSync(base, { recursive: true, force: true });
  }
});
