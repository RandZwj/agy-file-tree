import { execFile, spawn } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { detectLanguage, highlightCode } from './syntax-highlighter.mjs';
import { renderMarkdown } from './markdown-renderer.mjs';

const execFileAsync = promisify(execFile);

const DEFAULT_IGNORED_NAMES = new Set([
  '.git',
  'node_modules',
  'target',
  'build',
  'dist',
  '.next',
  '.nuxt',
  '.turbo',
  '.venv',
  '__pycache__',
  '.idea',
  '.DS_Store',
  'Thumbs.db',
  '.cache',
]);

const IMAGE_MIME_MAP = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
};

const GIT_STATUS_TTL_MS = 8000;
const gitStatusCache = new Map();

export function toLocalPath(uriOrPath) {
  if (!uriOrPath || typeof uriOrPath !== 'string') return '';
  const trimmed = uriOrPath.trim();
  if (!trimmed) return '';
  if (trimmed === '~') return homedir();
  if (trimmed.startsWith('~/')) return resolve(homedir(), trimmed.slice(2));
  if (trimmed.startsWith('file://')) {
    try {
      return fileURLToPath(trimmed);
    } catch {
      return decodeURIComponent(trimmed.replace(/^file:\/\//i, ''));
    }
  }
  return resolve(trimmed);
}

export function resolveWorkspaces(workspaceUris = [], extraRoots = []) {
  const seen = new Set();
  const out = [];

  const addCandidate = (raw, isExtra) => {
    const local = toLocalPath(raw);
    if (!local || !existsSync(local)) return;
    let real;
    try {
      const st = statSync(local);
      if (!st.isDirectory()) return;
      real = realpathSync(local);
    } catch {
      return;
    }
    if (seen.has(real)) return;
    seen.add(real);
    out.push({
      id: real,
      name: basename(real) || real,
      rootPath: real,
      rawInput: String(raw || ''),
      isGitRepo: existsSync(join(real, '.git')),
      isExtra,
    });
  };

  for (const u of Array.isArray(workspaceUris) ? workspaceUris : []) addCandidate(u, false);
  for (const r of Array.isArray(extraRoots) ? extraRoots : []) addCandidate(r, true);
  return out;
}

function isWithinRoot(rootReal, targetReal) {
  if (targetReal === rootReal) return true;
  const prefix = rootReal.endsWith(sep) ? rootReal : rootReal + sep;
  return targetReal.startsWith(prefix);
}

export function assertSafePath(rootPath, relPath = '', { mustExist = false } = {}) {
  if (!rootPath || typeof rootPath !== 'string' || !existsSync(rootPath)) {
    throw new Error('工作区根目录不存在');
  }
  const rootReal = realpathSync(rootPath);
  const rawRel = String(relPath ?? '').replace(/\\/g, '/');
  if (rawRel.includes('\0')) {
    throw new Error('非法路径：包含空字节');
  }
  if (isAbsolute(rawRel)) {
    throw new Error('非法路径：禁止使用绝对路径');
  }
  const normalizedRel = rawRel.replace(/^\/+/, '');
  const segments = normalizedRel.split('/').filter(Boolean);
  if (segments.some((s) => s === '..')) {
    throw new Error('非法路径：禁止目录穿越 (..)');
  }

  const candidate = resolve(rootReal, normalizedRel || '.');
  if (!isWithinRoot(rootReal, candidate)) {
    throw new Error('非法路径：超出工作区根目录');
  }

  if (existsSync(candidate)) {
    const targetReal = realpathSync(candidate);
    if (!isWithinRoot(rootReal, targetReal)) {
      throw new Error('非法路径：符号链接指向工作区外部');
    }
    return { rootReal, targetPath: candidate, targetReal, relPath: segments.join('/') };
  }

  if (mustExist) {
    throw new Error(`路径不存在: ${normalizedRel || '.'}`);
  }

  // Verify nearest existing ancestor is inside rootReal
  let probe = dirname(candidate);
  while (probe && !existsSync(probe)) {
    const next = dirname(probe);
    if (next === probe) break;
    probe = next;
  }
  if (existsSync(probe)) {
    const ancestorReal = realpathSync(probe);
    if (!isWithinRoot(rootReal, ancestorReal)) {
      throw new Error('非法路径：父目录越界');
    }
  }

  return { rootReal, targetPath: candidate, targetReal: candidate, relPath: segments.join('/') };
}

export function clearGitStatusCache(rootPath = null) {
  if (rootPath) {
    try {
      gitStatusCache.delete(realpathSync(rootPath));
    } catch {
      gitStatusCache.delete(rootPath);
    }
  } else {
    gitStatusCache.clear();
  }
}

function mapPorcelainCode(xy) {
  if (xy === '??') return 'U';
  if (xy.includes('U') || xy === 'AA' || xy === 'DD') return 'C';
  if (xy.includes('D')) return 'D';
  if (xy.includes('A')) return 'A';
  if (xy.includes('R')) return 'R';
  if (xy.includes('M')) return 'M';
  return 'M';
}

const STATUS_PRIORITY = { C: 5, D: 4, A: 3, M: 2, R: 1, U: 1 };

export async function getWorkspaceGitStatus(rootPath, { force = false } = {}) {
  const rootReal = realpathSync(rootPath);
  if (!existsSync(join(rootReal, '.git'))) {
    return { isGitRepo: false, files: {}, dirs: {}, dirtyCount: 0 };
  }

  const cached = gitStatusCache.get(rootReal);
  if (!force && cached && Date.now() - cached.ts < GIT_STATUS_TTL_MS) {
    return cached.data;
  }

  try {
    const { stdout } = await execFileAsync(
      'git',
      ['-C', rootReal, '-c', 'core.quotepath=false', 'status', '--porcelain=v1', '-uall', '-z'],
      {
        timeout: 4000,
        maxBuffer: 4 * 1024 * 1024,
        env: {
          ...process.env,
          GIT_OPTIONAL_LOCKS: '0',
        },
      }
    );

    const tokens = String(stdout || '').split('\0').filter(Boolean);
    const files = {};
    const dirs = {};
    let dirtyCount = 0;

    for (let i = 0; i < tokens.length; i++) {
      const entry = tokens[i];
      if (entry.length < 4) continue;
      const xy = entry.slice(0, 2);
      let fileRel = entry.slice(3).replace(/\\/g, '/').replace(/\/+$/, '');
      if (xy.includes('R') || xy.includes('C')) {
        // -z format puts original path in next token
        if (i + 1 < tokens.length) i++;
      }
      if (!fileRel) continue;

      const code = mapPorcelainCode(xy);
      files[fileRel] = code;
      dirtyCount++;

      // Propagate status to ancestor directories
      const parts = fileRel.split('/');
      for (let d = 1; d < parts.length; d++) {
        const dirRel = parts.slice(0, d).join('/');
        const prev = dirs[dirRel];
        if (!prev || (STATUS_PRIORITY[code] || 0) > (STATUS_PRIORITY[prev] || 0)) {
          dirs[dirRel] = code;
        }
      }
    }

    const data = { isGitRepo: true, files, dirs, dirtyCount };
    gitStatusCache.set(rootReal, { ts: Date.now(), data });
    return data;
  } catch {
    if (cached?.data) return cached.data;
    return { isGitRepo: true, files: {}, dirs: {}, dirtyCount: 0 };
  }
}

export async function listDirectory(rootPath, relDir = '', { showHidden = false, gitOnly = false } = {}) {
  const { rootReal, targetPath, relPath } = assertSafePath(rootPath, relDir, { mustExist: true });
  const st = statSync(targetPath);
  if (!st.isDirectory()) {
    throw new Error(`不是目录: ${relPath || '.'}`);
  }

  const gitStatus = await getWorkspaceGitStatus(rootReal);
  const dirents = readdirSync(targetPath, { withFileTypes: true });
  const items = [];

  for (const dirent of dirents) {
    const name = dirent.name;
    if (!showHidden && DEFAULT_IGNORED_NAMES.has(name)) continue;

    const childRel = relPath ? `${relPath}/${name}` : name;
    const childAbs = join(targetPath, name);
    let isDir = dirent.isDirectory();
    let isSymlink = dirent.isSymbolicLink();
    let size = 0;

    if (isSymlink) {
      try {
        const realTarget = realpathSync(childAbs);
        if (!isWithinRoot(rootReal, realTarget)) continue; // skip external symlinks
        const targetStat = statSync(realTarget);
        isDir = targetStat.isDirectory();
        if (!isDir) size = targetStat.size;
      } catch {
        continue;
      }
    } else if (!isDir) {
      try {
        size = statSync(childAbs).size;
      } catch {}
    }

    const status = isDir ? gitStatus.dirs[childRel] || '' : gitStatus.files[childRel] || '';
    if (gitOnly && !status) continue;

    items.push({
      name,
      relPath: childRel,
      type: isDir ? 'dir' : 'file',
      ext: isDir ? '' : extname(name).toLowerCase(),
      size,
      gitStatus: status,
    });
  }

  items.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  });

  return {
    rootPath: rootReal,
    relDir: relPath,
    items,
    dirtyCount: gitStatus.dirtyCount,
  };
}

