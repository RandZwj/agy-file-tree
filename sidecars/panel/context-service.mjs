import { existsSync, readdirSync, readFileSync, realpathSync, statSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SKIP_BRAIN_DIRS = new Set([
  '.system_generated',
  '.user_uploaded',
  'chunks',
  'browser_sandbox',
  'scratch',
]);

// Cache transcript parsing by file signature (size + mtimeMs)
const transcriptCache = new Map();

export function sanitizeConversationId(conversationId) {
  const s = String(conversationId || '').trim();
  if (!s || s === 'default') return '';
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(s)) return '';
  return s;
}

export function getBrainBaseDir() {
  return resolve(
    process.env.FILE_TREE_BRAIN_ROOT || join(homedir(), '.gemini', 'antigravity', 'brain')
  );
}

function isWithinDir(rootReal, targetReal) {
  if (targetReal === rootReal) return true;
  const prefix = rootReal.endsWith(sep) ? rootReal : rootReal + sep;
  return targetReal.startsWith(prefix);
}

export function getConversationBrainDir(conversationId) {
  const cleanId = sanitizeConversationId(conversationId);
  if (!cleanId) return null;
  const baseDir = getBrainBaseDir();
  if (!existsSync(baseDir)) return null;
  const candidate = join(baseDir, cleanId);
  if (!existsSync(candidate)) return null;
  try {
    const baseReal = realpathSync(baseDir);
    const targetReal = realpathSync(candidate);
    if (!isWithinDir(baseReal, targetReal)) return null;
    if (!statSync(targetReal).isDirectory()) return null;
    return targetReal;
  } catch {
    return null;
  }
}

function extractMarkdownTitle(filePath) {
  try {
    const raw = readFileSync(filePath, 'utf8').slice(0, 4096);
    const lines = raw.split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/^\s*#\s+(.+?)\s*#*$/);
      if (m && m[1].trim()) return m[1].trim();
    }
  } catch {}
  return basename(filePath);
}

function classifyArtifactBadge(relPath) {
  const lower = relPath.toLowerCase();
  if (lower.includes('plan')) return 'Plan';
  if (lower.includes('walkthrough')) return 'Walkthrough';
  if (lower.includes('task')) return 'Task';
  return 'Doc';
}

export function listConversationArtifacts(conversationId) {
  const brainDir = getConversationBrainDir(conversationId);
  if (!brainDir) return { brainRoot: null, artifacts: [] };

  const artifacts = [];

  const scan = (absDir, relPrefix, depth) => {
    if (depth > 2) return;
    let entries;
    try {
      entries = readdirSync(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isDirectory()) {
        if (SKIP_BRAIN_DIRS.has(entry.name)) continue;
        scan(
          join(absDir, entry.name),
          relPrefix ? `${relPrefix}/${entry.name}` : entry.name,
          depth + 1
        );
        continue;
      }
      if (!entry.isFile()) continue;
      const ext = extname(entry.name).toLowerCase();
      if (ext !== '.md' && ext !== '.markdown') continue;

      const absPath = join(absDir, entry.name);
      const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      try {
        const real = realpathSync(absPath);
        if (!isWithinDir(brainDir, real)) continue;
        const st = statSync(real);
        artifacts.push({
          name: entry.name,
          title: extractMarkdownTitle(real),
          relPath,
          rootPath: brainDir,
          rootName: 'Plans',
          mtimeMs: st.mtimeMs,
          size: st.size,
          badge: classifyArtifactBadge(relPath),
          isBrain: true,
        });
      } catch {}
    }
  };

  scan(brainDir, '', 0);
  artifacts.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return { brainRoot: brainDir, artifacts };
}

