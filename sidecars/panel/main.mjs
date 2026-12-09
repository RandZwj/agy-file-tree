import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Response, SidecarApp } from 'sidecar_sdk';
import {
  deleteAnnotation,
  listAnnotations,
  markAnnotationsSent,
  upsertAnnotation,
} from './annotation-service.mjs';
import {
  consumePendingOpenRequest,
  extractConversationReferences,
  getConversationBrainDir,
  listConversationArtifacts,
  resolveLinkTarget,
} from './context-service.mjs';
import {
  copyTextMac,
  createEntry,
  getWorkspaceGitStatus,
  listDirectory,
  openInExternalApp,
  readFilePreview,
  readRawImage,
  renameEntry,
  resolveWorkspaces,
  revealInFinder,
  searchContent,
  searchFiles,
  trashEntry,
  writeFileContent,
} from './fs-service.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const app = new SidecarApp();

const readLocal = (name) => readFileSync(join(HERE, name), 'utf8');
const noCacheResponse = (content, contentType) =>
  new Response(content, {
    contentType,
    headers: {
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      Pragma: 'no-cache',
      Expires: '0',
    },
  });

// Track currently authorized workspace roots per conversation, brain roots, and read-only cited files
const allowedRootsByConv = new Map(); // convKey -> Map<resolved rootPath, workspace descriptor>
let lastActiveRootsMap = new Map(); // fallback when conversationId is omitted
const allowedBrainRoots = new Set(); // resolved brain/<conversationId> dirs
const allowedReadOnlyFiles = new Set(); // exact realpaths of cited/linked files

function normalizeConvKey(convId) {
  const s = String(convId || '').trim();
  return s || 'default';
}

function getAllowedRootsMap(convId) {
  const key = normalizeConvKey(convId);
  if (allowedRootsByConv.has(key)) return allowedRootsByConv.get(key);
  return lastActiveRootsMap;
}

function getAllowedRootsList(convId) {
  return Array.from(getAllowedRootsMap(convId).values());
}

function findAllowedRoot(resolvedKey, convId) {
  const scoped = getAllowedRootsMap(convId);
  if (scoped.has(resolvedKey)) return scoped.get(resolvedKey);
  if (lastActiveRootsMap.has(resolvedKey)) return lastActiveRootsMap.get(resolvedKey);
  for (const map of allowedRootsByConv.values()) {
    if (map.has(resolvedKey)) return map.get(resolvedKey);
  }
  return null;
}

function requireAllowedRoot(rootPath, convId) {
  const key = resolve(String(rootPath || ''));
  const entry = findAllowedRoot(key, convId);
  if (!entry) {
    throw new Error('未授权的工作区根目录，请刷新后重试');
  }
  return entry;
}

function requireReadableRoot(rootPath, relPath = '', convId = '') {
  const key = resolve(String(rootPath || ''));
  const ws = findAllowedRoot(key, convId);
  if (ws) return { rootPath: ws.rootPath, readOnly: false };

  let realKey = key;
  try {
    if (existsSync(key)) realKey = realpathSync(key);
  } catch {}

  if (allowedBrainRoots.has(realKey)) {
    return { rootPath: realKey, readOnly: true, isBrain: true };
  }

  if (relPath) {
    const candidate = resolve(realKey, String(relPath));
    try {
      if (existsSync(candidate)) {
        const realCandidate = realpathSync(candidate);
        if (allowedReadOnlyFiles.has(realCandidate)) {
          return {
            rootPath: dirname(realCandidate),
            relPath: basename(realCandidate),
            readOnly: true,
            virtualRoot: true,
          };
        }
      }
    } catch {}
  }

  throw new Error('未授权的文件路径，请刷新后重试');
}

function wrapApi(handler) {
  return async (data) => {
    try {
      const result = await handler(data || {});
      if (result && typeof result === 'object' && 'ok' in result) {
        return result;
      }
      return { ok: true, ...result };
    } catch (err) {
      return {
        ok: false,
        error: String(err?.stderr?.trim() || err?.message || err || '未知错误'),
      };
    }
  };
}

