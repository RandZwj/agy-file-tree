(() => {
const $ = (id) => document.getElementById(id);
const getSidecar = () => window.sidecar;

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const ICONS = {
  chevron: `<svg class="ico ico-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>`,
  folder: `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>`,
  folderOpen: `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/></svg>`,
  file: `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/></svg>`,
  code: `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`,
  markdown: `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><path d="M8 15v-4l2 2 2-2v4"/><path d="M16 11v4"/><path d="m14.5 13.5 1.5 1.5 1.5-1.5"/></svg>`,
  image: `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>`,
  close: `<svg class="ico ico-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`,
};

const EXTRA_ROOTS_KEY = 'file-tree:extra-roots:v1';
const LAYOUT_PREF_KEY = 'file-tree:layout-pref:v1';
const SPLIT_SIZE_KEY = 'file-tree:split-size:v1';
const MAX_TABS = 16;

const state = {
  conversationId: 'default',
  workspaceUris: [],
  extraRoots: [],
  workspaces: [],
  showHidden: false,
  gitOnly: false,
  treeCollapsed: false,
  layoutPref: 'auto', // 'auto' | 'horizontal' | 'vertical'
  effectiveLayout: 'horizontal',
  expandedDirs: new Map(), // rootPath -> Set<relDir>
  dirCache: new Map(), // `${rootPath}::${relDir}` -> items[]
  gitStatusMap: new Map(), // rootPath -> { files, dirs, dirtyCount }
  searchMode: 'files', // 'files' | 'text'
  searchQuery: '',
  searchScope: null, // { rootPath, rootName, relDir }
  exactMatch: false,
  caseSensitive: false,
  regex: false,
  tabs: [], // { key, rootPath, rootName, relPath, name, file, loading, editing, draftContent, dirty, mdMode, showToc, wrap, scrollTop, selStart, selEnd, jumpLine, findQuery, findIdx }
  activeTabKey: null,
  lastClickedLine: null,
};

// Action debounce & rotating refresh spinner guard
const actionInFlight = new Set();
const actionLastFinished = new Map();

function createLoadingSpinnerSvg(small = false) {
  const tpl = document.createElement('template');
  tpl.innerHTML = `<svg class="ico${small ? ' ico-sm' : ''} ico-spin" data-temp-spinner="1" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>`;
  return tpl.content.firstElementChild;
}

async function withActionGuard(key, btnEl, fn, cooldownMs = 300) {
  const now = Date.now();
  if (actionInFlight.has(key)) return null;
  if (now - (actionLastFinished.get(key) || 0) < cooldownMs) return null;

  actionInFlight.add(key);
  let origIco = null;
  let prevDisplay = '';
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.classList.add('is-loading');
    origIco = btnEl.querySelector(':scope > svg.ico');
    if (origIco) {
      prevDisplay = origIco.style.display;
      origIco.style.display = 'none';
      origIco.before(createLoadingSpinnerSvg(origIco.classList.contains('ico-sm')));
    } else {
      btnEl.prepend(createLoadingSpinnerSvg(true));
    }
  }
  try {
    return await fn();
  } finally {
    actionInFlight.delete(key);
    actionLastFinished.set(key, Date.now());
    if (btnEl) {
      btnEl.querySelectorAll('[data-temp-spinner="1"]').forEach((el) => el.remove());
      if (origIco) origIco.style.display = prevDisplay;
      btnEl.classList.remove('is-loading');
      btnEl.disabled = false;
    }
  }
}

let toastTimer = null;
function showToast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 2800);
}

async function fetchApi(path, body = null) {
  const s = getSidecar();
  if (s && typeof s.fetch === 'function') {
    const res = await s.fetch(path, {
      method: 'POST',
      body: JSON.stringify(body || {}),
    });
    return res.json();
  }
  const token = new URLSearchParams(window.location.search).get('token');
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['X-Sidecar-Token'] = token;
  const res = await fetch(path, {
    method: 'POST',
    headers,
    body: JSON.stringify(body || {}),
  });
  return res.json();
}

async function resolveAllWorkspaceUris() {
  const s = getSidecar();
  const convId =
    s?.conversationId ||
    new URLSearchParams(window.location.search).get('conversationId') ||
    'default';
  state.conversationId = convId;

  const uris = new Set();
  if (convId && convId !== 'default') {
    try {
      const metaRes = await fetchApi('/_sidecar/get-conversation-metadata', {
        conversationId: convId,
      });
      const meta =
        metaRes?.response?.conversationMetadata?.metadata ||
        metaRes?.response?.conversation_metadata?.metadata;
      if (Array.isArray(meta?.workspaces)) {
        for (const w of meta.workspaces) {
          if (w?.workspaceFolderAbsoluteUri) uris.add(w.workspaceFolderAbsoluteUri);
        }
      }
      if (Array.isArray(meta?.workspaceUris)) {
        for (const u of meta.workspaceUris) {
          if (u) uris.add(u);
        }
      }
    } catch {}
  }

  if (s && typeof s.getWorkspaceUris === 'function') {
    try {
      const sidecarUris = await Promise.race([
        s.getWorkspaceUris(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 350)),
      ]);
      if (Array.isArray(sidecarUris)) {
        for (const u of sidecarUris) {
          if (u) uris.add(u);
        }
      }
    } catch {}
  }
  return Array.from(uris);
}