export function parseFileHref(rawHref) {
  const trimmed = String(rawHref || '').trim();
  if (!trimmed) return { kind: 'empty' };
  if (trimmed.startsWith('#')) {
    return { kind: 'anchor', anchor: trimmed.slice(1) };
  }
  if (/^(https?:|mailto:|tel:)/i.test(trimmed)) {
    return { kind: 'external', href: trimmed };
  }

  // Split fragment (#L10-L20 or #heading)
  let pathPart = trimmed;
  let fragment = '';
  const hashIdx = trimmed.indexOf('#');
  if (hashIdx !== -1) {
    pathPart = trimmed.slice(0, hashIdx);
    fragment = trimmed.slice(hashIdx + 1);
  }
  // Drop query string if present on path
  const qIdx = pathPart.indexOf('?');
  if (qIdx !== -1) {
    pathPart = pathPart.slice(0, qIdx);
  }

  let lineStart = null;
  let lineEnd = null;
  let anchor = '';

  if (fragment) {
    const lineMatch = fragment.match(/^L?(\d+)(?:-L?(\d+))?$/i);
    if (lineMatch) {
      lineStart = Number(lineMatch[1]);
      lineEnd = lineMatch[2] ? Number(lineMatch[2]) : lineStart;
      if (lineEnd < lineStart) [lineStart, lineEnd] = [lineEnd, lineStart];
    } else {
      anchor = decodeURIComponentSafe(fragment);
    }
  } else {
    // Also support trailing :10 or :10-20 on non-URL paths
    const colonLine = pathPart.match(/^(.+?):(\d+)(?:-(\d+))?$/);
    if (colonLine && !/^file:$/i.test(colonLine[1])) {
      pathPart = colonLine[1];
      lineStart = Number(colonLine[2]);
      lineEnd = colonLine[3] ? Number(colonLine[3]) : lineStart;
    }
  }

  let isFileUrl = false;
  let localPath = '';
  if (/^file:\/\//i.test(pathPart)) {
    isFileUrl = true;
    try {
      localPath = fileURLToPath(pathPart);
    } catch {
      localPath = decodeURIComponentSafe(pathPart.replace(/^file:\/\//i, ''));
    }
  } else {
    localPath = decodeURIComponentSafe(pathPart);
  }

  return {
    kind: 'path',
    isFileUrl,
    localPath,
    lineStart,
    lineEnd,
    anchor,
  };
}

function decodeURIComponentSafe(str) {
  try {
    return decodeURIComponent(str);
  } catch {
    return str;
  }
}

function locateInAuthorizedRoots(realTarget, workspaces = [], brainRoot = null) {
  // Prefer matching workspace root with longest prefix
  const sortedWs = [...workspaces].sort((a, b) => b.rootPath.length - a.rootPath.length);
  for (const ws of sortedWs) {
    if (!ws?.rootPath) continue;
    let wsReal = ws.rootPath;
    try {
      wsReal = realpathSync(ws.rootPath);
    } catch {
      continue;
    }
    if (isWithinDir(wsReal, realTarget)) {
      const rel = relative(wsReal, realTarget).split(sep).join('/');
      if (rel && !rel.startsWith('..')) {
        return {
          rootPath: wsReal,
          rootName: ws.name || basename(wsReal),
          relPath: rel,
          isBrain: false,
          inWorkspace: true,
        };
      }
    }
  }

  if (brainRoot) {
    let brainReal = brainRoot;
    try {
      brainReal = realpathSync(brainRoot);
    } catch {}
    if (isWithinDir(brainReal, realTarget)) {
      const rel = relative(brainReal, realTarget).split(sep).join('/');
      if (rel && !rel.startsWith('..')) {
        return {
          rootPath: brainReal,
          rootName: 'Plans',
          relPath: rel,
          isBrain: true,
          inWorkspace: false,
        };
      }
    }
  }

  return null;
}

export function extractConversationReferences(conversationId, workspaces = []) {
  const brainDir = getConversationBrainDir(conversationId);
  if (!brainDir) return { references: [], allowedFiles: [] };

  const transcriptPath = join(brainDir, '.system_generated', 'logs', 'transcript.jsonl');
  if (!existsSync(transcriptPath)) return { references: [], allowedFiles: [] };

  let st;
  try {
    st = statSync(transcriptPath);
  } catch {
    return { references: [], allowedFiles: [] };
  }

  let rawMatches;
  const cached = transcriptCache.get(transcriptPath);
  if (cached && cached.size === st.size && cached.mtimeMs === st.mtimeMs) {
    rawMatches = cached.rawMatches;
  } else {
    rawMatches = [];
    try {
      const content = readFileSync(transcriptPath, 'utf8');
      const lines = content.split('\n');
      const linkRegex = /\[([^\]]+)\]\((file:\/\/[^)\s]+)\)/g;
      for (const line of lines) {
        if (!line || !line.includes('file://')) continue;
        let entry;
        try {
          entry = JSON.parse(line);
        } catch {
          continue;
        }
        if (entry?.type !== 'PLANNER_RESPONSE' || typeof entry.content !== 'string') continue;
        let m;
        linkRegex.lastIndex = 0;
        while ((m = linkRegex.exec(entry.content)) !== null) {
          rawMatches.push({
            label: m[1].trim(),
            href: m[2].trim(),
            stepIndex: entry.step_index ?? 0,
            createdAt: entry.created_at || '',
          });
        }
      }
    } catch {}
    transcriptCache.set(transcriptPath, { size: st.size, mtimeMs: st.mtimeMs, rawMatches });
  }

  // Deduplicate keeping most recent occurrence first
  const seen = new Set();
  const references = [];
  const allowedFiles = new Set();

  for (let i = rawMatches.length - 1; i >= 0; i--) {
    const item = rawMatches[i];
    const parsed = parseFileHref(item.href);
    if (parsed.kind !== 'path' || !parsed.localPath) continue;
    if (parsed.localPath.includes('/.system_generated/')) continue;
    if (!existsSync(parsed.localPath)) continue;

    let realTarget;
    try {
      realTarget = realpathSync(parsed.localPath);
      if (!statSync(realTarget).isFile()) continue;
    } catch {
      continue;
    }

    const dedupeKey = `${realTarget}::${parsed.lineStart || ''}::${parsed.lineEnd || ''}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const located = locateInAuthorizedRoots(realTarget, workspaces, brainDir);
    allowedFiles.add(realTarget);

    if (located) {
      // Skip brain markdown artifacts already listed in the Plans section unless cited with line numbers
      if (located.isBrain && !parsed.lineStart) continue;
      references.push({
        label: item.label || basename(realTarget),
        name: basename(realTarget),
        rootPath: located.rootPath,
        rootName: located.rootName,
        relPath: located.relPath,
        realPath: realTarget,
        lineStart: parsed.lineStart,
        lineEnd: parsed.lineEnd,
        isBrain: located.isBrain,
        inWorkspace: located.inWorkspace,
        readOnly: located.isBrain,
      });
    } else {
      // Cited outside mounted workspaces: expose as safe read-only virtual file reference
      const parentDir = dirname(realTarget);
      references.push({
        label: item.label || basename(realTarget),
        name: basename(realTarget),
        rootPath: parentDir,
        rootName: basename(parentDir) || parentDir,
        relPath: basename(realTarget),
        realPath: realTarget,
        lineStart: parsed.lineStart,
        lineEnd: parsed.lineEnd,
        isBrain: false,
        inWorkspace: false,
        readOnly: true,
        virtualRoot: true,
      });
    }

    if (references.length >= 60) break;
  }

  return { references, allowedFiles: Array.from(allowedFiles) };
}

export function resolveLinkTarget(
  rawHref,
  {
    currentRootPath = '',
    currentRelPath = '',
    workspaces = [],
    brainRoot = null,
    allowBrainExternalReadOnly = false,
  } = {}
) {
  const parsed = parseFileHref(rawHref);
  if (parsed.kind === 'empty' || parsed.kind === 'anchor' || parsed.kind === 'external') {
    return parsed;
  }

  let candidateAbs = '';
  if (parsed.isFileUrl || isAbsolute(parsed.localPath)) {
    candidateAbs = resolve(parsed.localPath);
  } else if (currentRootPath) {
    const baseDir = currentRelPath
      ? dirname(join(currentRootPath, currentRelPath))
      : currentRootPath;
    candidateAbs = resolve(baseDir, parsed.localPath);
  } else {
    return { kind: 'out_of_scope', error: '无法解析相对路径：缺少当前文件上下文' };
  }

  if (!existsSync(candidateAbs)) {
    return { kind: 'not_found', error: `目标文件不存在: ${parsed.localPath}` };
  }

  let realTarget;
  try {
    realTarget = realpathSync(candidateAbs);
    if (!statSync(realTarget).isFile()) {
      return { kind: 'not_file', error: '目标不是可预览的文件' };
    }
  } catch (err) {
    return { kind: 'not_found', error: String(err?.message || err) };
  }

  const located = locateInAuthorizedRoots(realTarget, workspaces, brainRoot);
  if (located) {
    return {
      kind: 'file',
      rootPath: located.rootPath,
      rootName: located.rootName,
      relPath: located.relPath,
      realPath: realTarget,
      lineStart: parsed.lineStart,
      lineEnd: parsed.lineEnd,
      anchor: parsed.anchor,
      isBrain: located.isBrain,
      readOnly: located.isBrain,
    };
  }

  // If link was clicked from inside a brain Plan/Walkthrough document (or explicit file:// link inside trusted doc),
  // allow safe read-only preview of that exact file even when no workspace is mounted.
  if (allowBrainExternalReadOnly && parsed.isFileUrl) {
    const parentDir = dirname(realTarget);
    return {
      kind: 'file',
      rootPath: parentDir,
      rootName: basename(parentDir) || parentDir,
      relPath: basename(realTarget),
      realPath: realTarget,
      lineStart: parsed.lineStart,
      lineEnd: parsed.lineEnd,
      anchor: parsed.anchor,
      isBrain: false,
      readOnly: true,
      virtualRoot: true,
    };
  }

  return {
    kind: 'out_of_scope',
    error: '目标文件超出当前已授权工作区范围',
  };
}

export function getOpenRequestPath() {
  const base = resolve(
    process.env.FILE_TREE_DATA_DIR ||
      join(homedir(), '.gemini', 'antigravity', 'sidecar_data', 'file-tree')
  );
  return join(base, 'open-request.json');
}

/**
 * Consume a one-shot cross-plugin open request (e.g. sent from Git Tree) for the matching conversation.
 */
export function consumePendingOpenRequest(conversationId, options = {}) {
  const { workspaces = [], brainRoot = null, maxAgeMs = 5 * 60 * 1000 } = options;
  const reqPath = getOpenRequestPath();
  if (!existsSync(reqPath)) return null;

  let req;
  try {
    req = JSON.parse(readFileSync(reqPath, 'utf8'));
  } catch {
    try {
      unlinkSync(reqPath);
    } catch {}
    return null;
  }

  if (!req || typeof req !== 'object') {
    try {
      unlinkSync(reqPath);
    } catch {}
    return null;
  }

  const createdAt = Number(req.createdAt || 0);
  if (createdAt > 0 && Date.now() - createdAt > maxAgeMs) {
    try {
      unlinkSync(reqPath);
    } catch {}
    return null;
  }

  const reqConv = sanitizeConversationId(req.conversationId);
  const curConv = sanitizeConversationId(conversationId);
  if (reqConv && curConv && reqConv !== curConv) {
    return null;
  }

  try {
    unlinkSync(reqPath);
  } catch {}

  const candidateAbs = req.absPath
    ? resolve(String(req.absPath))
    : req.repoRoot && req.relPath
      ? resolve(String(req.repoRoot), String(req.relPath))
      : '';
  if (!candidateAbs || !existsSync(candidateAbs)) {
    return {
      kind: 'not_found',
      id: String(req.id || ''),
      source: String(req.source || 'external'),
      error: '目标文件已不存在，无法打开',
    };
  }

  let realTarget;
  try {
    realTarget = realpathSync(candidateAbs);
    if (!statSync(realTarget).isFile()) {
      return {
        kind: 'not_file',
        id: String(req.id || ''),
        source: String(req.source || 'external'),
        error: '目标路径不是可预览的文件',
      };
    }
  } catch (err) {
    return {
      kind: 'not_found',
      id: String(req.id || ''),
      source: String(req.source || 'external'),
      error: String(err?.message || err),
    };
  }

  const located = locateInAuthorizedRoots(realTarget, workspaces, brainRoot);
  if (located) {
    return {
      kind: 'file',
      id: String(req.id || ''),
      source: String(req.source || 'external'),
      rootPath: located.rootPath,
      rootName: located.rootName,
      relPath: located.relPath,
      realPath: realTarget,
      isBrain: located.isBrain,
      readOnly: located.isBrain,
      virtualRoot: false,
      locateInTree: req.locateInTree !== false,
    };
  }

  const parentDir = dirname(realTarget);
  return {
    kind: 'file',
    id: String(req.id || ''),
    source: String(req.source || 'external'),
    rootPath: parentDir,
    rootName: basename(parentDir) || parentDir,
    relPath: basename(realTarget),
    realPath: realTarget,
    isBrain: false,
    readOnly: true,
    virtualRoot: true,
    locateInTree: false,
  };
}