// ---------------------------------------------------------------------------
// Static Pages & Assets
// ---------------------------------------------------------------------------
app.page('/', () => noCacheResponse(readLocal('index.html'), 'text/html; charset=utf-8'));
app.page('/app.js', () => noCacheResponse(readLocal('app.js'), 'application/javascript; charset=utf-8'));
app.api('/styles.css', () => noCacheResponse(readLocal('styles.css'), 'text/css; charset=utf-8'), 'GET');
app.api(
  '/vendor/mermaid.min.js',
  () => {
    const vendorPath = join(HERE, 'vendor', 'mermaid.min.js');
    if (!existsSync(vendorPath)) {
      return new Response('// mermaid vendor asset not installed', {
        status: 404,
        contentType: 'application/javascript; charset=utf-8',
      });
    }
    return new Response(readFileSync(vendorPath, 'utf8'), {
      contentType: 'application/javascript; charset=utf-8',
      headers: { 'Cache-Control': 'public, max-age=86400' },
    });
  },
  'GET'
);

// ---------------------------------------------------------------------------
// Workspace & Tree APIs
// ---------------------------------------------------------------------------
app.api(
  '/api/workspaces',
  wrapApi(async (data) => {
    const convKey = normalizeConvKey(data.conversationId);
    const workspaceUris = Array.isArray(data.workspaceUris) ? data.workspaceUris : [];
    const extraRoots = Array.isArray(data.extraRoots) ? data.extraRoots : [];
    const workspaces = resolveWorkspaces(workspaceUris, extraRoots);
    const nextMap = new Map();
    for (const ws of workspaces) {
      nextMap.set(resolve(ws.rootPath), ws);
    }
    allowedRootsByConv.set(convKey, nextMap);
    lastActiveRootsMap = nextMap;
    return { workspaces };
  })
);

app.api(
  '/api/tree',
  wrapApi(async (data) => {
    const ws = requireAllowedRoot(data.rootPath, data.conversationId);
    return listDirectory(ws.rootPath, data.relDir || '', {
      showHidden: Boolean(data.showHidden),
      gitOnly: Boolean(data.gitOnly),
    });
  })
);

app.api(
  '/api/git-status',
  wrapApi(async (data) => {
    const ws = requireAllowedRoot(data.rootPath, data.conversationId);
    const status = await getWorkspaceGitStatus(ws.rootPath, { force: Boolean(data.force) });
    return { status };
  })
);

// ---------------------------------------------------------------------------
// Dual-Mode Search APIs
// ---------------------------------------------------------------------------
app.api(
  '/api/search-files',
  wrapApi(async (data) => {
    const roots = getAllowedRootsList(data.conversationId);
    if (data.scopeRoot) requireAllowedRoot(data.scopeRoot, data.conversationId);
    return searchFiles(roots, data.query || '', {
      scopeRoot: data.scopeRoot ? resolve(data.scopeRoot) : '',
      scopeRelDir: data.scopeRelDir || '',
      showHidden: Boolean(data.showHidden),
      exact: Boolean(data.exact),
      caseSensitive: Boolean(data.caseSensitive),
      limit: Number(data.limit) || 150,
    });
  })
);

app.api(
  '/api/search-content',
  wrapApi(async (data) => {
    const roots = getAllowedRootsList(data.conversationId);
    if (data.scopeRoot) requireAllowedRoot(data.scopeRoot, data.conversationId);
    return searchContent(roots, data.query || '', {
      scopeRoot: data.scopeRoot ? resolve(data.scopeRoot) : '',
      scopeRelDir: data.scopeRelDir || '',
      caseSensitive: Boolean(data.caseSensitive),
      regex: Boolean(data.regex),
      exact: Boolean(data.exact),
    });
  })
);

// ---------------------------------------------------------------------------
// Conversation Context (Plans & Cited References) + Link Resolution
// ---------------------------------------------------------------------------
app.api(
  '/api/conversation-context',
  wrapApi(async (data) => {
    const convId = String(data.conversationId || '');
    const workspaces = getAllowedRootsList(convId);
    const { brainRoot, artifacts } = listConversationArtifacts(convId);
    if (brainRoot) {
      allowedBrainRoots.add(brainRoot);
    }
    const { references, allowedFiles } = extractConversationReferences(convId, workspaces);
    for (const f of allowedFiles) {
      allowedReadOnlyFiles.add(f);
    }
    return { brainRoot, artifacts, references };
  })
);

app.api(
  '/api/resolve-link',
  wrapApi(async (data) => {
    const convId = String(data.conversationId || '');
    const brainRoot = getConversationBrainDir(convId);
    if (brainRoot) allowedBrainRoots.add(brainRoot);
    const workspaces = getAllowedRootsList(convId);
    const target = resolveLinkTarget(data.href || '', {
      currentRootPath: data.currentRootPath || '',
      currentRelPath: data.currentRelPath || '',
      workspaces,
      brainRoot,
      allowBrainExternalReadOnly: true,
    });
    if (target.kind === 'file' && target.realPath && target.virtualRoot) {
      allowedReadOnlyFiles.add(target.realPath);
    }
    return { target };
  })
);