function loadExtraRoots() {
  try {
    const raw = localStorage.getItem(EXTRA_ROOTS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveExtraRoots(list) {
  try {
    localStorage.setItem(EXTRA_ROOTS_KEY, JSON.stringify(list));
  } catch {}
}

function getFileIconSvg(name, type, expanded = false) {
  if (type === 'dir') return expanded ? ICONS.folderOpen : ICONS.folder;
  const lower = String(name || '').toLowerCase();
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return ICONS.markdown;
  if (/\.(png|jpg|jpeg|gif|webp|svg|ico|bmp|avif)$/.test(lower)) return ICONS.image;
  if (/\.(java|kt|sql|py|js|mjs|ts|tsx|jsx|json|yml|yaml|xml|html|css|sh|vue)$/.test(lower)) {
    return ICONS.code;
  }
  return ICONS.file;
}

function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

// ---------------------------------------------------------------------------
// Workspace & Tree Rendering
// ---------------------------------------------------------------------------
async function syncWorkspaces(forceReload = false) {
  try {
    const uris = await resolveAllWorkspaceUris();
    state.workspaceUris = uris;
    state.extraRoots = loadExtraRoots();

    const res = await fetchApi('/api/workspaces', {
      workspaceUris: state.workspaceUris,
      extraRoots: state.extraRoots,
    });
    if (!res.ok) {
      $('header-title').textContent = 'File Tree';
      showToast(`工作区解析失败: ${res.error}`);
      return;
    }

  state.workspaces = res.workspaces || [];
  updateHeaderSummary();

  if (state.workspaces.length === 0) {
    $('tree-empty').hidden = false;
    $('tree-container').hidden = true;
    return;
  }

  $('tree-empty').hidden = true;
  $('tree-container').hidden = false;

  if (forceReload) {
    state.dirCache.clear();
  }

  for (const ws of state.workspaces) {
    if (!state.expandedDirs.has(ws.rootPath)) {
      state.expandedDirs.set(ws.rootPath, new Set([''])); // expand root by default
    }
  }

  await Promise.all(
    state.workspaces.map(async (ws) => {
      const expanded = Array.from(state.expandedDirs.get(ws.rootPath) || ['']);
      await Promise.all(expanded.map((relDir) => loadDirectory(ws.rootPath, relDir, forceReload)));
    })
  );
  renderTree();
  } catch (err) {
    $('header-title').textContent = 'File Tree';
    showToast(`加载工作区失败: ${err?.message || err}`);
  }
}

function updateHeaderSummary() {
  if (state.workspaces.length === 0) {
    $('header-title').textContent = 'File Tree';
    $('header-badge').hidden = true;
  } else if (state.workspaces.length === 1) {
    $('header-title').textContent = state.workspaces[0].name;
    $('header-badge').hidden = true;
  } else {
    $('header-title').textContent = '工作区文件';
    $('header-badge').textContent = `${state.workspaces.length}`;
    $('header-badge').hidden = false;
  }
}

async function loadDirectory(rootPath, relDir = '', force = false) {
  const cacheKey = `${rootPath}::${relDir}`;
  if (!force && state.dirCache.has(cacheKey)) {
    return state.dirCache.get(cacheKey);
  }
  const res = await fetchApi('/api/tree', {
    rootPath,
    relDir,
    showHidden: state.showHidden,
    gitOnly: state.gitOnly,
  });
  if (res.ok) {
    state.dirCache.set(cacheKey, res.items || []);
    const ws = state.workspaces.find((w) => w.rootPath === rootPath);
    if (ws) ws.dirtyCount = res.dirtyCount || 0;
    return res.items || [];
  }
  return [];
}

function renderTree() {
  const container = $('tree-container');
  const activeTab = getActiveTab();
  const activeKey = activeTab ? activeTab.key : '';
  const html = [];

  for (const ws of state.workspaces) {
    const expandedSet = state.expandedDirs.get(ws.rootPath) || new Set(['']);
    const rootExpanded = expandedSet.has('');
    const dirtyBadge = ws.dirtyCount > 0 ? `<span class="ws-dirty-pill">${ws.dirtyCount}</span>` : '';

    html.push(`<div class="ws-section" data-root="${escapeHtml(ws.rootPath)}">`);
    html.push(
      `<div class="ws-header" data-root="${escapeHtml(ws.rootPath)}" data-rel="" data-type="root">` +
        `<span class="ws-header-left">` +
        `<span class="tree-chevron ${rootExpanded ? 'expanded' : ''}">${ICONS.chevron}</span>` +
        `<span class="ws-name">${escapeHtml(ws.name)}</span>` +
        `</span>` +
        `${dirtyBadge}` +
        `</div>`
    );

    if (rootExpanded) {
      renderDirChildrenHtml(ws.rootPath, '', 1, expandedSet, activeKey, html);
    }
    html.push(`</div>`);
  }

  container.innerHTML = html.join('');
}

function renderDirChildrenHtml(rootPath, relDir, depth, expandedSet, activeKey, out) {
  const items = state.dirCache.get(`${rootPath}::${relDir}`) || [];
  for (const item of items) {
    const isDir = item.type === 'dir';
    const isExpanded = isDir && expandedSet.has(item.relPath);
    const key = `${rootPath}::${item.relPath}`;
    const isActive = !isDir && key === activeKey;
    const gitCls = item.gitStatus ? ` has-git-${item.gitStatus}` : '';
    const padLeft = 6 + depth * 12;

    out.push(
      `<div class="tree-row${isActive ? ' active' : ''}${gitCls}" ` +
        `style="padding-left:${padLeft}px" ` +
        `data-root="${escapeHtml(rootPath)}" data-rel="${escapeHtml(item.relPath)}" ` +
        `data-name="${escapeHtml(item.name)}" data-type="${item.type}">` +
        `<span class="tree-chevron ${isDir ? (isExpanded ? 'expanded' : '') : 'spacer'}">${ICONS.chevron}</span>` +
        `<span class="tree-ico ${isDir ? 'dir' : ''}">${getFileIconSvg(item.name, item.type, isExpanded)}</span>` +
        `<span class="tree-label">${escapeHtml(item.name)}</span>` +
        (item.gitStatus ? `<span class="tree-git-badge git-${item.gitStatus}">${item.gitStatus}</span>` : '') +
        `</div>`
    );

    if (isDir && isExpanded) {
      renderDirChildrenHtml(rootPath, item.relPath, depth + 1, expandedSet, activeKey, out);
    }
  }
}

async function toggleDirectory(rootPath, relDir) {
  let set = state.expandedDirs.get(rootPath);
  if (!set) {
    set = new Set(['']);
    state.expandedDirs.set(rootPath, set);
  }
  if (set.has(relDir)) {
    set.delete(relDir);
    renderTree();
  } else {
    set.add(relDir);
    await loadDirectory(rootPath, relDir, false);
    renderTree();
  }
}

// ---------------------------------------------------------------------------
// Dual-Mode Search
// ---------------------------------------------------------------------------
let searchDebounceTimer = null;

function scheduleSearch() {
  clearTimeout(searchDebounceTimer);
  const q = $('search-input').value;
  state.searchQuery = q;
  $('btn-search-clear').hidden = !q;

  if (!q.trim()) {
    $('search-results').hidden = true;
    $('tree-container').hidden = state.workspaces.length === 0;
    $('tree-empty').hidden = state.workspaces.length > 0;
    return;
  }

  searchDebounceTimer = setTimeout(() => {
    runSearch();
  }, 180);
}

function highlightIndices(text, indices = []) {
  if (!indices || indices.length === 0) return escapeHtml(text);
  const idxSet = new Set(indices);
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = escapeHtml(text[i]);
    out += idxSet.has(i) ? `<mark class="search-hl">${ch}</mark>` : ch;
  }
  return out;
}

function highlightRanges(text, submatches = []) {
  if (!submatches || submatches.length === 0) return escapeHtml(text);
  let out = '';
  let last = 0;
  for (const s of submatches) {
    if (s.start > last) out += escapeHtml(text.slice(last, s.start));
    out += `<mark class="search-hl">${escapeHtml(text.slice(s.start, s.end))}</mark>`;
    last = s.end;
  }
  if (last < text.length) out += escapeHtml(text.slice(last));
  return out;
}

async function runSearch() {
  const q = state.searchQuery.trim();
  if (!q) return;

  $('tree-container').hidden = true;
  $('tree-empty').hidden = true;
  const container = $('search-results');
  container.hidden = false;
  container.innerHTML = `<div class="search-summary">正在搜索...</div>`;

  const payload = {
    query: q,
    scopeRoot: state.searchScope?.rootPath || '',
    scopeRelDir: state.searchScope?.relDir || '',
    showHidden: state.showHidden,
    exact: state.exactMatch,
    caseSensitive: state.caseSensitive,
    regex: state.regex,
  };

  if (state.searchMode === 'files') {
    const res = await fetchApi('/api/search-files', payload);
    if (!res.ok) {
      container.innerHTML = `<div class="search-summary">搜索失败: ${escapeHtml(res.error)}</div>`;
      return;
    }
    const items = res.items || [];
    if (items.length === 0) {
      container.innerHTML = `<div class="search-summary">未找到匹配文件</div>`;
      return;
    }
    const rows = items
      .map(
        (it) => `
      <div class="search-file-item" data-root="${escapeHtml(it.rootPath)}" data-rel="${escapeHtml(it.relPath)}">
        <div class="search-file-main">
          <div class="search-file-name">${escapeHtml(it.name)}</div>
          <div class="search-file-path">${escapeHtml(it.rootName)}/${highlightIndices(it.relPath, it.matchIndices)}</div>
        </div>
      </div>`
      )
      .join('');
    container.innerHTML = `<div class="search-summary">找到 ${res.total} 个文件</div>${rows}`;
  } else {
    const res = await fetchApi('/api/search-content', payload);
    if (!res.ok) {
      container.innerHTML = `<div class="search-summary">搜索失败: ${escapeHtml(res.error)}</div>`;
      return;
    }
    const items = res.items || [];
    if (items.length === 0) {
      container.innerHTML = `<div class="search-summary">未找到匹配内容</div>`;
      return;
    }
    const groups = items
      .map((fileItem) => {
        const matchRows = fileItem.matches
          .map(
            (m) => `
          <div class="search-match-row" data-root="${escapeHtml(fileItem.rootPath)}" data-rel="${escapeHtml(fileItem.relPath)}" data-line="${m.line}">
            <span class="search-match-ln">:${m.line}</span>
            <span class="search-match-text">${highlightRanges(m.text, m.submatches)}</span>
          </div>`
          )
          .join('');
        return `
        <div class="search-content-group">
          <div class="search-content-header">
            <span>${escapeHtml(fileItem.relPath)}</span>
            <span class="badge badge-neutral">${fileItem.matches.length}</span>
          </div>
          ${matchRows}
        </div>`;
      })
      .join('');
    container.innerHTML = `<div class="search-summary">在 ${items.length} 个文件中命中 ${res.totalMatches} 处</div>${groups}`;
  }
}

// ---------------------------------------------------------------------------
// Multi-Tab & Preview / Lightweight Edit
// ---------------------------------------------------------------------------
function getActiveTab() {
  return state.tabs.find((t) => t.key === state.activeTabKey) || null;
}

function updateSplitClasses() {
  const split = $('split-workspace');
  const hasPreview = state.tabs.length > 0;
  if (!hasPreview && state.treeCollapsed) {
    state.treeCollapsed = false;
  }
  split.classList.toggle('has-preview', hasPreview);
  split.classList.toggle('tree-collapsed', state.treeCollapsed && hasPreview);
  $('split-resizer').hidden = !hasPreview || state.treeCollapsed;
  $('preview-pane').hidden = !hasPreview;
  const toggleBtn = $('btn-toggle-tree');
  if (toggleBtn) {
    const collapsed = state.treeCollapsed && hasPreview;
    toggleBtn.classList.toggle('active', collapsed);
    toggleBtn.classList.toggle('is-disabled', !hasPreview);
    toggleBtn.setAttribute('aria-disabled', String(!hasPreview));
    toggleBtn.dataset.tip = !hasPreview
      ? '打开文件后可折叠文件树 (Cmd+B)'
      : collapsed
        ? '展开文件树 (Cmd+B)'
        : '折叠文件树 (Cmd+B)';
  }
}

async function openFileTab(rootPath, relPath, options = {}) {
  const { jumpLine = null } = options;
  const key = `${rootPath}::${relPath}`;
  let tab = state.tabs.find((t) => t.key === key);

  if (!tab) {
    if (state.tabs.length >= MAX_TABS) {
      const victim = state.tabs.find((t) => !t.dirty && t.key !== state.activeTabKey);
      if (!victim) {
        showToast(`最多同时打开 ${MAX_TABS} 个未修改标签页，请先关闭部分标签`);
        return;
      }
      state.tabs = state.tabs.filter((t) => t.key !== victim.key);
    }
    const ws = state.workspaces.find((w) => w.rootPath === rootPath);
    tab = {
      key,
      rootPath,
      rootName: ws?.name || rootPath.split('/').pop(),
      relPath,
      name: relPath.split('/').pop(),
      file: null,
      loading: true,
      editing: false,
      draftContent: '',
      dirty: false,
      mdMode: 'rendered',
      showToc: false,
      wrap: false,
      scrollTop: 0,
      selStart: null,
      selEnd: null,
      jumpLine,
      findOpen: false,
      findQuery: '',
      findIdx: 0,
    };
    state.tabs.push(tab);
  } else if (jumpLine) {
    tab.jumpLine = jumpLine;
    tab.editing = false;
  }

  state.activeTabKey = key;
  updateSplitClasses();
  renderTabs();
  renderTree();

  if (!tab.file) {
    renderViewer();
    const res = await fetchApi('/api/read-file', { rootPath, relPath });
    if (!res.ok) {
      tab.loading = false;
      tab.error = res.error;
      renderViewer();
      return;
    }
    tab.loading = false;
    tab.file = res.file;
    tab.draftContent = res.file.content || '';
  } else {
    tab.loading = false;
  }

  if (state.activeTabKey === key) {
    renderViewer();
  }
}

function renderTabs() {
  const bar = $('tab-bar');
  const nameCounts = new Map();
  for (const t of state.tabs) {
    nameCounts.set(t.name, (nameCounts.get(t.name) || 0) + 1);
  }

  bar.innerHTML = state.tabs
    .map((t) => {
      const activeCls = t.key === state.activeTabKey ? ' active' : '';
      const parentName = t.relPath.includes('/') ? t.relPath.split('/').slice(-2, -1)[0] : '';
      const title = nameCounts.get(t.name) > 1 && parentName ? `${t.name} (${parentName})` : t.name;
      return `
      <div class="tab-item${activeCls}" data-key="${escapeHtml(t.key)}" title="${escapeHtml(t.rootName + '/' + t.relPath)}">
        <span class="tree-ico">${getFileIconSvg(t.name, 'file')}</span>
        <span class="tab-title">${escapeHtml(title)}</span>
        ${t.dirty ? '<span class="tab-dirty-dot" title="未保存修改"></span>' : ''}
        <button class="tab-close" data-close-key="${escapeHtml(t.key)}" title="关闭">${ICONS.close}</button>
      </div>`;
    })
    .join('');
}

async function closeTab(key, force = false) {
  const tab = state.tabs.find((t) => t.key === key);
  if (!tab) return;
  if (tab.dirty && !force) {
    const ok = await showConfirmModal({
      title: '关闭未保存文件',
      body: `<div>文件 <code>${escapeHtml(tab.name)}</code> 有未保存修改，确定放弃修改并关闭标签页吗？</div>`,
      confirmText: '放弃并关闭',
      danger: true,
    });
    if (!ok) return;
  }

  const idx = state.tabs.findIndex((t) => t.key === key);
  state.tabs.splice(idx, 1);
  if (state.activeTabKey === key) {
    const next = state.tabs[idx] || state.tabs[idx - 1] || null;
    state.activeTabKey = next ? next.key : null;
  }
  updateSplitClasses();
  renderTabs();
  renderTree();
  renderViewer();
}

function renderViewer() {
  const tab = getActiveTab();
  if (!tab) {
    $('viewer-body').innerHTML = '';
    return;
  }

  $('viewer-breadcrumb').textContent = `${tab.rootName}/${tab.relPath}`;
  const file = tab.file;
  const isMd = file?.kind === 'markdown';
  const isText = file?.kind === 'text' || isMd;
  const canEdit = Boolean(file?.editable);

  $('btn-md-mode').hidden = !isMd || tab.editing;
  $('btn-md-mode').textContent = tab.mdMode === 'rendered' ? '源码' : '渲染';
  $('btn-md-toc').hidden = !isMd || tab.editing || tab.mdMode !== 'rendered';
  $('btn-md-toc').classList.toggle('active', tab.showToc);
  $('btn-edit-toggle').hidden = !canEdit;
  $('btn-edit-toggle').textContent = tab.editing ? '退出编辑' : '编辑';
  $('btn-edit-toggle').classList.toggle('active', tab.editing);
  $('btn-save-file').hidden = !(tab.editing || tab.dirty);
  $('btn-wrap-toggle').hidden = !isText || tab.editing || (isMd && tab.mdMode === 'rendered');
  $('btn-wrap-toggle').classList.toggle('active', tab.wrap);
  $('btn-find-in-file').hidden = !isText || tab.editing || (isMd && tab.mdMode === 'rendered');

  $('inpage-find-bar').hidden = !tab.findOpen || $('btn-find-in-file').hidden;
  updateLineSelectionBar(tab);

  const body = $('viewer-body');
  if (tab.loading) {
    body.innerHTML = `<div class="empty-state"><div class="empty-desc">正在读取文件...</div></div>`;
    return;
  }
  if (tab.error) {
    body.innerHTML = `<div class="empty-state"><div class="empty-title">读取失败</div><div class="empty-desc">${escapeHtml(tab.error)}</div></div>`;
    return;
  }
  if (!file) return;

  if (file.kind === 'image') {
    body.innerHTML = `
      <div class="image-preview-wrap">
        <img src="${file.dataUrl}" alt="${escapeHtml(tab.name)}" />
        <div class="image-meta">${escapeHtml(file.mimeType)} · ${formatBytes(file.size)}</div>
      </div>`;
    return;
  }

  if (file.kind === 'binary') {
    body.innerHTML = `
      <div class="empty-state">
        <div class="empty-title">${escapeHtml(tab.name)}</div>
        <div class="empty-desc">${escapeHtml(file.reason || '二进制文件')} (${formatBytes(file.size)})</div>
        <button id="btn-bin-open-ext" class="btn btn-primary btn-sm" style="margin-top:10px;">在外部应用中打开</button>
      </div>`;
    $('btn-bin-open-ext')?.addEventListener('click', () => openTabExternal(tab));
    return;
  }

  // Lightweight Edit Mode
  if (tab.editing) {
    body.innerHTML = `<div class="editor-wrap"><textarea id="editor-textarea" class="editor-textarea" spellcheck="false"></textarea></div>`;
    const ta = $('editor-textarea');
    ta.value = tab.draftContent;
    ta.addEventListener('input', () => {
      tab.draftContent = ta.value;
      const nowDirty = tab.draftContent !== (tab.file.content || '');
      if (nowDirty !== tab.dirty) {
        tab.dirty = nowDirty;
        renderTabs();
      }
    });
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        const start = ta.selectionStart;
        const end = ta.selectionEnd;
        ta.value = ta.value.slice(0, start) + '  ' + ta.value.slice(end);
        ta.selectionStart = ta.selectionEnd = start + 2;
        tab.draftContent = ta.value;
        tab.dirty = tab.draftContent !== (tab.file.content || '');
        renderTabs();
      }
    });
    ta.focus();
    return;
  }

  const truncHtml = file.truncated
    ? `<div class="truncated-banner">文件较大 (${formatBytes(file.size)})，已安全截断显示前段内容（只读预览）</div>`
    : '';

  if (isMd && tab.mdMode === 'rendered') {
    const html = file.renderedHtml || `<pre class="md-pre">${escapeHtml(file.content || '')}</pre>`;
    const toc = Array.isArray(file.toc) ? file.toc : [];
    const tocHtml =
      tab.showToc && toc.length > 0
        ? `<div class="md-toc-panel"><div class="md-toc-title">文档大纲</div>` +
          toc
            .map(
              (h) =>
                `<a class="md-toc-item" data-toc-id="${escapeHtml(h.id)}" style="padding-left:${(h.level - 1) * 10}px">${escapeHtml(h.text)}</a>`
            )
            .join('') +
          `</div>`
        : '';

    body.innerHTML = `${truncHtml}<div class="md-layout">${tocHtml}<div class="md-body">${html}</div></div>`;
    hydrateMarkdownLocalImages(tab, body);
    body.scrollTop = tab.scrollTop || 0;
    return;
  }

  // Code / Raw Text Viewer with Line Gutter + Highlight + Find Hits
  const linesHtml = Array.isArray(file.highlightedLines)
    ? file.highlightedLines
    : String(file.content || '')
        .split('\n')
        .map((line) => escapeHtml(line));
  const findQ = tab.findOpen && tab.findQuery ? tab.findQuery : '';
  const selMin = tab.selStart ? Math.min(tab.selStart, tab.selEnd || tab.selStart) : null;
  const selMax = tab.selStart ? Math.max(tab.selStart, tab.selEnd || tab.selStart) : null;

  const renderedLines = linesHtml
    .map((lineInner, idx) => {
      const ln = idx + 1;
      const isSel = selMin !== null && ln >= selMin && ln <= selMax;
      const isJump = tab.jumpLine === ln;
      const cls = `code-line${isSel ? ' selected-line' : ''}${isJump ? ' jump-flash' : ''}`;
      return `<div class="${cls}" data-line="${ln}"><span class="line-num" data-ln="${ln}">${ln}</span><span class="line-code">${lineInner || ' '}</span></div>`;
    })
    .join('');

  body.innerHTML = `${truncHtml}<div class="code-view${tab.wrap ? ' wrap' : ''}">${renderedLines}</div>`;

  if (findQ) {
    applyInPageFindHighlights(tab, body);
  }

  if (tab.jumpLine) {
    const targetEl = body.querySelector(`.code-line[data-line="${tab.jumpLine}"]`);
    if (targetEl) {
      targetEl.scrollIntoView({ block: 'center' });
    }
    tab.jumpLine = null;
  } else {
    body.scrollTop = tab.scrollTop || 0;
  }
}