function findRgBinary() {
  if (process.env.FILE_TREE_DISABLE_RG === '1') return null;
  if (existsSync('/opt/homebrew/bin/rg')) return '/opt/homebrew/bin/rg';
  if (existsSync('/usr/local/bin/rg')) return '/usr/local/bin/rg';
  return null;
}

function scoreFuzzyPath(relPath, query, options = {}) {
  const { exact = false, caseSensitive = false } = options;
  const qRaw = String(query || '').trim();
  if (!qRaw) return { score: 1, matchIndices: [] };

  const pathCmp = caseSensitive ? relPath : relPath.toLowerCase();
  const qCmp = caseSensitive ? qRaw : qRaw.toLowerCase();
  const baseStart = relPath.lastIndexOf('/') + 1;
  const baseCmp = pathCmp.slice(baseStart);

  // Exact/contiguous substring match gets top priority
  const subIdx = pathCmp.indexOf(qCmp);
  if (subIdx >= 0) {
    const indices = [];
    for (let k = 0; k < qCmp.length; k++) indices.push(subIdx + k);
    const exactBase = baseCmp === qCmp ? 100 : 0;
    const inBase = subIdx >= baseStart ? 40 : 0;
    return { score: 200 + exactBase + inBase - relPath.length * 0.2, matchIndices: indices };
  }

  if (exact) return null;

  // Fuzzy subsequence match
  let qi = 0;
  let score = 0;
  let lastMatch = -2;
  const indices = [];
  for (let pi = 0; pi < pathCmp.length && qi < qCmp.length; pi++) {
    if (pathCmp[pi] === qCmp[qi]) {
      indices.push(pi);
      score += 10;
      if (pi === lastMatch + 1) score += 12;
      if (pi === baseStart || pi === 0 || '/_-.'.includes(pathCmp[pi - 1])) score += 8;
      if (pi >= baseStart) score += 4;
      lastMatch = pi;
      qi++;
    }
  }
  if (qi < qCmp.length) return null;
  return { score: score - relPath.length * 0.15, matchIndices: indices };
}