app.api(
  '/api/consume-open-request',
  wrapApi(async (data) => {
    const convId = String(data.conversationId || '');
    const brainRoot = getConversationBrainDir(convId);
    if (brainRoot) allowedBrainRoots.add(brainRoot);
    const workspaces = getAllowedRootsList(convId);
    const request = consumePendingOpenRequest(convId, { workspaces, brainRoot });
    if (request && request.kind === 'file' && request.realPath && request.virtualRoot) {
      allowedReadOnlyFiles.add(request.realPath);
    }
    return { request };
  })
);

// ---------------------------------------------------------------------------
// Inline Annotations Persistence APIs
// ---------------------------------------------------------------------------
app.api(
  '/api/annotations/list',
  wrapApi(async (data) => {
    const annotations = listAnnotations(data.conversationId || 'default', {
      rootPath: data.rootPath || '',
      relPath: data.relPath || '',
      status: data.status || '',
    });
    return { annotations };
  })
);

app.api(
  '/api/annotations/upsert',
  wrapApi(async (data) => upsertAnnotation(data.conversationId || 'default', data))
);

app.api(
  '/api/annotations/delete',
  wrapApi(async (data) =>
    deleteAnnotation(data.conversationId || 'default', {
      id: data.id || '',
      clearSent: Boolean(data.clearSent),
      rootPath: data.rootPath || '',
      relPath: data.relPath || '',
    })
  )
);

app.api(
  '/api/annotations/mark-sent',
  wrapApi(async (data) => markAnnotationsSent(data.conversationId || 'default', data.ids || []))
);

// ---------------------------------------------------------------------------
// File Read, Lightweight Edit & Safe OS Operations
// ---------------------------------------------------------------------------
app.api(
  '/api/read-file',
  wrapApi(async (data) => {
    const target = requireReadableRoot(data.rootPath, data.relPath || '');
    const rel = target.relPath || data.relPath || '';
    const file = readFilePreview(target.rootPath, rel);
    if (target.readOnly) {
      file.editable = false;
      file.readOnly = true;
      file.isBrain = Boolean(target.isBrain);
      file.virtualRoot = Boolean(target.virtualRoot);
    }
    return { file };
  })
);

app.api(
  '/api/raw-image',
  wrapApi(async (data) => {
    const target = requireReadableRoot(data.rootPath, data.relPath || '');
    return readRawImage(target.rootPath, data.relPath || '', data.baseRelDir || '');
  })
);

app.api(
  '/api/write-file',
  wrapApi(async (data) => {
    const ws = requireAllowedRoot(data.rootPath);
    return writeFileContent(ws.rootPath, data.relPath || '', data.content ?? '', {
      expectedMtimeMs: data.expectedMtimeMs ?? null,
      force: Boolean(data.force),
    });
  })
);

app.api(
  '/api/create',
  wrapApi(async (data) => {
    const ws = requireAllowedRoot(data.rootPath);
    return createEntry(ws.rootPath, data.parentRelDir || '', data.name || '', data.type || 'file');
  })
);

app.api(
  '/api/rename',
  wrapApi(async (data) => {
    const ws = requireAllowedRoot(data.rootPath);
    return renameEntry(ws.rootPath, data.relPath || '', data.newName || '');
  })
);

app.api(
  '/api/trash',
  wrapApi(async (data) => {
    const ws = requireAllowedRoot(data.rootPath);
    return trashEntry(ws.rootPath, data.relPath || '');
  })
);

app.api(
  '/api/reveal',
  wrapApi(async (data) => {
    const targetRoot = requireReadableRoot(data.rootPath, data.relPath || '');
    const rel = targetRoot.relPath || data.relPath || '';
    const target = rel ? join(targetRoot.rootPath, rel) : targetRoot.rootPath;
    return revealInFinder(target);
  })
);

app.api(
  '/api/open-external',
  wrapApi(async (data) => {
    const targetRoot = requireReadableRoot(data.rootPath, data.relPath || '');
    const rel = targetRoot.relPath || data.relPath || '';
    const target = rel ? join(targetRoot.rootPath, rel) : targetRoot.rootPath;
    return openInExternalApp(target, data.editor || 'auto');
  })
);

app.api(
  '/api/copy',
  wrapApi(async (data) => copyTextMac(data.text ?? ''))
);

await app.run();