async function hydrateMarkdownLocalImages(tab, container) {
  const imgs = Array.from(container.querySelectorAll('img.md-local-img[data-local-path]'));
  for (const img of imgs) {
    const localRel = img.getAttribute('data-local-path');
    if (!localRel) continue;
    try {
      const res = await fetchApi('/api/raw-image', {
        rootPath: tab.rootPath,
        relPath: localRel,
      });
      if (res.ok && res.dataUrl) {
        img.src = res.dataUrl;
      }
    } catch {}
  }
}

function applyInPageFindHighlights(tab, body) {
  const q = tab.findQuery;
  if (!q) {
    $('inpage-find-count').textContent = '0/0';
    return;
  }
  const qLower = q.toLowerCase();
  const codeEls = body.querySelectorAll('.line-code');
  const hits = [];

  for (const el of codeEls) {
    const raw = el.textContent || '';
    const lower = raw.toLowerCase();
    if (!lower.includes(qLower)) continue;
    // Highlight plain text occurrences safely on matched lines
    let out = '';
    let last = 0;
    let idx = lower.indexOf(qLower, last);
    while (idx !== -1) {
      out += escapeHtml(raw.slice(last, idx));
      out += `<mark class="find-hit">${escapeHtml(raw.slice(idx, idx + q.length))}</mark>`;
      last = idx + q.length;
      idx = lower.indexOf(qLower, last);
    }
    out += escapeHtml(raw.slice(last));
    el.innerHTML = out;
    el.querySelectorAll('mark.find-hit').forEach((m) => hits.push(m));
  }

  if (hits.length === 0) {
    $('inpage-find-count').textContent = '0/0';
    return;
  }
  if (tab.findIdx >= hits.length) tab.findIdx = 0;
  if (tab.findIdx < 0) tab.findIdx = hits.length - 1;
  const activeHit = hits[tab.findIdx];
  activeHit.classList.add('current');
  activeHit.scrollIntoView({ block: 'center' });
  $('inpage-find-count').textContent = `${tab.findIdx + 1}/${hits.length}`;
}