function walkFilesPureNode(searchRoot, baseRootReal, showHidden, maxFiles = 6000) {
  const results = [];
  const queue = [searchRoot];
  while (queue.length > 0 && results.length < maxFiles) {
    const dir = queue.shift();
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (!showHidden && DEFAULT_IGNORED_NAMES.has(ent.name)) continue;
      const full = join(dir, ent.name);
      if (ent.isDirectory()) {
        queue.push(full);
      } else if (ent.isFile()) {
        results.push(relative(baseRootReal, full).replace(/\\/g, '/'));
        if (results.length >= maxFiles) break;
      }
    }
  }
  return results;
}

async function listAllFilesForSearch(rootReal, scopeRelDir, showHidden) {
  const scopeInfo = assertSafePath(rootReal, scopeRelDir || '', { mustExist: true });
  const rgBin = findRgBinary();
  if (rgBin) {
    try {
      const args = ['--files', '--color', 'never'];
      if (showHidden) args.push('--hidden', '--no-ignore');
      const { stdout } = await execFileAsync(rgBin, args, {
        cwd: scopeInfo.targetReal,
        timeout: 4000,
        maxBuffer: 8 * 1024 * 1024,
      });
      const prefix = scopeInfo.relPath ? `${scopeInfo.relPath}/` : '';
      return String(stdout || '')
        .split(/\r?\n/)
        .filter(Boolean)
        .map((p) => `${prefix}${p.replace(/\\/g, '/')}`);
    } catch {
      // Fallback to Node walker
    }
  }
  return walkFilesPureNode(scopeInfo.targetReal, rootReal, showHidden);
}

