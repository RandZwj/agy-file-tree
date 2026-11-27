import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Response, SidecarApp } from 'sidecar_sdk';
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

// Track currently authorized workspace roots in memory
let allowedRootsMap = new Map(); // resolved rootPath -> workspace descriptor

function requireAllowedRoot(rootPath) {
  const key = resolve(String(rootPath || ''));
  const entry = allowedRootsMap.get(key);
  if (!entry) {
    throw new Error('未授权的工作区根目录，请刷新后重试');
  }
  return entry;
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

// ---------------------------------------------------------------------------
// Workspace & Tree APIs
// ---------------------------------------------------------------------------
app.api(
  '/api/workspaces',
  wrapApi(async (data) => {
    const workspaceUris = Array.isArray(data.workspaceUris) ? data.workspaceUris : [];
    const extraRoots = Array.isArray(data.extraRoots) ? data.extraRoots : [];
    const workspaces = resolveWorkspaces(workspaceUris, extraRoots);
    const nextMap = new Map();
    for (const ws of workspaces) {
      nextMap.set(resolve(ws.rootPath), ws);
    }
    allowedRootsMap = nextMap;
    return { workspaces };
  })
);

app.api(
  '/api/tree',
  wrapApi(async (data) => {
    const ws = requireAllowedRoot(data.rootPath);
    return listDirectory(ws.rootPath, data.relDir || '', {
      showHidden: Boolean(data.showHidden),
      gitOnly: Boolean(data.gitOnly),
    });
  })
);

app.api(
  '/api/git-status',
  wrapApi(async (data) => {
    const ws = requireAllowedRoot(data.rootPath);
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
    const roots = Array.from(allowedRootsMap.values());
    if (data.scopeRoot) requireAllowedRoot(data.scopeRoot);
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
    const roots = Array.from(allowedRootsMap.values());
    if (data.scopeRoot) requireAllowedRoot(data.scopeRoot);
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
// File Read, Lightweight Edit & Safe OS Operations
// ---------------------------------------------------------------------------
app.api(
  '/api/read-file',
  wrapApi(async (data) => {
    const ws = requireAllowedRoot(data.rootPath);
    const file = readFilePreview(ws.rootPath, data.relPath || '');
    return { file };
  })
);

app.api(
  '/api/raw-image',
  wrapApi(async (data) => {
    const ws = requireAllowedRoot(data.rootPath);
    return readRawImage(ws.rootPath, data.relPath || '', data.baseRelDir || '');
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
    const ws = requireAllowedRoot(data.rootPath);
    const target = data.relPath ? join(ws.rootPath, data.relPath) : ws.rootPath;
    return revealInFinder(target);
  })
);

app.api(
  '/api/open-external',
  wrapApi(async (data) => {
    const ws = requireAllowedRoot(data.rootPath);
    const target = data.relPath ? join(ws.rootPath, data.relPath) : ws.rootPath;
    return openInExternalApp(target, data.editor || 'auto');
  })
);

app.api(
  '/api/copy',
  wrapApi(async (data) => copyTextMac(data.text ?? ''))
);

await app.run();