function updateLineSelectionBar(tab) {
  const bar = $('line-selection-bar');
  if (!tab || !tab.selStart || tab.editing) {
    bar.hidden = true;
    return;
  }
  const a = Math.min(tab.selStart, tab.selEnd || tab.selStart);
  const b = Math.max(tab.selStart, tab.selEnd || tab.selStart);
  $('line-selection-label').textContent = a === b ? `已选行 L${a}` : `已选范围 L${a}-L${b}`;
  bar.hidden = false;
}

async function saveActiveTab(force = false) {
  const tab = getActiveTab();
  if (!tab || !tab.editing) return;
  const res = await fetchApi('/api/write-file', {
    rootPath: tab.rootPath,
    relPath: tab.relPath,
    content: tab.draftContent,
    expectedMtimeMs: tab.file?.mtimeMs ?? null,
    force,
  });

  if (!res.ok && res.conflict) {
    const overwrite = await showConfirmModal({
      title: '外部修改冲突',
      body: `<div>文件 <code>${escapeHtml(tab.name)}</code> 在编辑器外部已被修改，是否强制覆盖保存？</div>`,
      confirmText: '强制覆盖',
      danger: true,
    });
    if (overwrite) {
      await saveActiveTab(true);
    }
    return;
  }

  if (!res.ok) {
    showToast(`保存失败: ${res.error}`);
    return;
  }

  tab.file.content = tab.draftContent;
  tab.file.mtimeMs = res.mtimeMs;
  tab.file.size = res.size;
  if (Array.isArray(res.highlightedLines)) tab.file.highlightedLines = res.highlightedLines;
  if (res.renderedHtml !== undefined) tab.file.renderedHtml = res.renderedHtml;
  if (res.toc !== undefined) tab.file.toc = res.toc;
  tab.dirty = false;
  renderTabs();
  showToast(`已保存 ${tab.name}`);
  // Refresh parent directory git badge
  const parentRel = tab.relPath.includes('/') ? tab.relPath.slice(0, tab.relPath.lastIndexOf('/')) : '';
  await loadDirectory(tab.rootPath, parentRel, true);
  renderTree();
}