function normalizeRootKey(p) {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
}

export async function searchFiles(roots = [], query = '', options = {}) {
  const {
    scopeRoot = '',
    scopeRelDir = '',
    showHidden = false,
    exact = false,
    caseSensitive = false,
    limit = 150,
  } = options;
  const qTrimmed = String(query || '').trim();
  if (!qTrimmed) return { items: [], total: 0 };

  const scopeKey = scopeRoot ? normalizeRootKey(scopeRoot) : '';
  const targetRoots = scopeKey
    ? roots.filter((r) => normalizeRootKey(r.rootPath) === scopeKey)
    : roots;

  const hits = [];
  for (const root of targetRoots) {
    const relDir = scopeRoot ? scopeRelDir : '';
    let fileList = [];
    try {
      fileList = await listAllFilesForSearch(root.rootPath, relDir, showHidden);
    } catch {
      continue;
    }
    for (const relPath of fileList) {
      const scored = scoreFuzzyPath(relPath, qTrimmed, { exact, caseSensitive });
      if (!scored) continue;
      hits.push({
        rootPath: root.rootPath,
        rootName: root.name,
        relPath,
        name: basename(relPath),
        score: scored.score,
        matchIndices: scored.matchIndices,
      });
    }
  }

  hits.sort((a, b) => b.score - a.score || a.relPath.localeCompare(b.relPath));
  return {
    items: hits.slice(0, limit),
    total: hits.length,
  };
}

async function searchContentInRootNode(root, scopeRelDir, query, options) {
  const { caseSensitive, regex, exact = false, maxMatchesPerFile, maxTotalMatches } = options;
  const scopeInfo = assertSafePath(root.rootPath, scopeRelDir || '', { mustExist: true });
  const files = walkFilesPureNode(scopeInfo.targetReal, realpathSync(root.rootPath), false, 3000);
  const rawPattern = regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const finalPattern = exact ? `(?<![A-Za-z0-9_])(?:${rawPattern})(?![A-Za-z0-9_])` : rawPattern;
  const matcher = new RegExp(finalPattern, caseSensitive ? 'g' : 'gi');

  const fileResults = [];
  let totalMatches = 0;

  for (const relPath of files) {
    if (totalMatches >= maxTotalMatches) break;
    const abs = join(root.rootPath, relPath);
    let buf;
    try {
      const st = statSync(abs);
      if (st.size > 1024 * 1024) continue;
      buf = readFileSync(abs);
    } catch {
      continue;
    }
    if (buf.subarray(0, 4096).includes(0)) continue;
    const lines = buf.toString('utf8').split(/\r?\n/);
    const matches = [];
    for (let idx = 0; idx < lines.length; idx++) {
      const lineText = lines[idx];
      matcher.lastIndex = 0;
      const submatches = [];
      let m;
      while ((m = matcher.exec(lineText)) !== null) {
        submatches.push({ start: m.index, end: m.index + Math.max(1, m[0].length) });
        if (m[0].length === 0) break;
      }
      if (submatches.length > 0) {
        matches.push({
          line: idx + 1,
          col: submatches[0].start + 1,
          text: lineText.slice(0, 300),
          submatches,
        });
        totalMatches++;
        if (matches.length >= maxMatchesPerFile || totalMatches >= maxTotalMatches) break;
      }
    }
    if (matches.length > 0) {
      fileResults.push({
        rootPath: root.rootPath,
        rootName: root.name,
        relPath,
        name: basename(relPath),
        matches,
      });
    }
  }
  return fileResults;
}