// ---------------------------------------------------------------------------
// Ask Agent & External Open
// ---------------------------------------------------------------------------
function sendToAgent(prompt) {
  const s = getSidecar();
  if (s?.agent?.sendMessage) {
    s.agent.sendMessage(prompt);
    showToast('已发送上下文给当前 Agent');
  } else {
    fetchApi('/api/copy', { text: prompt });
    showToast('已复制到剪贴板');
  }
}

function askAgentForTab(tab) {
  if (!tab) return;
  const fullPath = `${tab.rootPath}/${tab.relPath}`;
  if (tab.selStart && tab.file?.content) {
    const a = Math.min(tab.selStart, tab.selEnd || tab.selStart);
    const b = Math.max(tab.selStart, tab.selEnd || tab.selStart);
    const lines = tab.file.content.split(/\r?\n/).slice(a - 1, b).join('\n');
    const lang = tab.file.language || '';
    sendToAgent(`请查看 \`${tab.relPath}#L${a}-L${b}\`（完整路径：\`${fullPath}\`）：\n\`\`\`${lang}\n${lines}\n\`\`\``);
    return;
  }
  sendToAgent(`请查看文件 \`${tab.relPath}\`（完整路径：\`${fullPath}\`）。`);
}

async function openTabExternal(tab) {
  if (!tab) return;
  const res = await fetchApi('/api/open-external', {
    rootPath: tab.rootPath,
    relPath: tab.relPath,
  });
  if (res.ok) showToast(`已在 ${res.app} 中打开`);
  else showToast(`打开失败: ${res.error}`);
}

// ---------------------------------------------------------------------------
// Context Menu & Safe File Modals
// ---------------------------------------------------------------------------
function hideContextMenu() {
  $('context-menu').hidden = true;
  document.querySelectorAll('.tree-row.context-target').forEach((el) => el.classList.remove('context-target'));
}

function showContextMenu(x, y, items) {
  const menu = $('context-menu');
  menu.innerHTML = items
    .map((it) => {
      if (it.sep) return `<div class="ctx-sep"></div>`;
      return `<button class="ctx-item${it.danger ? ' danger' : ''}" data-ctx-id="${it.id}">${escapeHtml(it.label)}</button>`;
    })
    .join('');

  menu.hidden = false;
  const rect = menu.getBoundingClientRect();
  const left = Math.min(x, window.innerWidth - rect.width - 8);
  const top = Math.min(y, window.innerHeight - rect.height - 8);
  menu.style.left = `${Math.max(4, left)}px`;
  menu.style.top = `${Math.max(4, top)}px`;

  menu.onclick = (e) => {
    const btn = e.target.closest('[data-ctx-id]');
    if (!btn) return;
    const item = items.find((i) => i.id === btn.dataset.ctxId);
    hideContextMenu();
    item?.action?.();
  };
}

function showEntryModal({ title, hint = '', defaultValue = '' }) {
  return new Promise((resolve) => {
    $('entry-modal-title').textContent = title;
    $('entry-modal-hint').textContent = hint;
    $('entry-modal-hint').hidden = !hint;
    const input = $('entry-modal-input');
    input.value = defaultValue;
    $('entry-modal').hidden = false;
    input.focus();
    input.select();

    const finish = (val) => {
      $('entry-modal').hidden = true;
      $('btn-entry-ok').onclick = null;
      $('btn-entry-cancel').onclick = null;
      input.onkeydown = null;
      resolve(val);
    };

    $('btn-entry-ok').onclick = () => finish(input.value.trim());
    $('btn-entry-cancel').onclick = () => finish(null);
    input.onkeydown = (e) => {
      if (e.key === 'Enter') finish(input.value.trim());
      if (e.key === 'Escape') finish(null);
    };
  });
}

function showConfirmModal({ title, body, confirmText = '确认', danger = false }) {
  return new Promise((resolve) => {
    $('confirm-title').textContent = title;
    $('confirm-body').innerHTML = body;
    const okBtn = $('btn-confirm-ok');
    okBtn.textContent = confirmText;
    okBtn.className = `btn btn-sm ${danger ? 'btn-danger-outline' : 'btn-primary'}`;
    $('confirm-modal').hidden = false;

    const finish = (val) => {
      $('confirm-modal').hidden = true;
      okBtn.onclick = null;
      $('btn-confirm-cancel').onclick = null;
      resolve(val);
    };

    okBtn.onclick = () => finish(true);
    $('btn-confirm-cancel').onclick = () => finish(false);
  });
}

async function handleCreateEntry(rootPath, parentRelDir, type) {
  const ws = state.workspaces.find((w) => w.rootPath === rootPath) || state.workspaces[0];
  if (!ws) return showToast('请先打开或挂载一个工作区目录');

  const name = await showEntryModal({
    title: type === 'dir' ? '新建文件夹' : '新建文件',
    hint: `位置: ${ws.name}/${parentRelDir || ''}`,
    defaultValue: '',
  });
  if (!name) return;

  const res = await fetchApi('/api/create', {
    rootPath: ws.rootPath,
    parentRelDir: parentRelDir || '',
    name,
    type,
  });
  if (!res.ok) return showToast(`创建失败: ${res.error}`);

  let set = state.expandedDirs.get(ws.rootPath);
  if (!set) {
    set = new Set(['']);
    state.expandedDirs.set(ws.rootPath, set);
  }
  if (parentRelDir) set.add(parentRelDir);
  await loadDirectory(ws.rootPath, parentRelDir || '', true);
  renderTree();
  if (type === 'file') {
    await openFileTab(ws.rootPath, res.relPath);
  }
}

async function handleRenameEntry(rootPath, relPath, oldName) {
  const newName = await showEntryModal({
    title: '重命名',
    hint: `原名称: ${oldName}`,
    defaultValue: oldName,
  });
  if (!newName || newName === oldName) return;

  const res = await fetchApi('/api/rename', { rootPath, relPath, newName });
  if (!res.ok) return showToast(`重命名失败: ${res.error}`);

  const oldKey = `${rootPath}::${relPath}`;
  const tab = state.tabs.find((t) => t.key === oldKey);
  if (tab) {
    tab.relPath = res.newRelPath;
    tab.name = res.name;
    tab.key = `${rootPath}::${res.newRelPath}`;
    if (state.activeTabKey === oldKey) state.activeTabKey = tab.key;
    renderTabs();
  }

  const parentRel = relPath.includes('/') ? relPath.slice(0, relPath.lastIndexOf('/')) : '';
  await loadDirectory(rootPath, parentRel, true);
  renderTree();
  renderViewer();
}

async function handleTrashEntry(rootPath, relPath, name) {
  const ok = await showConfirmModal({
    title: '移入废纸篓',
    body: `<div>确定将 <code>${escapeHtml(name)}</code> 安全移入系统废纸篓吗？</div>`,
    confirmText: '移入废纸篓',
    danger: true,
  });
  if (!ok) return;

  const res = await fetchApi('/api/trash', { rootPath, relPath });
  if (!res.ok) return showToast(`删除失败: ${res.error}`);

  const prefix = `${rootPath}::${relPath}`;
  state.tabs = state.tabs.filter((t) => t.key !== prefix && !t.key.startsWith(prefix + '/'));
  if (state.activeTabKey && !state.tabs.some((t) => t.key === state.activeTabKey)) {
    state.activeTabKey = state.tabs[0]?.key || null;
  }

  const parentRel = relPath.includes('/') ? relPath.slice(0, relPath.lastIndexOf('/')) : '';
  await loadDirectory(rootPath, parentRel, true);
  updateSplitClasses();
  renderTabs();
  renderTree();
  renderViewer();
  showToast(`已移入废纸篓: ${name}`);
}

// ---------------------------------------------------------------------------
// Layout & Resizer
// ---------------------------------------------------------------------------
function applyEffectiveLayout() {
  const split = $('split-workspace');
  let next = state.layoutPref;
  if (next === 'auto') {
    next = window.innerWidth >= 600 ? 'horizontal' : 'vertical';
  }
  state.effectiveLayout = next;
  split.classList.toggle('layout-horizontal', next === 'horizontal');
  split.classList.toggle('layout-vertical', next === 'vertical');
}

function setupResizer() {
  const resizer = $('split-resizer');
  const split = $('split-workspace');
  let dragging = false;

  resizer.addEventListener('mousedown', (e) => {
    e.preventDefault();
    dragging = true;
    resizer.classList.add('dragging');
  });

  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const rect = split.getBoundingClientRect();
    if (state.effectiveLayout === 'horizontal') {
      const w = Math.max(150, Math.min(rect.width - 180, e.clientX - rect.left));
      split.style.setProperty('--tree-width', `${w}px`);
      try { localStorage.setItem(SPLIT_SIZE_KEY + ':h', String(w)); } catch {}
    } else {
      const h = Math.max(100, Math.min(rect.height - 140, e.clientY - rect.top));
      split.style.setProperty('--tree-height', `${h}px`);
      try { localStorage.setItem(SPLIT_SIZE_KEY + ':v', String(h)); } catch {}
    }
  });

  window.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    resizer.classList.remove('dragging');
  });
}