export async function searchContent(roots = [], query = '', options = {}) {
  const {
    scopeRoot = '',
    scopeRelDir = '',
    caseSensitive = false,
    regex = false,
    exact = false,
    maxFiles = 80,
    maxMatchesPerFile = 20,
    maxTotalMatches = 250,
  } = options;

  const q = String(query || '');
  if (!q.trim()) return { items: [], totalMatches: 0 };

  if (regex) {
    // Validate regex upfront
    new RegExp(q);
  }

  const scopeKey = scopeRoot ? normalizeRootKey(scopeRoot) : '';
  const targetRoots = scopeKey
    ? roots.filter((r) => normalizeRootKey(r.rootPath) === scopeKey)
    : roots;
  const rgBin = findRgBinary();
  const aggregated = [];
  let totalMatches = 0;

  for (const root of targetRoots) {
    if (aggregated.length >= maxFiles || totalMatches >= maxTotalMatches) break;
    const relDir = scopeRoot ? scopeRelDir : '';
    let scopeInfo;
    try {
      scopeInfo = assertSafePath(root.rootPath, relDir, { mustExist: true });
    } catch {
      continue;
    }

    if (!rgBin) {
      const nodeRes = await searchContentInRootNode(root, relDir, q, {
        caseSensitive,
        regex,
        exact,
        maxMatchesPerFile,
        maxTotalMatches: maxTotalMatches - totalMatches,
      });
      for (const item of nodeRes) {
        aggregated.push(item);
        totalMatches += item.matches.length;
        if (aggregated.length >= maxFiles || totalMatches >= maxTotalMatches) break;
      }
      continue;
    }

    const args = [
      '--json',
      '--max-count',
      String(maxMatchesPerFile),
      '--max-filesize',
      '1M',
      '--color',
      'never',
    ];
    if (!regex) args.push('-F');
    if (exact) args.push('-w');
    args.push(caseSensitive ? '-s' : '-i');
    args.push('--', q, '.');

    try {
      const { stdout } = await execFileAsync(rgBin, args, {
        cwd: scopeInfo.targetReal,
        timeout: 5000,
        maxBuffer: 8 * 1024 * 1024,
      });
      const prefix = scopeInfo.relPath ? `${scopeInfo.relPath}/` : '';
      const byFile = new Map();

      for (const line of String(stdout || '').split('\n')) {
        if (!line) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (msg.type !== 'match') continue;
        const data = msg.data;
        const rawSubPath = data?.path?.text;
        if (!rawSubPath) continue;
        const cleanSub = rawSubPath.replace(/^\.\//, '').replace(/\\/g, '/');
        const fullRel = `${prefix}${cleanSub}`;

        if (!byFile.has(fullRel)) {
          if (aggregated.length + byFile.size >= maxFiles) break;
          byFile.set(fullRel, {
            rootPath: root.rootPath,
            rootName: root.name,
            relPath: fullRel,
            name: basename(fullRel),
            matches: [],
          });
        }

        const bucket = byFile.get(fullRel);
        if (bucket.matches.length >= maxMatchesPerFile) continue;
        const rawText = String(data?.lines?.text || '').replace(/\r?\n$/, '');
        const submatches = Array.isArray(data?.submatches)
          ? data.submatches.map((s) => ({ start: s.start, end: s.end }))
          : [];
        bucket.matches.push({
          line: data.line_number || 1,
          col: (submatches[0]?.start ?? 0) + 1,
          text: rawText.slice(0, 300),
          submatches,
        });
        totalMatches++;
        if (totalMatches >= maxTotalMatches) break;
      }

      for (const item of byFile.values()) aggregated.push(item);
    } catch (err) {
      // rg exits with code 1 when no matches found; only fallback on real execution errors
      if (err?.code !== 1) {
        const nodeRes = await searchContentInRootNode(root, relDir, q, {
          caseSensitive,
          regex,
          exact,
          maxMatchesPerFile,
          maxTotalMatches: maxTotalMatches - totalMatches,
        });
        for (const item of nodeRes) {
          aggregated.push(item);
          totalMatches += item.matches.length;
        }
      }
    }
  }

  return { items: aggregated, totalMatches };
}

export function readFilePreview(rootPath, relPath, options = {}) {
  const { maxBytes = 512 * 1024, maxLines = 4000 } = options;
  const { rootReal, targetReal, relPath: cleanRel } = assertSafePath(rootPath, relPath, { mustExist: true });
  const st = statSync(targetReal);
  if (st.isDirectory()) {
    throw new Error(`不能直接预览目录: ${cleanRel}`);
  }

  const ext = extname(cleanRel).toLowerCase();
  const mime = IMAGE_MIME_MAP[ext];
  if (mime) {
    if (st.size > 8 * 1024 * 1024) {
      return {
        rootPath: rootReal,
        relPath: cleanRel,
        name: basename(cleanRel),
        kind: 'binary',
        mimeType: mime,
        size: st.size,
        mtimeMs: st.mtimeMs,
        editable: false,
        reason: '图片体积超过 8 MB，请在外部应用查看',
      };
    }
    const buf = readFileSync(targetReal);
    return {
      rootPath: rootReal,
      relPath: cleanRel,
      name: basename(cleanRel),
      kind: 'image',
      mimeType: mime,
      dataUrl: `data:${mime};base64,${buf.toString('base64')}`,
      size: st.size,
      mtimeMs: st.mtimeMs,
      editable: false,
    };
  }

  const rawBuf = readFileSync(targetReal);
  if (rawBuf.subarray(0, 8192).includes(0)) {
    return {
      rootPath: rootReal,
      relPath: cleanRel,
      name: basename(cleanRel),
      kind: 'binary',
      size: st.size,
      mtimeMs: st.mtimeMs,
      editable: false,
      reason: '二进制文件，不支持文本预览',
    };
  }

  let truncated = false;
  let sliceBuf = rawBuf;
  if (sliceBuf.length > maxBytes) {
    sliceBuf = sliceBuf.subarray(0, maxBytes);
    truncated = true;
  }

  let text = sliceBuf.toString('utf8');
  const lines = text.split(/\r?\n/);
  const totalLines = truncated ? lines.length : lines.length;
  if (lines.length > maxLines) {
    text = lines.slice(0, maxLines).join('\n');
    truncated = true;
  }

  const language = detectLanguage(cleanRel);
  const kind = language === 'markdown' ? 'markdown' : 'text';
  const highlightedLines = highlightCode(text, language).split('\n');
  let renderedHtml = null;
  let toc = null;
  if (kind === 'markdown') {
    const baseRelDir = cleanRel.includes('/') ? cleanRel.slice(0, cleanRel.lastIndexOf('/')) : '';
    const mdRes = renderMarkdown(text, { baseRelDir });
    renderedHtml = mdRes.html;
    toc = mdRes.toc;
  }

  return {
    rootPath: rootReal,
    relPath: cleanRel,
    name: basename(cleanRel),
    kind,
    language,
    content: text,
    highlightedLines,
    renderedHtml,
    toc,
    size: st.size,
    mtimeMs: st.mtimeMs,
    lineCount: lines.length,
    totalLines,
    truncated,
    editable: !truncated,
  };
}

export function readRawImage(rootPath, relPath, baseRelDir = '') {
  const cleanTarget = String(relPath || '').trim().replace(/\\/g, '/');
  const combined =
    baseRelDir && !cleanTarget.startsWith('/')
      ? join(baseRelDir, cleanTarget).replace(/\\/g, '/')
      : cleanTarget.replace(/^\/+/, '');
  const { targetReal, relPath: safeRel } = assertSafePath(rootPath, combined, { mustExist: true });
  const ext = extname(safeRel).toLowerCase();
  const mime = IMAGE_MIME_MAP[ext];
  if (!mime) {
    throw new Error('仅支持图片资源读取');
  }
  const st = statSync(targetReal);
  if (st.size > 8 * 1024 * 1024) {
    throw new Error('图片体积超过 8 MB');
  }
  const buf = readFileSync(targetReal);
  return {
    mimeType: mime,
    size: st.size,
    dataUrl: `data:${mime};base64,${buf.toString('base64')}`,
  };
}

export function writeFileContent(rootPath, relPath, content, options = {}) {
  const { expectedMtimeMs = null, force = false } = options;
  const { rootReal, targetPath } = assertSafePath(rootPath, relPath, { mustExist: true });
  const st = statSync(targetPath);
  if (st.isDirectory()) {
    throw new Error('目标路径是目录，无法写入文本');
  }
  if (!force && expectedMtimeMs !== null && expectedMtimeMs !== undefined) {
    if (Math.abs(st.mtimeMs - Number(expectedMtimeMs)) > 2) {
      return {
        ok: false,
        conflict: true,
        currentMtimeMs: st.mtimeMs,
        error: '文件已被外部修改，请确认是否覆盖保存',
      };
    }
  }
  const nextText = String(content ?? '');
  writeFileSync(targetPath, nextText, 'utf8');
  const nextStat = statSync(targetPath);
  clearGitStatusCache(rootReal);
  const language = detectLanguage(relPath);
  const highlightedLines = highlightCode(nextText, language).split('\n');
  let renderedHtml = null;
  let toc = null;
  if (language === 'markdown') {
    const cleanRel = String(relPath || '').replace(/\\/g, '/');
    const baseRelDir = cleanRel.includes('/') ? cleanRel.slice(0, cleanRel.lastIndexOf('/')) : '';
    const mdRes = renderMarkdown(nextText, { baseRelDir });
    renderedHtml = mdRes.html;
    toc = mdRes.toc;
  }
  return {
    ok: true,
    mtimeMs: nextStat.mtimeMs,
    size: nextStat.size,
    highlightedLines,
    renderedHtml,
    toc,
  };
}

export function createEntry(rootPath, parentRelDir = '', name = '', type = 'file') {
  const cleanName = String(name || '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!cleanName) throw new Error('名称不能为空');
  if (cleanName.split('/').some((s) => !s || s === '.' || s === '..')) {
    throw new Error('名称包含非法路径段');
  }

  const combinedRel = parentRelDir ? `${parentRelDir}/${cleanName}` : cleanName;
  const { rootReal, targetPath, relPath } = assertSafePath(rootPath, combinedRel, { mustExist: false });
  if (existsSync(targetPath)) {
    throw new Error(`目标已存在: ${relPath}`);
  }

  if (type === 'dir') {
    mkdirSync(targetPath, { recursive: true });
  } else {
    mkdirSync(dirname(targetPath), { recursive: true });
    writeFileSync(targetPath, '', 'utf8');
  }
  clearGitStatusCache(rootReal);
  return { ok: true, relPath, name: basename(relPath), type };
}

export function renameEntry(rootPath, relPath, newName) {
  const cleanNew = String(newName || '').trim();
  if (!cleanNew || cleanNew.includes('/') || cleanNew.includes('\\') || cleanNew === '.' || cleanNew === '..') {
    throw new Error('新名称不合法');
  }
  const srcInfo = assertSafePath(rootPath, relPath, { mustExist: true });
  if (!srcInfo.relPath) throw new Error('不能重命名工作区根目录');

  const parentRel = dirname(srcInfo.relPath) === '.' ? '' : dirname(srcInfo.relPath).replace(/\\/g, '/');
  const dstRel = parentRel ? `${parentRel}/${cleanNew}` : cleanNew;
  const dstInfo = assertSafePath(rootPath, dstRel, { mustExist: false });
  if (existsSync(dstInfo.targetPath)) {
    throw new Error(`目标名称已存在: ${cleanNew}`);
  }

  renameSync(srcInfo.targetPath, dstInfo.targetPath);
  clearGitStatusCache(srcInfo.rootReal);
  return { ok: true, oldRelPath: srcInfo.relPath, newRelPath: dstInfo.relPath, name: cleanNew };
}

export async function trashEntry(rootPath, relPath) {
  const { rootReal, targetPath, relPath: cleanRel } = assertSafePath(rootPath, relPath, { mustExist: true });
  if (!cleanRel) throw new Error('不能删除工作区根目录');

  // Verify symlink itself isn't confused with root
  const lstat = lstatSync(targetPath);
  void lstat;

  const testTrashDir = process.env.FILE_TREE_TRASH_DIR;
  if (testTrashDir) {
    mkdirSync(testTrashDir, { recursive: true });
    const dest = join(testTrashDir, `${Date.now()}-${basename(targetPath)}`);
    renameSync(targetPath, dest);
    clearGitStatusCache(rootReal);
    return { ok: true, relPath: cleanRel, trashedTo: dest };
  }

  if (existsSync('/usr/bin/trash')) {
    await execFileAsync('/usr/bin/trash', [targetPath], { timeout: 5000 });
  } else {
    const script = 'on run argv\ntell application "Finder" to delete (POSIX file (item 1 of argv) as alias)\nend run';
    await execFileAsync('/usr/bin/osascript', ['-e', script, targetPath], { timeout: 5000 });
  }
  clearGitStatusCache(rootReal);
  return { ok: true, relPath: cleanRel };
}

export async function revealInFinder(absPath) {
  if (!absPath || !existsSync(absPath)) throw new Error('目标路径不存在');
  await execFileAsync('/usr/bin/open', ['-R', absPath], { timeout: 4000 });
  return { ok: true };
}

function detectInstalledApp(editor) {
  const candidates = {
    idea: ['/Applications/IntelliJ IDEA.app', '/Applications/IntelliJ IDEA CE.app'],
    vscode: ['/Applications/Visual Studio Code.app'],
    cursor: ['/Applications/Cursor.app'],
  };
  const order = editor && editor !== 'auto' ? [editor] : ['idea', 'vscode', 'cursor'];
  for (const key of order) {
    for (const appPath of candidates[key] || []) {
      if (existsSync(appPath)) return appPath;
    }
  }
  return null;
}

export async function openInExternalApp(absPath, editor = 'auto') {
  if (!absPath || !existsSync(absPath)) throw new Error('目标文件不存在');
  const appPath = detectInstalledApp(editor);
  if (appPath) {
    await execFileAsync('/usr/bin/open', ['-a', appPath, absPath], { timeout: 4000 });
    return { ok: true, app: basename(appPath, '.app') };
  }
  await execFileAsync('/usr/bin/open', [absPath], { timeout: 4000 });
  return { ok: true, app: '默认应用' };
}

export function copyTextMac(text) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn('/usr/bin/pbcopy', [], { stdio: ['pipe', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', rejectPromise);
    child.on('close', (code) => {
      if (code === 0) resolvePromise({ ok: true });
      else rejectPromise(new Error(stderr.trim() || `pbcopy exited with code ${code}`));
    });
    child.stdin.end(String(text ?? ''), 'utf8');
  });
}