// ---------------------------------------------------------------------------
// Event Wiring & Init
// ---------------------------------------------------------------------------
function setupEvents() {
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#context-menu')) hideContextMenu();
  });

  // Header buttons
  $('btn-new-file').addEventListener('click', () => {
    const tab = getActiveTab();
    const rootPath = tab?.rootPath || state.workspaces[0]?.rootPath;
    const parentRel = tab?.relPath?.includes('/') ? tab.relPath.slice(0, tab.relPath.lastIndexOf('/')) : '';
    handleCreateEntry(rootPath, parentRel, 'file');
  });
  $('btn-new-dir').addEventListener('click', () => {
    const tab = getActiveTab();
    const rootPath = tab?.rootPath || state.workspaces[0]?.rootPath;
    const parentRel = tab?.relPath?.includes('/') ? tab.relPath.slice(0, tab.relPath.lastIndexOf('/')) : '';
    handleCreateEntry(rootPath, parentRel, 'dir');
  });

  $('btn-git-only').addEventListener('click', () =>
    withActionGuard('git-only', $('btn-git-only'), async () => {
      state.gitOnly = !state.gitOnly;
      $('btn-git-only').classList.toggle('active', state.gitOnly);
      await syncWorkspaces(true);
    })
  );

  $('btn-toggle-hidden').addEventListener('click', () =>
    withActionGuard('hidden', $('btn-toggle-hidden'), async () => {
      state.showHidden = !state.showHidden;
      $('btn-toggle-hidden').classList.toggle('active', state.showHidden);
      await syncWorkspaces(true);
    })
  );

  $('btn-collapse-all').addEventListener('click', () => {
    let hasExpandedSubdir = false;
    for (const ws of state.workspaces) {
      const set = state.expandedDirs.get(ws.rootPath);
      if (!set) continue;
      for (const rel of set) {
        if (rel !== '') {
          hasExpandedSubdir = true;
          break;
        }
      }
      if (hasExpandedSubdir) break;
    }

    if (hasExpandedSubdir) {
      // Stage 1: collapse all subdirectories, keeping already-open roots open (never opening collapsed roots)
      for (const ws of state.workspaces) {
        const set = state.expandedDirs.get(ws.rootPath);
        const rootWasOpen = set ? set.has('') : false;
        state.expandedDirs.set(ws.rootPath, rootWasOpen ? new Set(['']) : new Set());
      }
    } else {
      // Stage 2: no subdirectories are open -> collapse all workspace roots too
      for (const ws of state.workspaces) {
        state.expandedDirs.set(ws.rootPath, new Set());
      }
    }
    renderTree();
  });

  $('btn-toggle-layout').addEventListener('click', () => {
    state.layoutPref = state.effectiveLayout === 'horizontal' ? 'vertical' : 'horizontal';
    try { localStorage.setItem(LAYOUT_PREF_KEY, state.layoutPref); } catch {}
    applyEffectiveLayout();
  });

  $('btn-toggle-tree').addEventListener('click', () => {
    if (state.tabs.length === 0) {
      state.treeCollapsed = false;
      updateSplitClasses();
      showToast('打开文件后可折叠文件树');
      return;
    }
    state.treeCollapsed = !state.treeCollapsed;
    updateSplitClasses();
  });

  const openPathBar = () => {
    $('path-input-bar').hidden = false;
    $('manual-path-input').focus();
  };
  $('btn-add-folder').addEventListener('click', openPathBar);
  $('btn-empty-add').addEventListener('click', openPathBar);
  $('btn-cancel-path').addEventListener('click', () => {
    $('path-input-bar').hidden = true;
  });
  $('btn-apply-path').addEventListener('click', () =>
    withActionGuard('add-root', $('btn-apply-path'), async () => {
      const val = $('manual-path-input').value.trim();
      if (!val) return;
      const list = loadExtraRoots();
      if (!list.includes(val)) list.push(val);
      saveExtraRoots(list);
      $('manual-path-input').value = '';
      $('path-input-bar').hidden = true;
      await syncWorkspaces(true);
    })
  );

  $('btn-refresh').addEventListener('click', () =>
    withActionGuard('refresh', $('btn-refresh'), () => syncWorkspaces(true))
  );

  // Search controls
  const updateSearchUiState = () => {
    const isText = state.searchMode === 'text';
    $('mode-files').classList.toggle('active', !isText);
    $('mode-text').classList.toggle('active', isText);
    $('btn-regex').hidden = !isText;
    $('btn-exact-match').dataset.tip = isText
      ? '整词精确匹配 (Whole Word)'
      : '精确匹配（关闭模糊搜索）';
    if (isText) {
      $('search-input').placeholder = state.exactMatch
        ? '精确搜索整词内容...'
        : '全文搜索代码 / 文本内容...';
    } else {
      $('search-input').placeholder = state.exactMatch
        ? '精确搜索文件名（连续子串）...'
        : '搜索文件名 (支持模糊匹配，如 ordsvc)...';
    }
  };

  $('mode-files').addEventListener('click', () => {
    state.searchMode = 'files';
    updateSearchUiState();
    if (state.searchQuery.trim()) runSearch();
  });
  $('mode-text').addEventListener('click', () => {
    state.searchMode = 'text';
    updateSearchUiState();
    if (state.searchQuery.trim()) runSearch();
  });
  $('search-input').addEventListener('input', scheduleSearch);
  $('btn-search-clear').addEventListener('click', () => {
    $('search-input').value = '';
    scheduleSearch();
  });
  $('btn-exact-match').addEventListener('click', () => {
    state.exactMatch = !state.exactMatch;
    $('btn-exact-match').classList.toggle('active', state.exactMatch);
    updateSearchUiState();
    if (state.searchQuery.trim()) runSearch();
  });
  $('btn-case-sensitive').addEventListener('click', () => {
    state.caseSensitive = !state.caseSensitive;
    $('btn-case-sensitive').classList.toggle('active', state.caseSensitive);
    if (state.searchQuery.trim()) runSearch();
  });
  $('btn-regex').addEventListener('click', () => {
    state.regex = !state.regex;
    $('btn-regex').classList.toggle('active', state.regex);
    if (state.searchQuery.trim()) runSearch();
  });
  $('btn-clear-scope').addEventListener('click', () => {
    state.searchScope = null;
    $('search-scope-bar').hidden = true;
    if (state.searchQuery.trim()) runSearch();
  });

  // Tree click & context menu
  $('tree-container').addEventListener('click', (e) => {
    const hdr = e.target.closest('.ws-header');
    if (hdr) {
      toggleDirectory(hdr.dataset.root, '');
      return;
    }
    const row = e.target.closest('.tree-row');
    if (!row) return;
    if (row.dataset.type === 'dir') {
      toggleDirectory(row.dataset.root, row.dataset.rel);
    } else {
      openFileTab(row.dataset.root, row.dataset.rel);
    }
  });

  $('tree-container').addEventListener('contextmenu', (e) => {
    const hdr = e.target.closest('.ws-header');
    const row = e.target.closest('.tree-row');
    if (!hdr && !row) return;
    e.preventDefault();

    const rootPath = (row || hdr).dataset.root;
    const relPath = (row || hdr).dataset.rel || '';
    const name = (row || hdr).dataset.name || '';
    const type = hdr ? 'root' : row.dataset.type;
    if (row) row.classList.add('context-target');

    const fullPath = relPath ? `${rootPath}/${relPath}` : rootPath;
    const items = [];

    if (type === 'file') {
      items.push(
        { id: 'open', label: '在标签页中打开', action: () => openFileTab(rootPath, relPath) },
        { id: 'ext', label: '在 IDEA / 外部应用中打开', action: () => fetchApi('/api/open-external', { rootPath, relPath }) },
        { id: 'ask', label: '发送路径给 Agent', action: () => sendToAgent(`请查看文件 \`${relPath}\`（\`${fullPath}\`）。`) },
        { sep: true },
        { id: 'copy-rel', label: '复制相对路径', action: () => fetchApi('/api/copy', { text: relPath }).then(() => showToast('已复制相对路径')) },
        { id: 'copy-abs', label: '复制绝对路径', action: () => fetchApi('/api/copy', { text: fullPath }).then(() => showToast('已复制绝对路径')) },
        { id: 'finder', label: '在 Finder 中显示', action: () => fetchApi('/api/reveal', { rootPath, relPath }) },
        { sep: true },
        { id: 'rename', label: '重命名', action: () => handleRenameEntry(rootPath, relPath, name) },
        { id: 'trash', label: '移入废纸篓', danger: true, action: () => handleTrashEntry(rootPath, relPath, name) }
      );
    } else {
      const ws = state.workspaces.find((w) => w.rootPath === rootPath);
      items.push(
        { id: 'new-file', label: '新建文件', action: () => handleCreateEntry(rootPath, relPath, 'file') },
        { id: 'new-dir', label: '新建文件夹', action: () => handleCreateEntry(rootPath, relPath, 'dir') },
        {
          id: 'search-here',
          label: '在此目录内搜索',
          action: () => {
            state.searchScope = { rootPath, rootName: ws?.name || '', relDir: relPath };
            $('search-scope-label').textContent = `限定目录: ${ws?.name || ''}/${relPath || '(根)'}`;
            $('search-scope-bar').hidden = false;
            $('search-input').focus();
          },
        },
        { sep: true },
        { id: 'copy-abs', label: '复制绝对路径', action: () => fetchApi('/api/copy', { text: fullPath }).then(() => showToast('已复制路径')) },
        { id: 'finder', label: '在 Finder 中显示', action: () => fetchApi('/api/reveal', { rootPath, relPath }) }
      );
      if (type === 'dir') {
        items.push(
          { sep: true },
          { id: 'rename', label: '重命名', action: () => handleRenameEntry(rootPath, relPath, name) },
          { id: 'trash', label: '移入废纸篓', danger: true, action: () => handleTrashEntry(rootPath, relPath, name) }
        );
      } else if (ws?.isExtra) {
        items.push(
          { sep: true },
          {
            id: 'unmount',
            label: '从侧栏移除挂载目录',
            danger: true,
            action: () => {
              const list = loadExtraRoots().filter((r) => r !== rootPath);
              saveExtraRoots(list);
              syncWorkspaces(true);
            },
          }
        );
      }
    }
    showContextMenu(e.clientX, e.clientY, items);
  });

  // Search results click
  $('search-results').addEventListener('click', (e) => {
    const fileItem = e.target.closest('.search-file-item');
    if (fileItem) {
      openFileTab(fileItem.dataset.root, fileItem.dataset.rel);
      return;
    }
    const matchRow = e.target.closest('.search-match-row');
    if (matchRow) {
      openFileTab(matchRow.dataset.root, matchRow.dataset.rel, {
        jumpLine: Number(matchRow.dataset.line),
      });
    }
  });

  // Tab bar click / middle click / context menu
  $('tab-bar').addEventListener('click', (e) => {
    const closeBtn = e.target.closest('[data-close-key]');
    if (closeBtn) {
      e.stopPropagation();
      closeTab(closeBtn.dataset.closeKey);
      return;
    }
    const tabEl = e.target.closest('.tab-item');
    if (tabEl) {
      const prev = getActiveTab();
      if (prev) prev.scrollTop = $('viewer-body').scrollTop;
      state.activeTabKey = tabEl.dataset.key;
      renderTabs();
      renderTree();
      renderViewer();
    }
  });
  $('tab-bar').addEventListener('auxclick', (e) => {
    if (e.button !== 1) return;
    const tabEl = e.target.closest('.tab-item');
    if (tabEl) closeTab(tabEl.dataset.key);
  });
  $('tab-bar').addEventListener('contextmenu', (e) => {
    const tabEl = e.target.closest('.tab-item');
    if (!tabEl) return;
    e.preventDefault();
    const key = tabEl.dataset.key;
    const idx = state.tabs.findIndex((t) => t.key === key);
    showContextMenu(e.clientX, e.clientY, [
      { id: 'c-cur', label: '关闭标签页', action: () => closeTab(key) },
      {
        id: 'c-oth',
        label: '关闭其他标签页',
        action: async () => {
          const targets = state.tabs.filter((t) => t.key !== key).map((t) => t.key);
          for (const k of targets) await closeTab(k);
        },
      },
      {
        id: 'c-right',
        label: '关闭右侧标签页',
        action: async () => {
          const targets = state.tabs.slice(idx + 1).map((t) => t.key);
          for (const k of targets) await closeTab(k);
        },
      },
      {
        id: 'c-all',
        label: '关闭全部标签页',
        danger: true,
        action: async () => {
          const targets = state.tabs.map((t) => t.key);
          for (const k of targets) await closeTab(k);
        },
      },
    ]);
  });

  // Viewer Header Actions
  $('btn-md-mode').addEventListener('click', () => {
    const tab = getActiveTab();
    if (!tab) return;
    tab.mdMode = tab.mdMode === 'rendered' ? 'raw' : 'rendered';
    renderViewer();
  });
  $('btn-md-toc').addEventListener('click', () => {
    const tab = getActiveTab();
    if (!tab) return;
    tab.showToc = !tab.showToc;
    renderViewer();
  });
  $('btn-edit-toggle').addEventListener('click', () => {
    const tab = getActiveTab();
    if (!tab || !tab.file?.editable) return;
    tab.editing = !tab.editing;
    renderViewer();
  });
  $('btn-save-file').addEventListener('click', () =>
    withActionGuard('save', $('btn-save-file'), () => saveActiveTab(false))
  );
  $('btn-wrap-toggle').addEventListener('click', () => {
    const tab = getActiveTab();
    if (!tab) return;
    tab.wrap = !tab.wrap;
    renderViewer();
  });
  $('btn-find-in-file').addEventListener('click', () => {
    const tab = getActiveTab();
    if (!tab) return;
    tab.findOpen = !tab.findOpen;
    renderViewer();
    if (tab.findOpen) $('inpage-find-input').focus();
  });
  $('btn-locate-in-tree').addEventListener('click', async () => {
    const tab = getActiveTab();
    if (!tab) return;
    if (state.treeCollapsed) {
      state.treeCollapsed = false;
      $('btn-toggle-tree').classList.remove('active');
      updateSplitClasses();
    }
    if (!$('search-results').hidden) {
      $('search-input').value = '';
      state.searchQuery = '';
      $('btn-search-clear').hidden = true;
      $('search-results').hidden = true;
      $('tree-container').hidden = state.workspaces.length === 0;
      $('tree-empty').hidden = state.workspaces.length > 0;
    }
    let set = state.expandedDirs.get(tab.rootPath);
    if (!set) {
      set = new Set(['']);
      state.expandedDirs.set(tab.rootPath, set);
    }
    set.add('');
    await loadDirectory(tab.rootPath, '', false);
    const parts = tab.relPath.split('/');
    for (let i = 1; i < parts.length; i++) {
      const dir = parts.slice(0, i).join('/');
      set.add(dir);
      await loadDirectory(tab.rootPath, dir, false);
    }
    renderTree();
    const rows = $('tree-container').querySelectorAll('.tree-row');
    let row = null;
    for (const r of rows) {
      if (r.dataset.root === tab.rootPath && r.dataset.rel === tab.relPath) {
        row = r;
        break;
      }
    }
    if (row) {
      row.scrollIntoView({ block: 'center' });
      row.classList.add('locate-flash');
      setTimeout(() => row.classList.remove('locate-flash'), 900);
    } else {
      showToast('当前文件被筛选条件隐藏，请关闭仅看变更或显示忽略目录后重试');
    }
  });
  $('btn-open-external').addEventListener('click', () => openTabExternal(getActiveTab()));
  $('btn-ask-agent').addEventListener('click', () => askAgentForTab(getActiveTab()));

  // In-page find controls
  $('inpage-find-input').addEventListener('input', () => {
    const tab = getActiveTab();
    if (!tab) return;
    tab.findQuery = $('inpage-find-input').value;
    tab.findIdx = 0;
    renderViewer();
  });
  $('inpage-find-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const tab = getActiveTab();
      if (!tab) return;
      tab.findIdx += e.shiftKey ? -1 : 1;
      renderViewer();
    } else if (e.key === 'Escape') {
      const tab = getActiveTab();
      if (!tab) return;
      tab.findOpen = false;
      renderViewer();
    }
  });
  $('btn-find-prev').addEventListener('click', () => {
    const tab = getActiveTab();
    if (!tab) return;
    tab.findIdx -= 1;
    renderViewer();
  });
  $('btn-find-next').addEventListener('click', () => {
    const tab = getActiveTab();
    if (!tab) return;
    tab.findIdx += 1;
    renderViewer();
  });
  $('btn-find-close').addEventListener('click', () => {
    const tab = getActiveTab();
    if (!tab) return;
    tab.findOpen = false;
    renderViewer();
  });

  // Viewer body interactions: line gutter selection, MD copy button, MD TOC jump
  $('viewer-body').addEventListener('click', (e) => {
    const tab = getActiveTab();
    if (!tab) return;

    const lineNumEl = e.target.closest('.line-num');
    if (lineNumEl) {
      const ln = Number(lineNumEl.dataset.ln);
      if (e.shiftKey && tab.selStart) {
        tab.selEnd = ln;
      } else {
        tab.selStart = ln;
        tab.selEnd = ln;
      }
      renderViewer();
      return;
    }

    const copyBtn = e.target.closest('.md-code-copy');
    if (copyBtn) {
      const codeEl = document.getElementById(copyBtn.dataset.copyTarget);
      if (codeEl) {
        fetchApi('/api/copy', { text: codeEl.textContent || '' }).then(() => showToast('已复制代码块'));
      }
      return;
    }

    const tocItem = e.target.closest('.md-toc-item');
    if (tocItem) {
      const target = document.getElementById(tocItem.dataset.tocId);
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });

  $('btn-copy-line-ref').addEventListener('click', () => {
    const tab = getActiveTab();
    if (!tab || !tab.selStart) return;
    const a = Math.min(tab.selStart, tab.selEnd || tab.selStart);
    const b = Math.max(tab.selStart, tab.selEnd || tab.selStart);
    const ref = a === b ? `${tab.relPath}#L${a}` : `${tab.relPath}#L${a}-L${b}`;
    fetchApi('/api/copy', { text: ref }).then(() => showToast(`已复制 ${ref}`));
  });
  $('btn-ask-line-ref').addEventListener('click', () => askAgentForTab(getActiveTab()));
  $('btn-clear-line-ref').addEventListener('click', () => {
    const tab = getActiveTab();
    if (!tab) return;
    tab.selStart = null;
    tab.selEnd = null;
    renderViewer();
  });

  // Global keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    const meta = e.metaKey || e.ctrlKey;
    if (meta && e.key.toLowerCase() === 'p') {
      e.preventDefault();
      $('mode-files').click();
      $('search-input').focus();
    } else if (meta && e.shiftKey && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      $('mode-text').click();
      $('search-input').focus();
    } else if (meta && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      $('btn-toggle-tree').click();
    } else if (meta && e.key.toLowerCase() === 's') {
      const tab = getActiveTab();
      if (tab?.editing) {
        e.preventDefault();
        saveActiveTab(false);
      }
    } else if (meta && e.key.toLowerCase() === 'w') {
      const tab = getActiveTab();
      if (tab) {
        e.preventDefault();
        closeTab(tab.key);
      }
    } else if (meta && e.key.toLowerCase() === 'f') {
      const tab = getActiveTab();
      if (tab && !tab.editing && !($('btn-find-in-file').hidden)) {
        e.preventDefault();
        tab.findOpen = true;
        renderViewer();
        $('inpage-find-input').focus();
      }
    } else if (e.key === 'Escape') {
      hideContextMenu();
    }
  });
}

function setupTooltips() {
  const tipEl = $('floating-tooltip');
  if (!tipEl) return;
  let timer = null;
  let currentTarget = null;

  const hideTip = () => {
    clearTimeout(timer);
    timer = null;
    currentTarget = null;
    tipEl.hidden = true;
  };

  const showTip = (target) => {
    const text = target?.dataset?.tip;
    if (!text) return;
    tipEl.textContent = text;
    tipEl.hidden = false;
    const rect = target.getBoundingClientRect();
    const tipRect = tipEl.getBoundingClientRect();
    const gap = 6;
    let top = rect.bottom + gap;
    if (top + tipRect.height > window.innerHeight - 6) {
      top = Math.max(6, rect.top - tipRect.height - gap);
    }
    let left = rect.left + rect.width / 2 - tipRect.width / 2;
    left = Math.max(6, Math.min(left, window.innerWidth - tipRect.width - 6));
    tipEl.style.left = `${left}px`;
    tipEl.style.top = `${top}px`;
  };

  document.addEventListener('mouseover', (e) => {
    const target = e.target.closest('[data-tip]');
    if (!target) {
      if (currentTarget) hideTip();
      return;
    }
    if (target === currentTarget) return;
    hideTip();
    currentTarget = target;
    timer = setTimeout(() => showTip(target), 180);
  });

  document.addEventListener('mouseout', (e) => {
    if (!currentTarget) return;
    const next = e.relatedTarget?.closest?.('[data-tip]');
    if (next !== currentTarget) hideTip();
  });

  document.addEventListener('mousedown', hideTip);
  window.addEventListener('scroll', hideTip, true);
}

async function init() {
  try {
    const savedPref = localStorage.getItem(LAYOUT_PREF_KEY);
    if (savedPref === 'horizontal' || savedPref === 'vertical' || savedPref === 'auto') {
      state.layoutPref = savedPref;
    }
    const savedW = localStorage.getItem(SPLIT_SIZE_KEY + ':h');
    const savedH = localStorage.getItem(SPLIT_SIZE_KEY + ':v');
    if (savedW) $('split-workspace').style.setProperty('--tree-width', `${savedW}px`);
    if (savedH) $('split-workspace').style.setProperty('--tree-height', `${savedH}px`);
  } catch {}

  applyEffectiveLayout();
  updateSplitClasses();
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => {
      if (state.layoutPref === 'auto') applyEffectiveLayout();
    }).observe(document.body);
  }

  setupResizer();
  setupTooltips();
  setupEvents();
  try {
    await syncWorkspaces(true);
  } catch (err) {
    $('header-title').textContent = 'File Tree';
    showToast(`初始化失败: ${err?.message || err}`);
  }

  const s = getSidecar();
  if (s && typeof s.onWorkspaceChange === 'function') {
    s.onWorkspaceChange(() => {
      syncWorkspaces(true);
    });
  }

  window.addEventListener('focus', () => syncWorkspaces(false));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') syncWorkspaces(false);
  });
}

init();
})();
