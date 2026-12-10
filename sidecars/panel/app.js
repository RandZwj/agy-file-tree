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

// IME composition guard (prevents Chinese/Japanese IME Enter/Esc from misfiring shortcuts)
let imeComposing = false;
let lastCompositionEndAt = 0;

function isImeKeyEvent(e) {
  if (e.isComposing || e.keyCode === 229 || imeComposing) return true;
  if (e.key === 'Enter' && performance.now() - lastCompositionEndAt < 120) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Client-side Syntax Highlighter & Find-Mark Injector (for live edit mode)
// ---------------------------------------------------------------------------
const EDITOR_LINE_HEIGHT_PX = 19;
const EDITOR_PADDING_TOP_PX = 8;

const HL_KEYWORDS = {
  java: new Set([
    'abstract', 'assert', 'boolean', 'break', 'byte', 'case', 'catch', 'char', 'class',
    'const', 'continue', 'default', 'do', 'double', 'else', 'enum', 'extends', 'final',
    'finally', 'float', 'for', 'goto', 'if', 'implements', 'import', 'instanceof', 'int',
    'interface', 'long', 'native', 'new', 'package', 'private', 'protected', 'public',
    'record', 'return', 'sealed', 'short', 'static', 'strictfp', 'super', 'switch',
    'synchronized', 'this', 'throw', 'throws', 'transient', 'try', 'var', 'void',
    'volatile', 'while', 'yield', 'permits', 'true', 'false', 'null',
  ]),
  sql: new Set([
    'select', 'from', 'where', 'insert', 'into', 'values', 'update', 'set', 'delete',
    'create', 'alter', 'drop', 'table', 'index', 'view', 'join', 'inner', 'left', 'right',
    'full', 'outer', 'on', 'as', 'and', 'or', 'not', 'in', 'is', 'null', 'like', 'ilike',
    'between', 'exists', 'having', 'group', 'by', 'order', 'asc', 'desc', 'limit', 'offset',
    'union', 'all', 'distinct', 'case', 'when', 'then', 'else', 'end', 'primary', 'key',
    'foreign', 'references', 'constraint', 'default', 'if', 'begin', 'commit', 'rollback',
    'count', 'sum', 'avg', 'min', 'max', 'coalesce', 'cast', 'true', 'false',
  ]),
  python: new Set([
    'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del',
    'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in',
    'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try', 'while',
    'with', 'yield', 'match', 'case', 'True', 'False', 'None', 'self',
  ]),
  js: new Set([
    'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger',
    'default', 'delete', 'do', 'else', 'export', 'extends', 'finally', 'for', 'from',
    'function', 'if', 'import', 'in', 'instanceof', 'let', 'new', 'of', 'return',
    'static', 'super', 'switch', 'this', 'throw', 'try', 'typeof', 'var', 'void',
    'while', 'with', 'yield', 'true', 'false', 'null', 'undefined',
  ]),
  ts: new Set([
    'abstract', 'any', 'as', 'async', 'await', 'boolean', 'break', 'case', 'catch',
    'class', 'const', 'continue', 'declare', 'default', 'delete', 'do', 'else', 'enum',
    'export', 'extends', 'finally', 'for', 'from', 'function', 'if', 'implements',
    'import', 'in', 'infer', 'instanceof', 'interface', 'is', 'keyof', 'let', 'module',
    'namespace', 'never', 'new', 'null', 'number', 'object', 'of', 'override', 'package',
    'private', 'protected', 'public', 'readonly', 'record', 'return', 'satisfies',
    'static', 'string', 'super', 'switch', 'this', 'throw', 'true', 'false', 'try',
    'type', 'typeof', 'undefined', 'unknown', 'var', 'void', 'while', 'yield',
  ]),
  bash: new Set([
    'if', 'then', 'else', 'elif', 'fi', 'for', 'in', 'do', 'done', 'while', 'until',
    'case', 'esac', 'function', 'return', 'exit', 'export', 'local', 'readonly', 'source',
    'echo', 'cd', 'ls', 'grep', 'rg', 'awk', 'sed', 'curl', 'git', 'node', 'python3',
    'true', 'false',
  ]),
  css: new Set([
    'important', 'from', 'to', 'and', 'or', 'not', 'only', 'media', 'keyframes',
    'import', 'supports', 'root', 'var', 'calc', 'rgb', 'rgba', 'hsl', 'none', 'auto',
    'inherit', 'initial', 'unset', 'flex', 'grid', 'block', 'inline', 'absolute',
    'relative', 'fixed', 'sticky', 'transparent',
  ]),
};

function wrapTok(cls, text) {
  if (!text.includes('\n')) {
    return `<span class="tok-${cls}">${escapeHtml(text)}</span>`;
  }
  return text
    .split('\n')
    .map((line) => {
      const hasCr = line.endsWith('\r');
      const content = hasCr ? line.slice(0, -1) : line;
      const suffix = hasCr ? '\r' : '';
      return content ? `<span class="tok-${cls}">${escapeHtml(content)}</span>${suffix}` : suffix;
    })
    .join('\n');
}

function highlightYamlValue(rest) {
  if (!rest) return '';
  let valPart = rest;
  let commentPart = '';
  const cIdx = rest.indexOf(' #');
  if (cIdx !== -1 && !/^(\s*["'])/.test(rest.slice(0, cIdx))) {
    valPart = rest.slice(0, cIdx);
    commentPart = rest.slice(cIdx);
  }
  const rTrim = valPart.trim();
  let valHtml;
  if (!rTrim) {
    valHtml = escapeHtml(valPart);
  } else if (/^(true|false|null|~|yes|no|on|off)$/i.test(rTrim)) {
    valHtml = wrapTok('keyword', valPart);
  } else if (/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(rTrim)) {
    valHtml = wrapTok('number', valPart);
  } else if (/^(".*"|'.*')$/.test(rTrim)) {
    valHtml = wrapTok('string', valPart);
  } else if (/^([|>][+-]?\d*|[&*][A-Za-z0-9_.-]+)$/.test(rTrim)) {
    valHtml = wrapTok('meta', valPart);
  } else if (valPart.includes('${')) {
    valHtml = valPart.replace(/\$\{[^}]+\}|[^$]+|\$/g, (seg) =>
      seg.startsWith('${') && seg.endsWith('}') ? wrapTok('meta', seg) : escapeHtml(seg)
    );
  } else {
    valHtml = escapeHtml(valPart);
  }
  return valHtml + (commentPart ? wrapTok('comment', commentPart) : '');
}

function highlightYamlClient(code) {
  return code
    .split('\n')
    .map((line) => {
      const trimmed = line.trimStart();
      if (trimmed.startsWith('#')) return wrapTok('comment', line);
      if (/^(---|(\.\.\.))\s*$/.test(trimmed)) return wrapTok('meta', line);
      const kv = line.match(/^(\s*(?:-\s+)?)("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[A-Za-z0-9_./@-]+)(\s*:)(\s.*|$)/);
      if (kv) {
        const [, indent, key, colon, rest] = kv;
        return escapeHtml(indent) + wrapTok('attr', key) + escapeHtml(colon) + highlightYamlValue(rest);
      }
      const listItem = line.match(/^(\s*)(-\s+)(.*)$/);
      if (listItem) {
        const [, indent, dash, rest] = listItem;
        return escapeHtml(indent) + wrapTok('meta', dash) + highlightYamlValue(rest);
      }
      return escapeHtml(line);
    })
    .join('\n');
}

function highlightXmlClient(code) {
  const tokenRe = /(<!--(?:[\s\S]*?-->|[\s\S]*$))|(<!\[CDATA\[[\s\S]*?\]\]>)|(<![\s\S]*?>)|(<\/?[A-Za-z_][\w:.-]*)|(\/?>)|(\s+[A-Za-z_:][\w:.-]*)(?=\s*=)|("[^"]*"|'[^']*')/g;
  let out = '';
  let last = 0;
  let m;
  while ((m = tokenRe.exec(code)) !== null) {
    if (m.index > last) out += escapeHtml(code.slice(last, m.index));
    if (m[1]) out += wrapTok('comment', m[1]);
    else if (m[2] || m[3]) out += wrapTok('meta', m[2] || m[3]);
    else if (m[4] || m[5]) out += wrapTok('tag', m[4] || m[5]);
    else if (m[6]) out += wrapTok('attr', m[6]);
    else if (m[7]) out += wrapTok('string', m[7]);
    last = tokenRe.lastIndex;
  }
  if (last < code.length) out += escapeHtml(code.slice(last));
  return out;
}

function highlightJsonClient(code) {
  const tokenRe = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|\/\*[\s\S]*$)|("(?:\\.|[^"\\])*")(\s*:)?|(\btrue\b|\bfalse\b|\bnull\b)|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;
  let out = '';
  let last = 0;
  let m;
  while ((m = tokenRe.exec(code)) !== null) {
    if (m.index > last) out += escapeHtml(code.slice(last, m.index));
    if (m[1]) out += wrapTok('comment', m[1]);
    else if (m[2]) {
      out += wrapTok(m[3] ? 'attr' : 'string', m[2]);
      if (m[3]) out += escapeHtml(m[3]);
    } else if (m[4]) out += wrapTok('keyword', m[4]);
    else if (m[5]) out += wrapTok('number', m[5]);
    last = tokenRe.lastIndex;
  }
  if (last < code.length) out += escapeHtml(code.slice(last));
  return out;
}

function highlightIniClient(code) {
  return code
    .split('\n')
    .map((line) => {
      const t = line.trimStart();
      if (t.startsWith('#') || t.startsWith(';') || t.startsWith('!')) return wrapTok('comment', line);
      if (/^\[.*\]$/.test(t)) return wrapTok('meta', line);
      const eq = line.indexOf('=');
      if (eq > 0) return wrapTok('attr', line.slice(0, eq)) + '=' + wrapTok('string', line.slice(eq + 1));
      return escapeHtml(line);
    })
    .join('\n');
}

function highlightDiffClient(code) {
  return code
    .split('\n')
    .map((line) => {
      if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('@@')) return wrapTok('meta', line);
      if (line.startsWith('+')) return wrapTok('add', line);
      if (line.startsWith('-')) return wrapTok('del', line);
      return escapeHtml(line);
    })
    .join('\n');
}

function highlightMarkdownClient(code) {
  let inFence = false;
  return code
    .split('\n')
    .map((line) => {
      const trimmed = line.trimStart();
      if (/^(```|~~~)/.test(trimmed)) {
        inFence = !inFence;
        return wrapTok('meta', line);
      }
      if (inFence) return wrapTok('string', line);
      if (/^#{1,6}\s/.test(trimmed)) return wrapTok('tag', line);
      if (/^>\s?/.test(trimmed)) return wrapTok('comment', line);
      const listMatch = line.match(/^(\s*(?:[-*+]|\d+\.)\s+)(.*)$/);
      if (listMatch) {
        const [, prefix, body] = listMatch;
        return wrapTok('keyword', prefix) + body.replace(/(`[^`]+`)|([^`]+)/g, (s, c) => (c ? wrapTok('string', c) : escapeHtml(s)));
      }
      return line.replace(/(`[^`]+`)|([^`]+)/g, (s, c) => (c ? wrapTok('string', c) : escapeHtml(s)));
    })
    .join('\n');
}

function highlightCStyleClient(code, lang) {
  const kwSet = HL_KEYWORDS[lang] || HL_KEYWORDS.js;
  const caseInsensitive = lang === 'sql';
  const commentPart =
    lang === 'python' || lang === 'bash'
      ? `(#[^\\n]*)`
      : lang === 'sql'
      ? `(--[^\\n]*|/\\*(?:[\\s\\S]*?\\*/|[\\s\\S]*$))`
      : `(//[^\\n]*|/\\*(?:[\\s\\S]*?\\*/|[\\s\\S]*$))`;
  const stringPart =
    lang === 'python'
      ? `("""[\\s\\S]*?"""|'''[\\s\\S]*?'''|"(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*')`
      : `("(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*'|\`(?:\\\\.|[^\`\\\\])*\`)`;
  const tokenRe = new RegExp(
    `${commentPart}|${stringPart}|(@[A-Za-z_][\\w.]*)|\\b(0x[0-9a-fA-F]+|\\d+(?:\\.\\d+)?[fFdDlL]?)\\b|\\b([A-Za-z_][\\w]*)\\b`,
    'g'
  );
  let out = '';
  let last = 0;
  let m;
  while ((m = tokenRe.exec(code)) !== null) {
    if (m.index > last) out += escapeHtml(code.slice(last, m.index));
    if (m[1]) out += wrapTok('comment', m[1]);
    else if (m[2]) out += wrapTok('string', m[2]);
    else if (m[3]) out += wrapTok('meta', m[3]);
    else if (m[4]) out += wrapTok('number', m[4]);
    else if (m[5]) {
      const word = m[5];
      const lookup = caseInsensitive ? word.toLowerCase() : word;
      if (kwSet.has(lookup)) out += wrapTok('keyword', word);
      else if (/^[A-Z][A-Za-z0-9_]*$/.test(word) && lang !== 'sql') out += wrapTok('type', word);
      else out += escapeHtml(word);
    }
    last = tokenRe.lastIndex;
  }
  if (last < code.length) out += escapeHtml(code.slice(last));
  return out;
}

function highlightCodeClient(code = '', lang = 'text') {
  const text = String(code ?? '');
  const norm = String(lang || 'text').toLowerCase();
  if (norm === 'xml' || norm === 'html' || norm === 'svg' || norm === 'vue') return highlightXmlClient(text);
  if (norm === 'json' || norm === 'jsonc') return highlightJsonClient(text);
  if (norm === 'yaml' || norm === 'yml') return highlightYamlClient(text);
  if (norm === 'ini' || norm === 'properties' || norm === 'toml' || norm === 'env') return highlightIniClient(text);
  if (norm === 'diff' || norm === 'patch') return highlightDiffClient(text);
  if (norm === 'markdown' || norm === 'md') return highlightMarkdownClient(text);
  if (['java', 'sql', 'python', 'js', 'ts', 'bash', 'css'].includes(norm)) {
    return highlightCStyleClient(text, norm);
  }
  return escapeHtml(text);
}

function computeTextMatches(text, query, { caseSensitive = false, regex = false, maxMatches = 5000 } = {}) {
  const src = String(text ?? '');
  const q = String(query ?? '');
  if (!q) return { matches: [], error: null };

  const matches = [];
  if (regex) {
    let re;
    try {
      re = new RegExp(q, caseSensitive ? 'g' : 'gi');
    } catch {
      return { matches: [], error: '正则错误' };
    }
    let m;
    while ((m = re.exec(src)) !== null) {
      if (m[0].length === 0) {
        re.lastIndex += 1;
        if (re.lastIndex > src.length) break;
        continue;
      }
      matches.push({ start: m.index, end: m.index + m[0].length, text: m[0] });
      if (matches.length >= maxMatches) break;
    }
    return { matches, error: null, re };
  }

  const hay = caseSensitive ? src : src.toLowerCase();
  const needle = caseSensitive ? q : q.toLowerCase();
  let pos = 0;
  while (pos <= hay.length) {
    const idx = hay.indexOf(needle, pos);
    if (idx === -1) break;
    matches.push({ start: idx, end: idx + q.length, text: src.slice(idx, idx + q.length) });
    if (matches.length >= maxMatches) break;
    pos = idx + Math.max(1, q.length);
  }
  return { matches, error: null };
}

function isValidOccurrenceQuery(selText) {
  if (!selText || selText.length > 200) return false;
  if (/[\r\n]/.test(selText)) return false;
  if (!selText.trim()) return false;
  // 单字符仅允许单词字符或中文，避免选中单个标点/括号时满屏高亮
  if (selText.length === 1 && !/[\w\u4e00-\u9fa5]/.test(selText)) return false;
  return true;
}

function injectFindMarksIntoHtml(highlightedHtml, matches, activeIdx, markClass = 'editor-find-hit') {
  if (!matches || matches.length === 0) return highlightedHtml;

  let out = '';
  let i = 0;
  let textPos = 0;
  let mIdx = 0;
  let inMark = false;

  const openMarkTag = (idx) =>
    `<mark class="${markClass}${idx === activeIdx ? ' current' : ''}">`;

  const len = highlightedHtml.length;
  while (i < len) {
    const ch = highlightedHtml[i];
    if (ch === '<') {
      const close = highlightedHtml.indexOf('>', i);
      if (close === -1) {
        out += highlightedHtml.slice(i);
        break;
      }
      const tag = highlightedHtml.slice(i, close + 1);
      // 跨 <span> 边界时先闭合再重开 <mark>，保证嵌套 HTML 100% 合法
      if (inMark) out += '</mark>';
      out += tag;
      if (inMark) out += openMarkTag(mIdx);
      i = close + 1;
      continue;
    }

    let tokenStr;
    if (ch === '&') {
      const semi = highlightedHtml.indexOf(';', i);
      if (semi !== -1 && semi - i <= 8) {
        tokenStr = highlightedHtml.slice(i, semi + 1);
        i = semi + 1;
      } else {
        tokenStr = ch;
        i += 1;
      }
    } else {
      tokenStr = ch;
      i += 1;
    }

    while (mIdx < matches.length && matches[mIdx].end <= textPos) {
      if (inMark) {
        out += '</mark>';
        inMark = false;
      }
      mIdx += 1;
    }

    if (!inMark && mIdx < matches.length && textPos >= matches[mIdx].start && textPos < matches[mIdx].end) {
      out += openMarkTag(mIdx);
      inMark = true;
    }

    out += tokenStr;
    textPos += 1;

    if (inMark && mIdx < matches.length && textPos >= matches[mIdx].end) {
      out += '</mark>';
      inMark = false;
      mIdx += 1;
    }
  }

  if (inMark) out += '</mark>';
  return out;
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
  pin: `<svg class="ico ico-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>`,
};

const LEGACY_EXTRA_ROOTS_KEY = 'file-tree:extra-roots:v1';
const EXTRA_ROOTS_SCOPED_KEY = 'file-tree:extra-roots:v2';
const LAYOUT_PREF_KEY = 'file-tree:layout-pref:v1';
const SPLIT_SIZE_KEY = 'file-tree:split-size:v1';
const MAX_TABS = 16;

const state = {
  conversationId: 'default',
  workspaceUris: [],
  hasLiveSidecarUris: false,
  liveWorkspaceUris: null,
  lastWorkspaceSig: '',
  extraRootsScopeKey: '',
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
  tabs: [], // { key, rootPath, rootName, relPath, name, file, loading, editing, draftContent, dirty, mdMode, showToc, wrap, scrollTop, selStart, selEnd, jumpLine, anchor, isBrain, virtualRoot, findQuery, findIdx }
  activeTabKey: null,
  lastClickedLine: null,
  convContext: {
    brainRoot: null,
    artifacts: [],
    references: [],
    expanded: true,
    artifactsExpanded: true,
    referencesExpanded: false,
  },
  annotations: [],
  annoDrawerOpen: false,
  activeAnnoEditor: null, // { mode: 'create'|'edit', id?, rootPath, rootName, relPath, targetType, blockId, lineStart, lineEnd, quote, comment }
  pendingSelection: null, // { blockId, lineStart, lineEnd, quote }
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

function normalizePathComparable(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('file://')) {
    try {
      s = decodeURIComponent(s.replace(/^file:\/\//i, ''));
    } catch {
      s = s.replace(/^file:\/\//i, '');
    }
  }
  while (s.length > 1 && s.endsWith('/')) {
    s = s.slice(0, -1);
  }
  return s;
}

function getCurrentConversationId() {
  const s = getSidecar();
  return (
    s?.conversationId ||
    new URLSearchParams(window.location.search).get('conversationId') ||
    'default'
  );
}

function getExtraRootsScopeKey(convId, nativeUris = []) {
  const normalized = Array.from(
    new Set(
      (Array.isArray(nativeUris) ? nativeUris : [])
        .map((u) => normalizePathComparable(u))
        .filter(Boolean)
    )
  ).sort();
  if (normalized.length > 0) {
    return `ws:${normalized.join('|')}`;
  }
  return `conv:${convId || 'default'}`;
}

function migrateLegacyExtraRoots() {
  try {
    // Clear legacy global extra-roots list that previously leaked across all workspaces
    if (localStorage.getItem(LEGACY_EXTRA_ROOTS_KEY) !== null) {
      localStorage.removeItem(LEGACY_EXTRA_ROOTS_KEY);
    }
  } catch {}
}

function readScopedExtraRootsMap() {
  try {
    const raw = localStorage.getItem(EXTRA_ROOTS_SCOPED_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function loadExtraRoots(scopeKey = state.extraRootsScopeKey) {
  if (!scopeKey) return [];
  const map = readScopedExtraRootsMap();
  const list = map[scopeKey];
  return Array.isArray(list) ? list.filter((x) => typeof x === 'string' && x.trim()) : [];
}

function saveExtraRoots(list, scopeKey = state.extraRootsScopeKey) {
  if (!scopeKey) return;
  try {
    const map = readScopedExtraRootsMap();
    const cleaned = Array.from(
      new Set((Array.isArray(list) ? list : []).map((x) => String(x || '').trim()).filter(Boolean))
    );
    if (cleaned.length === 0) {
      delete map[scopeKey];
    } else {
      map[scopeKey] = cleaned;
    }
    localStorage.setItem(EXTRA_ROOTS_SCOPED_KEY, JSON.stringify(map));
  } catch {}
}

async function fetchLiveSidecarUris(timeoutMs = 1500) {
  const s = getSidecar();
  if (!s || typeof s.getWorkspaceUris !== 'function') {
    return { ok: false, uris: [] };
  }
  try {
    const sidecarUris = await Promise.race([
      s.getWorkspaceUris(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), timeoutMs)),
    ]);
    if (Array.isArray(sidecarUris)) {
      const cleaned = Array.from(new Set(sidecarUris.filter((u) => typeof u === 'string' && u.trim())));
      return { ok: true, uris: cleaned };
    }
  } catch {}
  return { ok: false, uris: [] };
}

async function fetchConversationMetadataUris(convId) {
  const uris = new Set();
  if (!convId || convId === 'default') return [];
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
  return Array.from(uris);
}

async function resolveAllWorkspaceUris({ skipMetaIfLive = false } = {}) {
  const prevConvId = state.conversationId;
  const convId = getCurrentConversationId();
  if (prevConvId && convId !== prevConvId) {
    state.hasLiveSidecarUris = false;
    state.liveWorkspaceUris = null;
  }
  state.conversationId = convId;

  // Prefer live host workspace URIs; never union stale creation-time conversation metadata on top of live URIs
  const live = await fetchLiveSidecarUris(1500);
  if (live.ok) {
    if (live.uris.length > 0) {
      state.hasLiveSidecarUris = true;
      state.liveWorkspaceUris = live.uris;
      return live.uris;
    }
    if (state.hasLiveSidecarUris) {
      state.liveWorkspaceUris = [];
      return [];
    }
  } else if (Array.isArray(state.liveWorkspaceUris)) {
    return state.liveWorkspaceUris;
  }

  if (skipMetaIfLive && state.hasLiveSidecarUris) {
    return state.workspaceUris || [];
  }

  return fetchConversationMetadataUris(convId);
}

async function removeExtraRoot(rootPath, rawInput = '', name = '') {
  const scopeKey = state.extraRootsScopeKey;
  const targetNorm = normalizePathComparable(rootPath);
  const rawNorm = normalizePathComparable(rawInput);
  const prevList = loadExtraRoots(scopeKey);
  const nextList = prevList.filter((item) => {
    const itemNorm = normalizePathComparable(item);
    if (item === rootPath || (rawInput && item === rawInput)) return false;
    if (targetNorm && itemNorm === targetNorm) return false;
    if (rawNorm && itemNorm === rawNorm) return false;
    return true;
  });
  saveExtraRoots(nextList, scopeKey);
  migrateLegacyExtraRoots();
  await syncWorkspaces(true);
  showToast(`已移除挂载目录: ${name || rootPath}`);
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
    const prevConvId = state.conversationId;
    const uris = await resolveAllWorkspaceUris();
    const convChanged = prevConvId && state.conversationId !== prevConvId;
    const scopeKey = getExtraRootsScopeKey(state.conversationId, uris);
    state.workspaceUris = uris;
    state.extraRootsScopeKey = scopeKey;
    state.extraRoots = loadExtraRoots(scopeKey);
    state.lastWorkspaceSig = `${state.conversationId}::${uris.map(normalizePathComparable).sort().join('|')}::${state.extraRoots.join('|')}`;

    const res = await fetchApi('/api/workspaces', {
      conversationId: state.conversationId,
      workspaceUris: state.workspaceUris,
      extraRoots: state.extraRoots,
    });
    if (!res.ok) {
      $('header-title').textContent = 'File Tree';
      showToast(`工作区解析失败: ${res.error}`);
      return;
    }

  const prevDirtyByRoot = new Map();
  for (const prevWs of state.workspaces) {
    if (typeof prevWs.dirtyCount === 'number') {
      prevDirtyByRoot.set(prevWs.rootPath, prevWs.dirtyCount);
    }
  }
  state.workspaces = (res.workspaces || []).map((ws) => {
    const cachedCount = state.gitStatusMap.get(ws.rootPath)?.dirtyCount;
    const preserved =
      typeof cachedCount === 'number'
        ? cachedCount
        : prevDirtyByRoot.has(ws.rootPath)
          ? prevDirtyByRoot.get(ws.rootPath)
          : 0;
    return { ...ws, dirtyCount: preserved };
  });

  // Prune caches and search scope for workspaces that were removed or switched away
  const activeRootSet = new Set(state.workspaces.map((ws) => ws.rootPath));
  for (const key of Array.from(state.expandedDirs.keys())) {
    if (!activeRootSet.has(key)) state.expandedDirs.delete(key);
  }
  for (const key of Array.from(state.gitStatusMap.keys())) {
    if (!activeRootSet.has(key)) state.gitStatusMap.delete(key);
  }
  for (const key of Array.from(state.dirCache.keys())) {
    const root = key.split('::')[0];
    if (!activeRootSet.has(root)) state.dirCache.delete(key);
  }
  if (state.searchScope && !activeRootSet.has(state.searchScope.rootPath)) {
    state.searchScope = null;
    $('search-scope-bar').hidden = true;
  }

  updateHeaderSummary();

  await Promise.all([syncConversationContext(), syncAnnotations()]);
  const hasConvItems =
    (state.convContext.artifacts?.length || 0) > 0 ||
    (state.convContext.references?.length || 0) > 0;

  if (state.workspaces.length === 0 && !hasConvItems) {
    $('tree-container').innerHTML = '';
    $('tree-empty').hidden = false;
    $('tree-container').hidden = true;
    return;
  }

  $('tree-empty').hidden = true;
  $('tree-container').hidden = false;

  if (forceReload || convChanged) {
    state.dirCache.clear();
  }

  for (const ws of state.workspaces) {
    if (!state.expandedDirs.has(ws.rootPath)) {
      state.expandedDirs.set(ws.rootPath, new Set([''])); // expand root by default
    }
  }

  await Promise.all(
    state.workspaces.map(async (ws) => {
      let needDirRefresh = forceReload;
      if (ws.isGitRepo) {
        try {
          const gitRes = await fetchApi('/api/git-status', {
            rootPath: ws.rootPath,
            force: Boolean(forceReload),
          });
          if (gitRes.ok && gitRes.status) {
            const nextCount = Number(gitRes.status.dirtyCount || 0);
            const prevStatus = state.gitStatusMap.get(ws.rootPath);
            if (!prevStatus || prevStatus.dirtyCount !== nextCount) {
              needDirRefresh = true;
            }
            state.gitStatusMap.set(ws.rootPath, gitRes.status);
            ws.dirtyCount = nextCount;
          }
        } catch {}
      }
      const expanded = Array.from(state.expandedDirs.get(ws.rootPath) || ['']);
      await Promise.all(expanded.map((relDir) => loadDirectory(ws.rootPath, relDir, needDirRefresh)));
    })
  );
  renderTree();
  const activeTab = getActiveTab();
  if (activeTab) {
    updateAnnotationToolbar(activeTab);
    reloadTabFromDisk(activeTab, { notify: Boolean(forceReload) });
  }
  } catch (err) {
    $('header-title').textContent = 'File Tree';
    showToast(`加载工作区失败: ${err?.message || err}`);
  }
}

async function syncConversationContext() {
  if (!state.conversationId || state.conversationId === 'default') {
    state.convContext.brainRoot = null;
    state.convContext.artifacts = [];
    state.convContext.references = [];
    return;
  }
  try {
    const res = await fetchApi('/api/conversation-context', {
      conversationId: state.conversationId,
    });
    if (res.ok) {
      state.convContext.brainRoot = res.brainRoot || null;
      state.convContext.artifacts = Array.isArray(res.artifacts) ? res.artifacts : [];
      state.convContext.references = Array.isArray(res.references) ? res.references : [];
    }
  } catch {}
}

async function syncAnnotations() {
  try {
    const res = await fetchApi('/api/annotations/list', {
      conversationId: state.conversationId || 'default',
    });
    if (res.ok && Array.isArray(res.annotations)) {
      state.annotations = res.annotations;
    }
  } catch {}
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
    const ws = state.workspaces.find((w) => w.rootPath === rootPath);
    const cachedGit = state.gitStatusMap.get(rootPath);
    if (ws && cachedGit && typeof cachedGit.dirtyCount === 'number') {
      ws.dirtyCount = cachedGit.dirtyCount;
    }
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
    const dirtyCount = Number(res.dirtyCount || 0);
    const prevGit = state.gitStatusMap.get(rootPath) || {};
    state.gitStatusMap.set(rootPath, { ...prevGit, dirtyCount });
    const ws = state.workspaces.find((w) => w.rootPath === rootPath);
    if (ws) ws.dirtyCount = dirtyCount;
    return res.items || [];
  }
  return [];
}

function renderConversationSectionHtml(activeKey, html) {
  const artifacts = state.convContext.artifacts || [];
  const references = state.convContext.references || [];
  const total = artifacts.length + references.length;
  if (total === 0) return;

  const expanded = state.convContext.expanded !== false;
  html.push(`<div class="conv-section">`);
  html.push(
    `<div class="conv-header" data-conv-toggle="1">` +
      `<span class="conv-header-left">` +
      `<span class="tree-chevron ${expanded ? 'expanded' : ''}">${ICONS.chevron}</span>` +
      `<span>本次对话</span>` +
      `</span>` +
      `<span class="conv-pill">${total}</span>` +
      `</div>`
  );

  if (expanded) {
    if (artifacts.length > 0) {
      const artExpanded = state.convContext.artifactsExpanded !== false;
      html.push(
        `<div class="conv-subtoggle" data-conv-sub="artifacts">` +
          `<span class="conv-subtoggle-left">` +
          `<span class="tree-chevron ${artExpanded ? 'expanded' : ''}">${ICONS.chevron}</span>` +
          `<span>计划书 &amp; 文档</span>` +
          `</span>` +
          `<span class="conv-pill">${artifacts.length}</span>` +
          `</div>`
      );
      if (artExpanded) {
        for (const art of artifacts) {
          const key = `${art.rootPath}::${art.relPath}`;
          const isActive = key === activeKey;
          const badgeCls = art.badge === 'Plan' ? ' conv-pill-plan' : '';
          html.push(
            `<div class="conv-row${isActive ? ' active' : ''}" ` +
              `data-conv-kind="artifact" ` +
              `data-root="${escapeHtml(art.rootPath)}" ` +
              `data-root-name="${escapeHtml(art.rootName || 'Plans')}" ` +
              `data-rel="${escapeHtml(art.relPath)}" ` +
              `data-is-brain="1" ` +
              `title="${escapeHtml(art.title + ' (' + art.relPath + ')')}">` +
              `<span class="tree-ico">${ICONS.markdown}</span>` +
              `<span class="conv-row-main">` +
              `<span class="conv-row-title">${escapeHtml(art.title || art.name)}</span>` +
              `<span class="conv-row-meta">${escapeHtml(art.relPath)}</span>` +
              `</span>` +
              `<span class="conv-pill${badgeCls}">${escapeHtml(art.badge || 'Doc')}</span>` +
              `</div>`
          );
        }
      }
    }

    if (references.length > 0) {
      const refExpanded = Boolean(state.convContext.referencesExpanded);
      html.push(
        `<div class="conv-subtoggle" data-conv-sub="references">` +
          `<span class="conv-subtoggle-left">` +
          `<span class="tree-chevron ${refExpanded ? 'expanded' : ''}">${ICONS.chevron}</span>` +
          `<span>引用文件 &amp; 代码</span>` +
          `</span>` +
          `<span class="conv-pill">${references.length}</span>` +
          `</div>`
      );
      if (refExpanded) {
        html.push(`<div class="conv-ref-list">`);
        for (const ref of references) {
          const key = `${ref.rootPath}::${ref.relPath}`;
          const isActive = key === activeKey;
          const lineTag = ref.lineStart
            ? ref.lineEnd && ref.lineEnd !== ref.lineStart
              ? `L${ref.lineStart}-${ref.lineEnd}`
              : `L${ref.lineStart}`
            : '';
          html.push(
            `<div class="conv-row${isActive ? ' active' : ''}" ` +
              `data-conv-kind="reference" ` +
              `data-root="${escapeHtml(ref.rootPath)}" ` +
              `data-root-name="${escapeHtml(ref.rootName || '')}" ` +
              `data-rel="${escapeHtml(ref.relPath)}" ` +
              `data-line-start="${ref.lineStart || ''}" ` +
              `data-line-end="${ref.lineEnd || ''}" ` +
              `data-is-brain="${ref.isBrain ? '1' : '0'}" ` +
              `data-virtual-root="${ref.virtualRoot ? '1' : '0'}" ` +
              `title="${escapeHtml(ref.realPath || ref.relPath)}">` +
              `<span class="tree-ico">${getFileIconSvg(ref.name, 'file')}</span>` +
              `<span class="conv-row-main">` +
              `<span class="conv-row-title">${escapeHtml(ref.name)}</span>` +
              `<span class="conv-row-meta">${escapeHtml(ref.rootName + '/' + ref.relPath)}</span>` +
              `</span>` +
              `${lineTag ? `<span class="conv-pill conv-pill-line">${escapeHtml(lineTag)}</span>` : ''}` +
              `</div>`
          );
        }
        html.push(`</div>`);
      }
    }
  }
  html.push(`</div>`);
}

function renderTree() {
  const container = $('tree-container');
  const activeTab = getActiveTab();
  const activeKey = activeTab ? activeTab.key : '';
  const html = [];

  renderConversationSectionHtml(activeKey, html);

  for (const ws of state.workspaces) {
    const expandedSet = state.expandedDirs.get(ws.rootPath) || new Set(['']);
    const rootExpanded = expandedSet.has('');
    const dirtyCount =
      typeof ws.dirtyCount === 'number'
        ? ws.dirtyCount
        : state.gitStatusMap.get(ws.rootPath)?.dirtyCount || 0;
    const dirtyBadge = dirtyCount > 0 ? `<span class="ws-dirty-pill">${dirtyCount}</span>` : '';

    const extraBadge = ws.isExtra ? `<span class="ws-extra-tag">挂载</span>` : '';
    const removeBtn = ws.isExtra
      ? `<button class="ws-remove-btn" data-action="remove-extra-root" data-root="${escapeHtml(ws.rootPath)}" data-raw="${escapeHtml(ws.rawInput || '')}" data-name="${escapeHtml(ws.name)}" data-tip="从当前工作区移除挂载目录">${ICONS.close}</button>`
      : '';

    html.push(`<div class="ws-section" data-root="${escapeHtml(ws.rootPath)}">`);
    html.push(
      `<div class="ws-header" data-root="${escapeHtml(ws.rootPath)}" data-rel="" data-type="root" data-name="${escapeHtml(ws.name)}">` +
        `<span class="ws-header-left">` +
        `<span class="tree-chevron ${rootExpanded ? 'expanded' : ''}">${ICONS.chevron}</span>` +
        `<span class="ws-name">${escapeHtml(ws.name)}</span>` +
        `${extraBadge}` +
        `</span>` +
        `<span class="ws-header-right">` +
        `${dirtyBadge}` +
        `${removeBtn}` +
        `</span>` +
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
    conversationId: state.conversationId,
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
  const {
    jumpLine = null,
    selStart = null,
    selEnd = null,
    rootName = '',
    anchor = '',
    isBrain = false,
    virtualRoot = false,
    forceReload = false,
  } = options;
  const key = `${rootPath}::${relPath}`;
  let tab = state.tabs.find((t) => t.key === key);

  if (!tab) {
    if (state.tabs.length >= MAX_TABS) {
      const victim = state.tabs.find((t) => !t.pinned && !t.dirty && t.key !== state.activeTabKey);
      if (!victim) {
        showToast(`最多同时打开 ${MAX_TABS} 个标签页，请先取消固定或关闭部分标签`);
        return;
      }
      state.tabs = state.tabs.filter((t) => t.key !== victim.key);
    }
    const ws = state.workspaces.find((w) => w.rootPath === rootPath);
    tab = {
      key,
      rootPath,
      rootName: rootName || ws?.name || rootPath.split('/').pop(),
      relPath,
      name: relPath.split('/').pop(),
      pinned: false,
      file: null,
      loading: true,
      editing: false,
      draftContent: '',
      dirty: false,
      mdMode: 'rendered',
      showToc: false,
      tocInitialized: false,
      wrap: false,
      scrollTop: 0,
      selStart: selStart || null,
      selEnd: selEnd || selStart || null,
      jumpLine: jumpLine || selStart || null,
      anchor: anchor || '',
      isBrain: Boolean(isBrain),
      virtualRoot: Boolean(virtualRoot),
      findOpen: false,
      findQuery: '',
      findIdx: 0,
      findCase: false,
      findRegex: false,
      replaceOpen: false,
      replaceQuery: '',
    };
    state.tabs.push(tab);
  } else {
    if (jumpLine || selStart) {
      tab.jumpLine = jumpLine || selStart;
      if (selStart) {
        tab.selStart = selStart;
        tab.selEnd = selEnd || selStart;
      }
      tab.editing = false;
      if (tab.file?.kind === 'markdown' && selStart) {
        // Keep rendered view for markdown unless already raw; scrolling will locate block by line
      }
    }
    if (anchor) {
      tab.anchor = anchor;
      tab.editing = false;
    }
    if (forceReload) {
      tab.file = null;
      tab.loading = true;
    }
  }

  hideSelectionPopover();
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
    tab.error = null;
    tab.file = res.file;
    tab.draftContent = res.file.content || '';
    if (!tab.tocInitialized && res.file.kind === 'markdown' && Array.isArray(res.file.toc) && res.file.toc.length >= 2) {
      const paneW = $('preview-pane')?.clientWidth || window.innerWidth;
      if (paneW >= 760) {
        tab.showToc = true;
      }
      tab.tocInitialized = true;
    }
  } else {
    tab.loading = false;
    if (state.activeTabKey === key) {
      renderViewer();
    }
    await reloadTabFromDisk(tab, { notify: false });
    return;
  }

  if (state.activeTabKey === key) {
    renderViewer();
  }
}

async function reloadTabFromDisk(tab, { notify = false } = {}) {
  if (!tab || tab.loading || tab.dirty || tab._reloading) return false;
  tab._reloading = true;
  try {
    const res = await fetchApi('/api/read-file', {
      rootPath: tab.rootPath,
      relPath: tab.relPath,
    });
    if (!res.ok || !res.file) return false;
    const prev = tab.file;
    const next = res.file;
    const changed =
      !prev ||
      prev.mtimeMs !== next.mtimeMs ||
      prev.size !== next.size ||
      prev.content !== next.content;
    if (!changed) return false;

    const isActive = state.activeTabKey === tab.key;
    if (isActive && $('viewer-body')) {
      tab.scrollTop = $('viewer-body').scrollTop;
    }
    tab.error = null;
    tab.file = next;
    tab.draftContent = next.content || '';
    if (isActive && !tab.editing) {
      renderViewer();
      if (notify) showToast(`已同步最新内容: ${tab.name}`);
    }
    return true;
  } catch {
    return false;
  } finally {
    tab._reloading = false;
  }
}

function toggleTabPin(key) {
  const idx = state.tabs.findIndex((t) => t.key === key);
  if (idx < 0) return;
  const [tab] = state.tabs.splice(idx, 1);
  tab.pinned = !tab.pinned;

  // 固定标签页始终排在最左侧区域；取消固定时移到未固定区域开头
  let insertIdx = 0;
  while (insertIdx < state.tabs.length && state.tabs[insertIdx].pinned) {
    insertIdx += 1;
  }
  state.tabs.splice(insertIdx, 0, tab);
  renderTabs();

  const el = $('tab-bar')?.querySelector(`.tab-item[data-key="${CSS.escape(tab.key)}"]`);
  el?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
}

function renderTabs() {
  const bar = $('tab-bar');
  const nameCounts = new Map();
  let lastPinnedIdx = -1;
  state.tabs.forEach((t, i) => {
    nameCounts.set(t.name, (nameCounts.get(t.name) || 0) + 1);
    if (t.pinned) lastPinnedIdx = i;
  });
  const hasUnpinned = lastPinnedIdx >= 0 && lastPinnedIdx < state.tabs.length - 1;

  bar.innerHTML = state.tabs
    .map((t, i) => {
      const activeCls = t.key === state.activeTabKey ? ' active' : '';
      const pinnedCls = t.pinned ? ' pinned' : '';
      const pinnedLastCls = hasUnpinned && i === lastPinnedIdx ? ' pinned-last' : '';
      const parentName = t.relPath.includes('/') ? t.relPath.split('/').slice(-2, -1)[0] : '';
      const title = nameCounts.get(t.name) > 1 && parentName ? `${t.name} (${parentName})` : t.name;
      const rightAction = t.pinned
        ? `<button class="tab-pin-btn" data-unpin-key="${escapeHtml(t.key)}" title="已固定，点击取消固定">${ICONS.pin}</button>`
        : `<button class="tab-close" data-close-key="${escapeHtml(t.key)}" title="关闭">${ICONS.close}</button>`;
      return `
      <div class="tab-item${activeCls}${pinnedCls}${pinnedLastCls}" data-key="${escapeHtml(t.key)}" title="${escapeHtml(t.rootName + '/' + t.relPath)}${t.pinned ? ' (已固定)' : ''}">
        <span class="tree-ico">${getFileIconSvg(t.name, 'file')}</span>
        <span class="tab-title">${escapeHtml(title)}</span>
        ${t.dirty ? '<span class="tab-dirty-dot" title="未保存修改"></span>' : ''}
        ${rightAction}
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

let mermaidLoadPromise = null;
let mermaidRenderSeq = 1;
let tocScrollSpyCleanup = null;

function ensureMermaidLoaded() {
  if (window.mermaid) return Promise.resolve(window.mermaid);
  if (mermaidLoadPromise) return mermaidLoadPromise;
  mermaidLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/vendor/mermaid.min.js';
    script.async = true;
    script.onload = () => {
      if (window.mermaid) resolve(window.mermaid);
      else reject(new Error('Mermaid 脚本加载后未暴露全局对象'));
    };
    script.onerror = () => {
      mermaidLoadPromise = null;
      reject(new Error('无法加载离线 Mermaid 引擎'));
    };
    document.head.appendChild(script);
  });
  return mermaidLoadPromise;
}

async function renderMermaidDiagrams(container) {
  const nodes = Array.from(container.querySelectorAll('.md-mermaid-canvas[data-mermaid-source]'));
  if (nodes.length === 0) return;

  try {
    const mermaid = await ensureMermaidLoaded();
    const isLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      suppressErrorRendering: true,
      theme: isLight ? 'default' : 'dark',
      fontFamily: 'inherit',
    });

    for (const node of nodes) {
      const src = node.getAttribute('data-mermaid-source') || '';
      if (!src.trim()) continue;
      const uid = `mmd-svg-${mermaidRenderSeq++}`;
      // 使用脱离文档流的隐藏沙箱容器渲染，防止 Mermaid 语法报错时向 body 底部泄漏错误 SVG 撑破布局
      const sandbox = document.createElement('div');
      sandbox.style.cssText = 'position:fixed;left:-99999px;top:0;width:100%;visibility:hidden;pointer-events:none;overflow:hidden;';
      document.body.appendChild(sandbox);
      try {
        const res = await mermaid.render(uid, src, sandbox);
        // 先移除沙箱及可能泄漏的临时节点，再写入目标容器，避免误删已挂载的 <svg id="${uid}">
        sandbox.remove();
        for (const tempId of [uid, `d${uid}`, `i${uid}`]) {
          const leaked = document.getElementById(tempId);
          if (leaked && !node.contains(leaked)) leaked.remove();
        }
        if (!node.isConnected) continue;
        node.innerHTML = res.svg || '';
        const block = node.closest('.md-mermaid-block');
        const actions = block?.querySelector('.md-code-header-actions');
        if (actions && !actions.querySelector('.md-mermaid-zoom')) {
          const zoomBtn = document.createElement('button');
          zoomBtn.type = 'button';
          zoomBtn.className = 'md-code-action md-mermaid-zoom';
          zoomBtn.dataset.mermaidZoom = node.id;
          zoomBtn.title = '放大预览图表';
          zoomBtn.textContent = '放大';
          actions.prepend(zoomBtn);
        }
      } catch (err) {
        if (!node.isConnected) continue;
        node.innerHTML = `<div class="md-mermaid-error">Mermaid 渲染失败：${escapeHtml(err?.message || '语法错误')}（已切换展示源码）</div>`;
        const srcPre = container.querySelector(`.md-mermaid-source[data-mermaid-src-for="${node.id}"]`);
        if (srcPre) srcPre.hidden = false;
      } finally {
        sandbox.remove();
        for (const tempId of [uid, `d${uid}`, `i${uid}`]) {
          const leaked = document.getElementById(tempId);
          if (leaked && !node.contains(leaked)) leaked.remove();
        }
      }
    }
  } catch (err) {
    for (const node of nodes) {
      if (!node.isConnected) continue;
      node.innerHTML = `<div class="md-mermaid-error">${escapeHtml(err?.message || 'Mermaid 不可用')}（已展示源码）</div>`;
      const srcPre = container.querySelector(`.md-mermaid-source[data-mermaid-src-for="${node.id}"]`);
      if (srcPre) srcPre.hidden = false;
    }
  }
}

function setupTocScrollSpy(body) {
  if (tocScrollSpyCleanup) {
    tocScrollSpyCleanup();
    tocScrollSpyCleanup = null;
  }
  const tocItems = Array.from(body.querySelectorAll('.md-toc-item[data-toc-id]'));
  if (tocItems.length === 0) return;

  const headings = tocItems
    .map((el) => ({ el, target: document.getElementById(el.dataset.tocId) }))
    .filter((x) => x.target);
  if (headings.length === 0) return;

  const updateActive = () => {
    const bodyRect = body.getBoundingClientRect();
    let current = headings[0];
    for (const h of headings) {
      const top = h.target.getBoundingClientRect().top - bodyRect.top;
      if (top <= 48) current = h;
      else break;
    }
    for (const h of headings) {
      h.el.classList.toggle('active', h === current);
    }
  };

  let rafId = null;
  const onScroll = () => {
    if (rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = null;
      updateActive();
    });
  };
  body.addEventListener('scroll', onScroll, { passive: true });
  updateActive();
  tocScrollSpyCleanup = () => {
    body.removeEventListener('scroll', onScroll);
    if (rafId) cancelAnimationFrame(rafId);
  };
}

function getTabAnnotations(tab) {
  if (!tab) return [];
  return state.annotations.filter(
    (a) => a.rootPath === tab.rootPath && a.relPath === tab.relPath
  );
}

function formatAnnoLineLabel(anno) {
  if (!anno.lineStart) return '全文';
  if (anno.lineEnd && anno.lineEnd !== anno.lineStart) {
    return `L${anno.lineStart}-L${anno.lineEnd}`;
  }
  return `L${anno.lineStart}`;
}

function buildAnnoCardHtml(anno) {
  const isSent = anno.status === 'sent';
  const lineLabel = formatAnnoLineLabel(anno);
  const quoteHtml = anno.quote
    ? `<div class="inline-anno-quote" title="${escapeHtml(anno.quote)}">${escapeHtml(anno.quote)}</div>`
    : '';
  return (
    `<div class="inline-anno-card${isSent ? ' sent' : ''}" data-anno-card-id="${escapeHtml(anno.id)}">` +
    `<div class="inline-anno-head">` +
    `<span class="inline-anno-meta">` +
    `<span class="inline-anno-status ${isSent ? 'sent' : 'pending'}">${isSent ? '已发送' : '待提交'}</span>` +
    `<span>${escapeHtml(lineLabel)}</span>` +
    `</span>` +
    `<span class="inline-anno-actions">` +
    `<button type="button" class="btn btn-xs" data-anno-act="edit" data-anno-id="${escapeHtml(anno.id)}">编辑</button>` +
    `<button type="button" class="btn btn-xs" data-anno-act="send" data-anno-id="${escapeHtml(anno.id)}">发送</button>` +
    `<button type="button" class="btn btn-xs" data-anno-act="delete" data-anno-id="${escapeHtml(anno.id)}">删除</button>` +
    `</span>` +
    `</div>` +
    `${quoteHtml}` +
    `<div class="inline-anno-comment">${escapeHtml(anno.comment)}</div>` +
    `</div>`
  );
}

function buildAnnoEditorHtml(editor) {
  const lineLabel = formatAnnoLineLabel(editor);
  const quoteHtml = editor.quote
    ? `<div class="inline-anno-quote">${escapeHtml(editor.quote)}</div>`
    : '';
  return (
    `<div class="inline-anno-editor" data-anno-editor="1">` +
    `<div class="inline-anno-head">` +
    `<span class="inline-anno-meta"><strong>${editor.mode === 'edit' ? '编辑批注' : '新增批注'}</strong><span>${escapeHtml(lineLabel)}</span></span>` +
    `</div>` +
    `${quoteHtml}` +
    `<textarea id="inline-anno-textarea" placeholder="输入批注意见（Cmd+Enter 保存，Esc 取消）...">${escapeHtml(editor.comment || '')}</textarea>` +
    `<div class="inline-anno-editor-footer">` +
    `<span class="inline-anno-editor-hint">Cmd+Enter 保存 · Esc 取消</span>` +
    `<div class="inline-anno-actions">` +
    `<button type="button" class="btn btn-xs" data-anno-editor-act="cancel">取消</button>` +
    `<button type="button" class="btn btn-xs btn-primary" data-anno-editor-act="save">保存批注</button>` +
    `</div>` +
    `</div>` +
    `</div>`
  );
}

function updateAnnotationToolbar(tab) {
  const btnDrawer = $('btn-anno-drawer');
  const btnSubmit = $('btn-submit-annos');
  const drawer = $('anno-drawer');

  if (!tab || !tab.file || tab.file.kind === 'image' || tab.file.kind === 'binary') {
    btnDrawer.hidden = true;
    btnSubmit.hidden = true;
    drawer.hidden = true;
    return;
  }

  const list = getTabAnnotations(tab);
  const pending = list.filter((a) => a.status !== 'sent');
  const sent = list.filter((a) => a.status === 'sent');

  btnDrawer.hidden = false;
  btnDrawer.classList.toggle('active', state.annoDrawerOpen);
  btnDrawer.innerHTML =
    list.length > 0
      ? `批注<span class="anno-count-badge">${list.length}</span>`
      : '批注';

  btnSubmit.hidden = pending.length === 0;
  btnSubmit.textContent = `提交批注 (${pending.length})`;

  drawer.hidden = !state.annoDrawerOpen;
  if (!state.annoDrawerOpen) return;

  $('anno-drawer-title').textContent = `批注列表 · ${tab.name}（待提交 ${pending.length} / 总计 ${list.length}）`;
  $('btn-anno-submit-all').hidden = pending.length === 0;
  $('btn-anno-submit-all').textContent = `提交待发批注 (${pending.length})`;
  $('btn-anno-clear-sent').hidden = sent.length === 0;

  const listEl = $('anno-drawer-list');
  if (list.length === 0) {
    listEl.innerHTML = `<div class="empty-desc" style="padding:8px 2px;">暂无批注。可在 Markdown 预览中划词或悬停段落添加，或在代码视图点击行号添加。</div>`;
    return;
  }

  listEl.innerHTML = list
    .map((a) => {
      const isSent = a.status === 'sent';
      return (
        `<div class="anno-drawer-item" data-jump-anno-id="${escapeHtml(a.id)}">` +
        `<div class="anno-drawer-item-body">` +
        `<div class="anno-drawer-item-meta">` +
        `<span class="inline-anno-status ${isSent ? 'sent' : 'pending'}">${isSent ? '已发送' : '待提交'}</span>` +
        `<span>${escapeHtml(formatAnnoLineLabel(a))}</span>` +
        `${a.quote ? `<span>· ${escapeHtml(a.quote.slice(0, 48))}</span>` : ''}` +
        `</div>` +
        `<div class="anno-drawer-item-text">${escapeHtml(a.comment)}</div>` +
        `</div>` +
        `<div class="inline-anno-actions">` +
        `<button type="button" class="btn btn-xs" data-anno-act="send" data-anno-id="${escapeHtml(a.id)}">发送</button>` +
        `<button type="button" class="btn btn-xs" data-anno-act="delete" data-anno-id="${escapeHtml(a.id)}">删除</button>` +
        `</div>` +
        `</div>`
      );
    })
    .join('');
}

function highlightQuoteInElement(rootEl, quote, annoId) {
  const needle = String(quote || '').trim();
  if (needle.length < 2) return false;
  const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      const p = node.parentElement;
      if (!p || p.closest('.md-block-anno-btn, .md-code-header, .inline-anno-stack, .inline-anno-editor, .md-mermaid-canvas')) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const search = needle.slice(0, 80);
  let node;
  while ((node = walker.nextNode())) {
    const idx = node.nodeValue.indexOf(search);
    if (idx !== -1) {
      const before = node.nodeValue.slice(0, idx);
      const hit = node.nodeValue.slice(idx, idx + search.length);
      const after = node.nodeValue.slice(idx + search.length);
      const frag = document.createDocumentFragment();
      if (before) frag.appendChild(document.createTextNode(before));
      const mark = document.createElement('mark');
      mark.className = 'anno-quote-hl';
      mark.dataset.annoId = annoId;
      mark.textContent = hit;
      frag.appendChild(mark);
      if (after) frag.appendChild(document.createTextNode(after));
      node.parentNode.replaceChild(frag, node);
      return true;
    }
  }
  return false;
}

function findBlockForAnnotation(mdBody, anno) {
  if (anno.blockId) {
    const exact = mdBody.querySelector(`.md-block[data-block-id="${CSS.escape(anno.blockId)}"]`);
    if (exact) return exact;
  }
  const blocks = Array.from(mdBody.querySelectorAll('.md-block'));
  if (blocks.length === 0) return null;
  if (anno.lineStart) {
    let best = blocks[0];
    let bestDist = Infinity;
    for (const blk of blocks) {
      const s = Number(blk.dataset.lineStart || 0);
      const e = Number(blk.dataset.lineEnd || s);
      if (anno.lineStart >= s && anno.lineStart <= e) return blk;
      const dist = Math.min(Math.abs(anno.lineStart - s), Math.abs(anno.lineStart - e));
      if (dist < bestDist) {
        bestDist = dist;
        best = blk;
      }
    }
    return best;
  }
  return blocks[0];
}

function mountMarkdownAnnotations(tab, body) {
  const mdBody = body.querySelector('.md-body');
  if (!mdBody) return;

  const list = getTabAnnotations(tab);
  const byBlock = new Map();
  for (const anno of list) {
    const blk = findBlockForAnnotation(mdBody, anno);
    if (!blk) continue;
    const bid = blk.dataset.blockId;
    if (!byBlock.has(bid)) byBlock.set(bid, { blk, items: [] });
    byBlock.get(bid).items.push(anno);
  }

  for (const { blk, items } of byBlock.values()) {
    blk.classList.add('has-anno');
    for (const anno of items) {
      if (anno.quote && anno.targetType === 'md-selection') {
        highlightQuoteInElement(blk, anno.quote, anno.id);
      }
    }
    const stack = document.createElement('div');
    stack.className = 'inline-anno-stack';
    stack.innerHTML = items.map(buildAnnoCardHtml).join('');
    blk.insertAdjacentElement('afterend', stack);
  }

  const ed = state.activeAnnoEditor;
  if (ed && ed.rootPath === tab.rootPath && ed.relPath === tab.relPath) {
    const targetBlk = findBlockForAnnotation(mdBody, ed);
    if (targetBlk) {
      const wrap = document.createElement('div');
      wrap.innerHTML = buildAnnoEditorHtml(ed);
      const editorEl = wrap.firstElementChild;
      const existingStack = targetBlk.nextElementSibling;
      if (existingStack && existingStack.classList.contains('inline-anno-stack')) {
        existingStack.insertAdjacentElement('afterend', editorEl);
      } else {
        targetBlk.insertAdjacentElement('afterend', editorEl);
      }
      bindInlineAnnoEditor(editorEl);
    }
  }
}

function bindInlineAnnoEditor(editorEl) {
  const ta = editorEl.querySelector('#inline-anno-textarea');
  if (!ta) return;
  ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);
  ta.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      saveActiveAnnotation();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      state.activeAnnoEditor = null;
      renderViewer();
    }
  });
}

async function saveActiveAnnotation() {
  const ed = state.activeAnnoEditor;
  const ta = document.getElementById('inline-anno-textarea');
  if (!ed || !ta) return;
  const comment = ta.value.trim();
  if (!comment) {
    showToast('请输入批注内容');
    ta.focus();
    return;
  }
  const res = await fetchApi('/api/annotations/upsert', {
    conversationId: state.conversationId || 'default',
    id: ed.mode === 'edit' ? ed.id : undefined,
    rootPath: ed.rootPath,
    rootName: ed.rootName,
    relPath: ed.relPath,
    targetType: ed.targetType,
    blockId: ed.blockId || '',
    lineStart: ed.lineStart || null,
    lineEnd: ed.lineEnd || ed.lineStart || null,
    quote: ed.quote || '',
    comment,
  });
  if (!res.ok) {
    showToast(`保存批注失败: ${res.error}`);
    return;
  }
  state.annotations = res.annotations || state.annotations;
  state.activeAnnoEditor = null;
  renderViewer();
  showToast('已保存批注');
}

async function deleteAnnotationById(id) {
  const res = await fetchApi('/api/annotations/delete', {
    conversationId: state.conversationId || 'default',
    id,
  });
  if (!res.ok) {
    showToast(`删除批注失败: ${res.error}`);
    return;
  }
  state.annotations = res.annotations || state.annotations.filter((a) => a.id !== id);
  renderViewer();
  showToast('已删除批注');
}

async function clearSentAnnotationsForTab(tab) {
  if (!tab) return;
  const res = await fetchApi('/api/annotations/delete', {
    conversationId: state.conversationId || 'default',
    clearSent: true,
    rootPath: tab.rootPath,
    relPath: tab.relPath,
  });
  if (res.ok) {
    state.annotations = res.annotations || state.annotations;
    renderViewer();
    showToast('已清除已发送批注');
  }
}

async function submitAnnotationsToAgent(annos, tab) {
  if (!tab || !Array.isArray(annos) || annos.length === 0) {
    showToast('暂无待提交批注');
    return;
  }
  const fullPath = `${tab.rootPath}/${tab.relPath}`;
  const header = `以下是我在 File Tree 中对 \`${tab.relPath}\`（完整路径：\`${fullPath}\`）添加的批注反馈（共 ${annos.length} 条）：\n`;
  const items = annos
    .map((a, idx) => {
      const lineStr = a.lineStart
        ? a.lineEnd && a.lineEnd !== a.lineStart
          ? `第 ${a.lineStart}-${a.lineEnd} 行`
          : `第 ${a.lineStart} 行`
        : '文档段落';
      const quotePart = a.quote ? `\n   - 引用原文：\`${a.quote.replace(/\s+/g, ' ').slice(0, 160)}\`` : '';
      return `${idx + 1}. **${lineStr}**${quotePart}\n   - 批注：${a.comment}`;
    })
    .join('\n\n');
  const prompt = `${header}\n${items}\n\n请根据以上批注进行回复或更新。`;

  sendToAgent(prompt);
  const res = await fetchApi('/api/annotations/mark-sent', {
    conversationId: state.conversationId || 'default',
    ids: annos.map((a) => a.id),
  });
  if (res.ok && Array.isArray(res.annotations)) {
    state.annotations = res.annotations;
    renderViewer();
  }
}

let selPopoverTimer = null;

function hideSelectionPopover() {
  if (selPopoverTimer !== null) {
    clearTimeout(selPopoverTimer);
    selPopoverTimer = null;
  }
  const pop = $('selection-popover');
  if (pop) pop.hidden = true;
  state.pendingSelection = null;
}

function showSelectionPopoverAt(rect, selInfo) {
  const pop = $('selection-popover');
  if (!pop) return;
  state.pendingSelection = selInfo;
  pop.hidden = false;
  const popRect = pop.getBoundingClientRect();
  const viewerRect = $('viewer-body')?.getBoundingClientRect();
  const margin = 8;
  const minTop = Math.max(margin, (viewerRect?.top || 0) + 4);
  const maxTop = Math.max(margin, window.innerHeight - popRect.height - margin);
  let top = rect.top - popRect.height - margin;
  if (top < minTop) {
    const below = rect.bottom + margin;
    top = below <= maxTop ? below : minTop;
  }
  top = Math.min(maxTop, Math.max(margin, top));
  const left = Math.min(
    window.innerWidth - popRect.width - margin,
    Math.max(margin, rect.left + rect.width / 2 - popRect.width / 2)
  );
  pop.style.top = `${Math.round(top)}px`;
  pop.style.left = `${Math.round(left)}px`;
}

function nodeToElement(node) {
  if (!node) return null;
  return node.nodeType === 1 ? node : node.parentElement;
}

function isAtStartOfCodeLine(container, offset, lineEl) {
  if (offset !== 0 || !lineEl) return false;
  if (container === lineEl) return true;
  const el = nodeToElement(container);
  if (el?.closest('.line-num')) return true;
  const codeSpan = lineEl.querySelector('.line-code');
  if (!codeSpan) return false;
  if (container === codeSpan) return true;
  try {
    const r = document.createRange();
    r.setStart(codeSpan, 0);
    r.setEnd(container, 0);
    return r.toString().length === 0;
  } catch {
    return false;
  }
}

function getSelectionAnchorRect(range, body) {
  const viewerRect = body?.getBoundingClientRect();
  const rawRects = Array.from(range.getClientRects ? range.getClientRects() : []).filter(
    (r) => r && (r.width > 0 || r.height > 0)
  );
  if (rawRects.length > 0 && viewerRect) {
    const visible = rawRects.filter(
      (r) =>
        r.bottom > viewerRect.top &&
        r.top < viewerRect.bottom &&
        r.right > viewerRect.left &&
        r.left < viewerRect.right
    );
    const list = visible.length > 0 ? visible : rawRects;
    let top = Infinity;
    let left = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const r of list) {
      if (r.top < top) top = r.top;
      if (r.left < left) left = r.left;
      if (r.right > right) right = r.right;
      if (r.bottom > bottom) bottom = r.bottom;
    }
    if (Number.isFinite(top) && Number.isFinite(left)) {
      return { top, left, right, bottom, width: right - left, height: bottom - top };
    }
  }
  const rect = range.getBoundingClientRect();
  if (!rect || (rect.width === 0 && rect.height === 0)) return null;
  return rect;
}

function resolveViewerSelection(tab) {
  if (!tab || tab.editing || !tab.file) return null;
  if (tab.file.kind !== 'markdown' && tab.file.kind !== 'text') return null;

  const body = $('viewer-body');
  if (!body) return null;
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;

  const rawText = sel.toString();
  const trimmed = rawText.trim();
  if (trimmed.length < 1) return null;

  const range = sel.getRangeAt(0);
  const commonEl = nodeToElement(range.commonAncestorContainer);
  const startEl = nodeToElement(range.startContainer);
  const endEl = nodeToElement(range.endContainer);

  const inViewer =
    (commonEl && body.contains(commonEl)) ||
    (startEl && body.contains(startEl)) ||
    (endEl && body.contains(endEl));
  if (!inViewer) return null;

  const ignoredSel = '.inline-anno-stack, .inline-anno-editor, .code-anno-row, .md-code-header, .md-block-anno-btn';
  if (
    commonEl?.closest(ignoredSel) ||
    (startEl?.closest(ignoredSel) && endEl?.closest(ignoredSel))
  ) {
    return null;
  }

  const rect = getSelectionAnchorRect(range, body);
  if (!rect) return null;

  // 1) Markdown 渲染视图
  if (tab.file.kind === 'markdown' && tab.mdMode === 'rendered') {
    const mdBody = body.querySelector('.md-body');
    if (!mdBody) return null;
    let touchesMd =
      (startEl && mdBody.contains(startEl)) || (endEl && mdBody.contains(endEl));
    if (!touchesMd) {
      try {
        touchesMd = range.intersectsNode(mdBody);
      } catch {
        touchesMd = false;
      }
    }
    if (!touchesMd) return null;

    let startBlk = startEl?.closest('.md-block') || null;
    let endBlk = endEl?.closest('.md-block') || null;
    if (!startBlk || !endBlk) {
      const blocks = mdBody.querySelectorAll('.md-block');
      for (const blk of blocks) {
        let hit = false;
        try {
          hit = range.intersectsNode(blk);
        } catch {
          hit = false;
        }
        if (!hit) continue;
        if (!startBlk) startBlk = blk;
        endBlk = blk;
      }
    }
    const anchorBlk = endBlk || startBlk || commonEl?.closest('.md-block') || null;
    const lineStart = Number(startBlk?.dataset.lineStart) || Number(anchorBlk?.dataset.lineStart) || null;
    const lineEnd =
      Number(endBlk?.dataset.lineEnd) ||
      Number(endBlk?.dataset.lineStart) ||
      Number(anchorBlk?.dataset.lineEnd) ||
      lineStart;

    return {
      rect,
      info: {
        targetType: 'md-selection',
        blockId: anchorBlk?.dataset.blockId || '',
        lineStart,
        lineEnd,
        quote: trimmed.slice(0, 260),
        rawText: trimmed,
      },
    };
  }

  // 2) 代码 / 纯文本 / Markdown 源码只读视图
  const codeView = body.querySelector('.code-view');
  if (!codeView) return null;
  let touchesCode =
    (startEl && codeView.contains(startEl)) || (endEl && codeView.contains(endEl));
  if (!touchesCode) {
    try {
      touchesCode = range.intersectsNode(codeView);
    } catch {
      touchesCode = false;
    }
  }
  if (!touchesCode) return null;

  const startLineEl = startEl?.closest('.code-line') || null;
  const endLineEl = endEl?.closest('.code-line') || null;
  let lineStart = startLineEl ? Number(startLineEl.dataset.line) : null;
  let lineEnd = endLineEl ? Number(endLineEl.dataset.line) : null;

  if (
    lineStart &&
    lineEnd &&
    lineEnd > lineStart &&
    isAtStartOfCodeLine(range.endContainer, range.endOffset, endLineEl)
  ) {
    lineEnd -= 1;
  }

  if (!lineStart || !lineEnd) {
    const lines = codeView.querySelectorAll('.code-line');
    for (const lineEl of lines) {
      const codeSpan = lineEl.querySelector('.line-code') || lineEl;
      let hit = false;
      try {
        hit = range.intersectsNode(codeSpan);
      } catch {
        hit = false;
      }
      if (!hit) continue;
      const ln = Number(lineEl.dataset.line);
      if (!ln) continue;
      if (!lineStart) lineStart = ln;
      lineEnd = ln;
    }
  }

  if (lineStart && lineEnd && lineEnd < lineStart) {
    const tmp = lineStart;
    lineStart = lineEnd;
    lineEnd = tmp;
  }

  return {
    rect,
    info: {
      targetType: 'code-lines',
      blockId: '',
      lineStart: lineStart || 1,
      lineEnd: lineEnd || lineStart || 1,
      quote: trimmed.replace(/\s+/g, ' ').slice(0, 260),
      rawText: rawText.replace(/^\r?\n+|\r?\n+$/g, '') || trimmed,
    },
  };
}

async function handleMarkdownFileLink(rawHref, tab) {
  if (!rawHref || !tab) return;
  const res = await fetchApi('/api/resolve-link', {
    href: rawHref,
    currentRootPath: tab.rootPath,
    currentRelPath: tab.relPath,
    conversationId: state.conversationId || 'default',
  });
  if (!res.ok || !res.target) {
    showToast(`链接解析失败: ${res.error || '未知错误'}`);
    return;
  }
  const t = res.target;
  if (t.kind === 'anchor') {
    const el = document.getElementById(t.anchor);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  if (t.kind === 'external') {
    window.open(t.href, '_blank', 'noopener,noreferrer');
    return;
  }
  if (t.kind === 'file') {
    await openFileTab(t.rootPath, t.relPath, {
      rootName: t.rootName,
      jumpLine: t.lineStart || null,
      selStart: t.lineStart || null,
      selEnd: t.lineEnd || t.lineStart || null,
      anchor: t.anchor || '',
      isBrain: Boolean(t.isBrain),
      virtualRoot: Boolean(t.virtualRoot),
    });
    return;
  }
  showToast(t.error || '无法在 File Tree 中打开该链接');
}

function ensureInpageFindDom() {
  const bar = $('inpage-find-bar');
  if (!bar || $('inpage-replace-row')) return;
  const findInput = $('inpage-find-input');
  const countEl = $('inpage-find-count');
  const prevBtn = $('btn-find-prev');
  const nextBtn = $('btn-find-next');
  const closeBtn = $('btn-find-close');
  if (!findInput) return;

  const row1 = document.createElement('div');
  row1.className = 'find-row';

  const toggleBtn = document.createElement('button');
  toggleBtn.id = 'btn-toggle-replace';
  toggleBtn.className = 'icon-btn-xs';
  toggleBtn.hidden = true;
  toggleBtn.title = '展开/收起替换 (Ctrl+H / Cmd+Option+F)';
  toggleBtn.innerHTML = `<svg class="ico ico-sm replace-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>`;

  const caseBtn = document.createElement('button');
  caseBtn.id = 'btn-find-case';
  caseBtn.className = 'opt-pill';
  caseBtn.title = '区分大小写';
  caseBtn.textContent = 'Aa';

  const regexBtn = document.createElement('button');
  regexBtn.id = 'btn-find-regex';
  regexBtn.className = 'opt-pill';
  regexBtn.title = '正则表达式';
  regexBtn.textContent = '.*';

  row1.appendChild(toggleBtn);
  row1.appendChild(findInput);
  row1.appendChild(caseBtn);
  row1.appendChild(regexBtn);
  if (countEl) row1.appendChild(countEl);
  if (prevBtn) row1.appendChild(prevBtn);
  if (nextBtn) row1.appendChild(nextBtn);
  if (closeBtn) row1.appendChild(closeBtn);

  const row2 = document.createElement('div');
  row2.id = 'inpage-replace-row';
  row2.className = 'find-row replace-row';
  row2.hidden = true;
  row2.innerHTML = `
    <span class="replace-spacer" aria-hidden="true"></span>
    <input type="text" id="inpage-replace-input" class="find-input" placeholder="替换为..." autocomplete="off" />
    <button id="btn-replace-one" class="btn btn-xs" title="替换当前匹配项 (Enter)">替换</button>
    <button id="btn-replace-all" class="btn btn-xs" title="替换全部匹配项">全部替换</button>
  `;

  bar.innerHTML = '';
  bar.appendChild(row1);
  bar.appendChild(row2);
}

function getTabScrollTop(tab) {
  if (!tab) return 0;
  if (tab.editing) {
    const ta = $('editor-textarea');
    return ta ? ta.scrollTop : (tab.scrollTop || 0);
  }
  return $('viewer-body')?.scrollTop || 0;
}

function syncInpageFindBarUi(tab) {
  ensureInpageFindDom();
  const findBar = $('inpage-find-bar');
  const findBtnHidden = $('btn-find-in-file')?.hidden;
  if (!tab || !tab.findOpen || findBtnHidden) {
    if (findBar) findBar.hidden = true;
    return;
  }
  if (findBar) findBar.hidden = false;

  const findInput = $('inpage-find-input');
  if (findInput && findInput.value !== (tab.findQuery || '')) {
    findInput.value = tab.findQuery || '';
  }
  const repInput = $('inpage-replace-input');
  if (repInput && repInput.value !== (tab.replaceQuery || '')) {
    repInput.value = tab.replaceQuery || '';
  }

  $('btn-find-case')?.classList.toggle('active', Boolean(tab.findCase));
  $('btn-find-regex')?.classList.toggle('active', Boolean(tab.findRegex));

  const toggleRepBtn = $('btn-toggle-replace');
  const repRow = $('inpage-replace-row');
  if (toggleRepBtn) {
    toggleRepBtn.hidden = !tab.editing;
    toggleRepBtn.classList.toggle('expanded', Boolean(tab.editing && tab.replaceOpen));
  }
  if (repRow) {
    repRow.hidden = !(tab.editing && tab.replaceOpen);
  }
}

function setFindCountLabel(text, isError = false) {
  const el = $('inpage-find-count');
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('is-error', isError);
}

function getLineStartOffsetForScrollTop(text, scrollTop) {
  if (!text || !scrollTop || scrollTop <= 0) return 0;
  const approxLine = Math.max(0, Math.floor((scrollTop - EDITOR_PADDING_TOP_PX) / EDITOR_LINE_HEIGHT_PX));
  if (approxLine === 0) return 0;
  let line = 0;
  let idx = 0;
  while (line < approxLine && idx < text.length) {
    const nl = text.indexOf('\n', idx);
    if (nl === -1) return idx;
    idx = nl + 1;
    line += 1;
  }
  return idx;
}

function scrollEditorToMatch(ta, match) {
  if (!ta || !match) return;
  const text = ta.value || '';
  const before = text.slice(0, match.start);
  const lineIdx = before.split('\n').length - 1;
  const lastNl = before.lastIndexOf('\n');
  const colIdx = lastNl === -1 ? match.start : match.start - lastNl - 1;

  const targetTop = Math.max(
    0,
    lineIdx * EDITOR_LINE_HEIGHT_PX + EDITOR_PADDING_TOP_PX - Math.floor(ta.clientHeight / 2) + Math.floor(EDITOR_LINE_HEIGHT_PX / 2)
  );
  ta.scrollTop = targetTop;

  const shell = $('editor-shell');
  if (shell && !shell.classList.contains('wrap')) {
    const approxCharW = 7.3;
    const targetX = colIdx * approxCharW;
    if (targetX < ta.scrollLeft + 24 || targetX > ta.scrollLeft + ta.clientWidth - 40) {
      ta.scrollLeft = Math.max(0, Math.floor(targetX - ta.clientWidth / 3));
    }
  }
  syncEditorScroll();
}

function syncEditorScroll() {
  const ta = $('editor-textarea');
  const backdrop = $('editor-backdrop');
  const gutter = $('editor-gutter');
  if (!ta) return;
  if (backdrop) {
    backdrop.scrollTop = ta.scrollTop;
    backdrop.scrollLeft = ta.scrollLeft;
  }
  if (gutter) {
    gutter.scrollTop = ta.scrollTop;
  }
}

let lastEditorGutterLineCount = 0;
function updateEditorGutter(text, force = false) {
  const gutter = $('editor-gutter');
  if (!gutter) return;
  const lineCount = text ? text.split('\n').length : 1;
  if (!force && lineCount === lastEditorGutterLineCount) return;
  lastEditorGutterLineCount = lineCount;
  const parts = new Array(lineCount);
  for (let i = 0; i < lineCount; i++) {
    parts[i] = `<div class="editor-gutter-line">${i + 1}</div>`;
  }
  gutter.innerHTML = parts.join('');
}

function updateEditorHighlightAndFind(tab, { scrollToActive = false, forceGutter = false } = {}) {
  const ta = $('editor-textarea');
  const hlEl = $('editor-highlight');
  if (!tab || !ta || !hlEl) return { matches: [], error: null };

  const text = ta.value;
  updateEditorGutter(text, forceGutter);

  let matches = [];
  let error = null;
  if (tab.findOpen && tab.findQuery) {
    const res = computeTextMatches(text, tab.findQuery, {
      caseSensitive: Boolean(tab.findCase),
      regex: Boolean(tab.findRegex),
    });
    matches = res.matches;
    error = res.error;
  }

  let activeIdx = -1;
  if (error) {
    setFindCountLabel(error, true);
  } else if (!tab.findOpen || !tab.findQuery || matches.length === 0) {
    setFindCountLabel('0/0', false);
    if (matches.length === 0) tab.findIdx = 0;
  } else {
    if (tab.findIdx >= matches.length) tab.findIdx = 0;
    if (tab.findIdx < 0) tab.findIdx = matches.length - 1;
    activeIdx = tab.findIdx;
    setFindCountLabel(`${activeIdx + 1}/${matches.length}`, false);
  }

  const lang = tab.file?.language || 'text';
  let html = highlightCodeClient(text, lang);
  if (matches.length > 0) {
    html = injectFindMarksIntoHtml(html, matches, activeIdx, 'editor-find-hit');
  } else if (!(tab.findOpen && tab.findQuery)) {
    // VS Code 风格：选中单行文本时高亮文档中其余相同内容
    const selStart = ta.selectionStart ?? 0;
    const selEnd = ta.selectionEnd ?? 0;
    if (selEnd > selStart) {
      const selText = text.slice(selStart, selEnd);
      if (isValidOccurrenceQuery(selText)) {
        const occ = computeTextMatches(text, selText, {
          caseSensitive: true,
          regex: false,
          maxMatches: 600,
        }).matches;
        if (occ.length >= 2) {
          const otherMatches = occ.filter((m) => !(m.start === selStart && m.end === selEnd));
          if (otherMatches.length > 0) {
            html = injectFindMarksIntoHtml(html, otherMatches, -1, 'editor-occ-hit');
          }
        }
      }
    }
  }
  // 末尾换行补空格，防止 <pre> 忽略最后一行空行导致高度与 <textarea> 错位
  if (text.endsWith('\n') || text.length === 0) {
    html += ' ';
  }
  hlEl.innerHTML = html;

  if (scrollToActive && activeIdx >= 0 && matches[activeIdx]) {
    scrollEditorToMatch(ta, matches[activeIdx]);
  } else {
    syncEditorScroll();
  }

  return { matches, error };
}

function clearReadonlySelectionOccurrences() {
  if (typeof CSS !== 'undefined' && CSS.highlights) {
    CSS.highlights.delete('selection-occurrence');
  }
}

function rangesOverlap(a, b) {
  if (!a || !b) return false;
  try {
    return (
      a.compareBoundaryPoints(Range.END_TO_START, b) < 0 &&
      a.compareBoundaryPoints(Range.START_TO_END, b) > 0
    );
  } catch {
    return false;
  }
}

function collectOccurrenceRangesInRoot(rootEl, needle, excludeRange, rangesOut, maxTotal = 500) {
  if (!rootEl || !needle || rangesOut.length >= maxTotal) return 0;
  const nodes = [];
  let fullText = '';
  const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue) return NodeFilter.FILTER_REJECT;
      const p = node.parentElement;
      if (
        p &&
        p.closest(
          '.line-num, .md-block-anno-btn, .md-code-header, .inline-anno-stack, .inline-anno-editor, .md-mermaid-canvas'
        )
      ) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let n;
  while ((n = walker.nextNode())) {
    const start = fullText.length;
    fullText += n.nodeValue;
    nodes.push({ node: n, start, end: fullText.length });
  }
  if (!fullText || !fullText.includes(needle)) return 0;

  let totalHits = 0;
  let nodeCursor = 0;
  let pos = 0;
  while (pos <= fullText.length) {
    const idx = fullText.indexOf(needle, pos);
    if (idx === -1) break;
    const endIdx = idx + needle.length;
    totalHits += 1;
    pos = endIdx;

    if (rangesOut.length >= maxTotal) continue;

    while (nodeCursor < nodes.length && nodes[nodeCursor].end <= idx) {
      nodeCursor += 1;
    }
    const startRec = nodes[nodeCursor];
    if (!startRec) break;
    let endCursor = nodeCursor;
    while (endCursor < nodes.length && nodes[endCursor].end < endIdx) {
      endCursor += 1;
    }
    const endRec = nodes[endCursor];
    if (!endRec) break;

    const r = document.createRange();
    r.setStart(startRec.node, idx - startRec.start);
    r.setEnd(endRec.node, endIdx - endRec.start);
    if (!rangesOverlap(r, excludeRange)) {
      rangesOut.push(r);
    }
  }
  return totalHits;
}

function updateReadonlySelectionOccurrences() {
  if (typeof CSS === 'undefined' || !CSS.highlights || typeof Highlight === 'undefined') return;
  const tab = getActiveTab();
  if (!tab || tab.editing || (tab.findOpen && tab.findQuery)) {
    clearReadonlySelectionOccurrences();
    return;
  }
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
    clearReadonlySelectionOccurrences();
    return;
  }
  const body = $('viewer-body');
  const selRange = sel.getRangeAt(0);
  const anchorEl =
    selRange.commonAncestorContainer?.nodeType === 1
      ? selRange.commonAncestorContainer
      : selRange.commonAncestorContainer?.parentElement;
  if (!body || !anchorEl || !body.contains(anchorEl)) {
    clearReadonlySelectionOccurrences();
    return;
  }
  if (anchorEl.closest('.inline-anno-editor, .line-num, .md-code-header')) {
    clearReadonlySelectionOccurrences();
    return;
  }

  const selText = sel.toString();
  if (!isValidOccurrenceQuery(selText)) {
    clearReadonlySelectionOccurrences();
    return;
  }

  const ranges = [];
  let totalHits = 0;
  const codeView = body.querySelector('.code-view');
  if (codeView) {
    const lines = codeView.querySelectorAll('.line-code');
    for (const lineEl of lines) {
      totalHits += collectOccurrenceRangesInRoot(lineEl, selText, selRange, ranges, 500);
      if (ranges.length >= 500) break;
    }
  } else {
    const mdBody = body.querySelector('.md-body');
    if (mdBody) {
      totalHits = collectOccurrenceRangesInRoot(mdBody, selText, selRange, ranges, 500);
    }
  }

  if (totalHits >= 2 && ranges.length > 0) {
    CSS.highlights.set('selection-occurrence', new Highlight(...ranges));
  } else {
    clearReadonlySelectionOccurrences();
  }
}

function applyTextareaEditPreservingUndo(ta, start, end, replacement, restoreFocusEl = null) {
  const prevScrollTop = ta.scrollTop;
  const prevScrollLeft = ta.scrollLeft;
  const beforeLen = ta.value.length;
  ta.focus({ preventScroll: true });
  ta.setSelectionRange(start, end);
  let applied = false;
  try {
    applied = document.execCommand('insertText', false, replacement);
  } catch {
    applied = false;
  }
  // 部分 WebView 在替换为空串时 execCommand 可能无效，做长度校验兜底
  const expectedLen = beforeLen - (end - start) + replacement.length;
  if (!applied || ta.value.length !== expectedLen) {
    ta.setRangeText(replacement, start, end, 'end');
  }
  ta.scrollTop = prevScrollTop;
  ta.scrollLeft = prevScrollLeft;
  if (restoreFocusEl && restoreFocusEl !== ta && typeof restoreFocusEl.focus === 'function') {
    restoreFocusEl.focus({ preventScroll: true });
  }
}

function computeReplacementText(matchText, query, replaceQuery, { caseSensitive, regex }) {
  if (!regex) return replaceQuery;
  try {
    const re = new RegExp(query, caseSensitive ? '' : 'i');
    return matchText.replace(re, replaceQuery);
  } catch {
    return replaceQuery;
  }
}

function replaceCurrentInEditor(tab, restoreFocusEl = null) {
  const ta = $('editor-textarea');
  if (!tab || !tab.editing || !ta) return;
  if (!tab.findQuery) {
    showToast('请先输入查找内容');
    $('inpage-find-input')?.focus();
    return;
  }
  const { matches, error } = computeTextMatches(ta.value, tab.findQuery, {
    caseSensitive: Boolean(tab.findCase),
    regex: Boolean(tab.findRegex),
  });
  if (error) {
    showToast(`查找正则语法错误`);
    return;
  }
  if (matches.length === 0) {
    showToast('无匹配项可替换');
    return;
  }
  if (tab.findIdx >= matches.length) tab.findIdx = 0;
  if (tab.findIdx < 0) tab.findIdx = matches.length - 1;
  const cur = matches[tab.findIdx];
  const rep = computeReplacementText(cur.text, tab.findQuery, tab.replaceQuery || '', {
    caseSensitive: Boolean(tab.findCase),
    regex: Boolean(tab.findRegex),
  });

  applyTextareaEditPreservingUndo(ta, cur.start, cur.end, rep, restoreFocusEl);
  tab.draftContent = ta.value;
  tab.dirty = tab.draftContent !== (tab.file?.content || '');
  renderTabs();
  updateEditorHighlightAndFind(tab, { scrollToActive: true });
}

function replaceAllInEditor(tab, restoreFocusEl = null) {
  const ta = $('editor-textarea');
  if (!tab || !tab.editing || !ta) return;
  if (!tab.findQuery) {
    showToast('请先输入查找内容');
    $('inpage-find-input')?.focus();
    return;
  }
  const src = ta.value;
  const { matches, error } = computeTextMatches(src, tab.findQuery, {
    caseSensitive: Boolean(tab.findCase),
    regex: Boolean(tab.findRegex),
  });
  if (error) {
    showToast('查找正则语法错误');
    return;
  }
  if (matches.length === 0) {
    showToast('无匹配项可替换');
    return;
  }

  const repQuery = tab.replaceQuery || '';
  let nextText = '';
  let last = 0;
  for (const m of matches) {
    nextText += src.slice(last, m.start);
    nextText += computeReplacementText(m.text, tab.findQuery, repQuery, {
      caseSensitive: Boolean(tab.findCase),
      regex: Boolean(tab.findRegex),
    });
    last = m.end;
  }
  nextText += src.slice(last);

  applyTextareaEditPreservingUndo(ta, 0, src.length, nextText, restoreFocusEl);
  tab.draftContent = ta.value;
  tab.dirty = tab.draftContent !== (tab.file?.content || '');
  tab.findIdx = 0;
  renderTabs();
  updateEditorHighlightAndFind(tab, { scrollToActive: false });
  showToast(`已替换 ${matches.length} 处`);
}

function applyMarkdownFindHighlights(tab, body) {
  const q = tab.findQuery;
  if (!q) {
    setFindCountLabel('0/0', false);
    return;
  }
  const mdBody = body.querySelector('.md-body');
  if (!mdBody) return;
  const probe = computeTextMatches('x', q, {
    caseSensitive: Boolean(tab.findCase),
    regex: Boolean(tab.findRegex),
  });
  if (probe.error) {
    setFindCountLabel(probe.error, true);
    return;
  }

  const textNodes = [];
  const walker = document.createTreeWalker(mdBody, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue) return NodeFilter.FILTER_REJECT;
      const p = node.parentElement;
      if (!p || p.closest('.md-block-anno-btn, .md-code-header, .inline-anno-stack, .inline-anno-editor, .md-mermaid-canvas')) {
        return NodeFilter.FILTER_REJECT;
      }
      const res = computeTextMatches(node.nodeValue, q, {
        caseSensitive: Boolean(tab.findCase),
        regex: Boolean(tab.findRegex),
      });
      return res.matches.length > 0 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  let n;
  while ((n = walker.nextNode())) textNodes.push(n);

  const hits = [];
  for (const node of textNodes) {
    const raw = node.nodeValue;
    const { matches } = computeTextMatches(raw, q, {
      caseSensitive: Boolean(tab.findCase),
      regex: Boolean(tab.findRegex),
    });
    if (matches.length === 0) continue;
    const frag = document.createDocumentFragment();
    let last = 0;
    for (const m of matches) {
      if (m.start > last) frag.appendChild(document.createTextNode(raw.slice(last, m.start)));
      const mark = document.createElement('mark');
      mark.className = 'md-find-hit';
      mark.textContent = raw.slice(m.start, m.end);
      frag.appendChild(mark);
      hits.push(mark);
      last = m.end;
    }
    if (last < raw.length) frag.appendChild(document.createTextNode(raw.slice(last)));
    node.parentNode.replaceChild(frag, node);
  }

  if (hits.length === 0) {
    setFindCountLabel('0/0', false);
    return;
  }
  if (tab.findIdx >= hits.length) tab.findIdx = 0;
  if (tab.findIdx < 0) tab.findIdx = hits.length - 1;
  const activeHit = hits[tab.findIdx];
  activeHit.classList.add('current');
  activeHit.scrollIntoView({ block: 'center' });
  setFindCountLabel(`${tab.findIdx + 1}/${hits.length}`, false);
}

function renderViewer() {
  hideSelectionPopover();
  clearReadonlySelectionOccurrences();
  const tab = getActiveTab();
  if (!tab) {
    $('viewer-body').innerHTML = '';
    updateAnnotationToolbar(null);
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
  $('btn-wrap-toggle').hidden = !isText || (!tab.editing && isMd && tab.mdMode === 'rendered');
  $('btn-wrap-toggle').classList.toggle('active', tab.wrap);
  $('btn-copy-file').hidden = !isText;
  $('btn-find-in-file').hidden = !isText;

  syncInpageFindBarUi(tab);
  updateLineSelectionBar(tab);
  updateAnnotationToolbar(tab);

  const body = $('viewer-body');
  body.classList.toggle('is-editing', Boolean(tab.editing && isText && !tab.loading && !tab.error));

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

  // Syntax-Highlighted Edit Mode
  if (tab.editing) {
    body.scrollTop = 0;
    body.scrollLeft = 0;
    body.innerHTML = `
      <div class="editor-shell${tab.wrap ? ' wrap' : ''}" id="editor-shell">
        <div class="editor-gutter" id="editor-gutter" aria-hidden="true"></div>
        <div class="editor-stage" id="editor-stage">
          <pre class="editor-backdrop" id="editor-backdrop" aria-hidden="true"><code id="editor-highlight"></code></pre>
          <textarea id="editor-textarea" class="editor-textarea" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off"></textarea>
        </div>
      </div>`;

    const ta = $('editor-textarea');
    ta.value = tab.draftContent;

    const savedScrollTop = Math.max(0, tab.scrollTop || 0);
    const caretPos = getLineStartOffsetForScrollTop(ta.value, savedScrollTop);

    let hlRafId = null;
    const scheduleEditorHighlight = () => {
      if (hlRafId !== null) cancelAnimationFrame(hlRafId);
      hlRafId = requestAnimationFrame(() => {
        hlRafId = null;
        if (getActiveTab()?.key === tab.key && tab.editing) {
          updateEditorHighlightAndFind(tab, { scrollToActive: false });
        }
      });
    };

    let lastOccKey = '';
    const syncEditorSelectionOccurrences = () => {
      if (getActiveTab()?.key !== tab.key || !tab.editing) return;
      if (tab.findOpen && tab.findQuery) {
        lastOccKey = '';
        return;
      }
      const s = ta.selectionStart ?? 0;
      const e = ta.selectionEnd ?? 0;
      const key = e > s ? `${s}:${e}:${ta.value.slice(s, Math.min(e, s + 201))}` : '';
      if (key === lastOccKey) return;
      lastOccKey = key;
      scheduleEditorHighlight();
    };

    ta.addEventListener('input', () => {
      tab.draftContent = ta.value;
      lastOccKey = '';
      const nowDirty = tab.draftContent !== (tab.file.content || '');
      if (nowDirty !== tab.dirty) {
        tab.dirty = nowDirty;
        renderTabs();
      }
      scheduleEditorHighlight();
    });

    ta.addEventListener('select', syncEditorSelectionOccurrences);
    ta.addEventListener('mouseup', syncEditorSelectionOccurrences);
    ta.addEventListener('keyup', syncEditorSelectionOccurrences);
    ta.addEventListener('blur', () => {
      if (lastOccKey) {
        lastOccKey = '';
        scheduleEditorHighlight();
      }
    });
    ta._syncOccurrence = syncEditorSelectionOccurrences;

    ta.addEventListener(
      'scroll',
      () => {
        tab.scrollTop = ta.scrollTop;
        syncEditorScroll();
      },
      { passive: true }
    );

    ta.addEventListener('keydown', (e) => {
      if (isImeKeyEvent(e)) return;
      if (e.key === 'Tab') {
        e.preventDefault();
        const start = ta.selectionStart;
        const end = ta.selectionEnd;
        applyTextareaEditPreservingUndo(ta, start, end, '  ', ta);
        tab.draftContent = ta.value;
        tab.dirty = tab.draftContent !== (tab.file.content || '');
        renderTabs();
        scheduleEditorHighlight();
      }
    });

    updateEditorHighlightAndFind(tab, {
      scrollToActive: Boolean(tab.findOpen && tab.findQuery),
      forceGutter: true,
    });

    // 明确将光标置于当前阅读位置（顶部为 0,0），避免浏览器给 textarea 赋值后 focus 自动滚到文档底部
    if (!(tab.findOpen && tab.findQuery)) {
      ta.setSelectionRange(caretPos, caretPos);
      ta.focus({ preventScroll: true });
      ta.scrollTop = savedScrollTop;
      syncEditorScroll();
      requestAnimationFrame(() => {
        if ($('editor-textarea') === ta) {
          ta.scrollTop = savedScrollTop;
          syncEditorScroll();
        }
      });
    } else {
      ta.setSelectionRange(caretPos, caretPos);
    }
    return;
  }

  const truncHtml = file.truncated
    ? `<div class="truncated-banner">文件较大 (${formatBytes(file.size)})，已安全截断显示前段内容（只读预览）</div>`
    : '';

  if (isMd && tab.mdMode === 'rendered') {
    const html = file.renderedHtml || `<pre class="md-pre">${escapeHtml(file.content || '')}</pre>`;
    const toc = Array.isArray(file.toc) ? file.toc : [];
    const showTocPanel = tab.showToc && toc.length > 0;
    const isNarrow = (body.clientWidth || $('preview-pane')?.clientWidth || 600) < 760;
    const tocHtml = showTocPanel
      ? `<nav class="md-toc-panel"><div class="md-toc-title">文档大纲</div>` +
        toc
          .map(
            (h) =>
              `<a class="md-toc-item" data-toc-id="${escapeHtml(h.id)}" style="padding-left:${6 + (h.level - 1) * 10}px" title="${escapeHtml(h.text)}">${escapeHtml(h.text)}</a>`
          )
          .join('') +
        `</nav>`
      : '';

    const layoutCls = `md-layout${isNarrow ? ' toc-top' : ''}`;
    const innerLayout = isNarrow
      ? `${tocHtml}<div class="md-main-col"><div class="md-body">${html}</div></div>`
      : `<div class="md-main-col"><div class="md-body">${html}</div></div>${tocHtml}`;

    body.innerHTML = `${truncHtml}<div class="${layoutCls}">${innerLayout}</div>`;
    hydrateMarkdownLocalImages(tab, body);
    mountMarkdownAnnotations(tab, body);
    renderMermaidDiagrams(body);
    setupTocScrollSpy(body);

    const findQ = tab.findOpen && tab.findQuery ? tab.findQuery : '';
    if (findQ) {
      applyMarkdownFindHighlights(tab, body);
    }

    if (tab.anchor) {
      const anchorEl = document.getElementById(tab.anchor);
      if (anchorEl) anchorEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      tab.anchor = '';
    } else if (tab.jumpLine) {
      const mdBody = body.querySelector('.md-body');
      const targetBlk = mdBody ? findBlockForAnnotation(mdBody, { lineStart: tab.jumpLine }) : null;
      if (targetBlk) {
        targetBlk.scrollIntoView({ block: 'center' });
        targetBlk.classList.add('anno-flash');
        setTimeout(() => targetBlk.classList.remove('anno-flash'), 1100);
      }
      tab.jumpLine = null;
    } else {
      body.scrollTop = tab.scrollTop || 0;
    }
    return;
  }

  if (tocScrollSpyCleanup) {
    tocScrollSpyCleanup();
    tocScrollSpyCleanup = null;
  }

  // Code / Raw Text Viewer with Line Gutter + Highlight + Find Hits + Inline Review Annotations
  const linesHtml = Array.isArray(file.highlightedLines)
    ? file.highlightedLines
    : String(file.content || '')
        .split('\n')
        .map((line) => escapeHtml(line));
  const findQ = tab.findOpen && tab.findQuery ? tab.findQuery : '';
  const selMin = tab.selStart ? Math.min(tab.selStart, tab.selEnd || tab.selStart) : null;
  const selMax = tab.selStart ? Math.max(tab.selStart, tab.selEnd || tab.selStart) : null;

  const tabAnnos = getTabAnnotations(tab);
  const annosByEndLine = new Map();
  const annotatedLinesSet = new Set();
  for (const a of tabAnnos) {
    const s = a.lineStart || 1;
    const e = a.lineEnd || s;
    for (let k = s; k <= e; k++) annotatedLinesSet.add(k);
    if (!annosByEndLine.has(e)) annosByEndLine.set(e, []);
    annosByEndLine.get(e).push(a);
  }
  const activeEd =
    state.activeAnnoEditor &&
    state.activeAnnoEditor.rootPath === tab.rootPath &&
    state.activeAnnoEditor.relPath === tab.relPath
      ? state.activeAnnoEditor
      : null;
  const editorAfterLine = activeEd ? activeEd.lineEnd || activeEd.lineStart || 1 : null;

  const renderedLines = linesHtml
    .map((lineInner, idx) => {
      const ln = idx + 1;
      const isSel = selMin !== null && ln >= selMin && ln <= selMax;
      const isJump = tab.jumpLine === ln;
      const hasAnno = annotatedLinesSet.has(ln);
      const cls = `code-line${isSel ? ' selected-line' : ''}${isJump ? ' jump-flash' : ''}${hasAnno ? ' has-anno' : ''}`;
      let row = `<div class="${cls}" data-line="${ln}"><span class="line-num" data-ln="${ln}">${ln}</span><span class="line-code">${lineInner || ' '}</span></div>`;
      const lineAnnos = annosByEndLine.get(ln);
      const hasEditorHere = editorAfterLine === ln;
      if (lineAnnos || hasEditorHere) {
        const cardsHtml = lineAnnos ? lineAnnos.map(buildAnnoCardHtml).join('') : '';
        const edHtml = hasEditorHere ? buildAnnoEditorHtml(activeEd) : '';
        row += `<div class="code-anno-row"><div class="inline-anno-stack">${cardsHtml}</div>${edHtml}</div>`;
      }
      return row;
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

  const codeEdEl = body.querySelector('.inline-anno-editor');
  if (codeEdEl) {
    bindInlineAnnoEditor(codeEdEl);
    codeEdEl.scrollIntoView({ block: 'nearest' });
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
    setFindCountLabel('0/0', false);
    return;
  }
  const probe = computeTextMatches('x', q, {
    caseSensitive: Boolean(tab.findCase),
    regex: Boolean(tab.findRegex),
  });
  if (probe.error) {
    setFindCountLabel(probe.error, true);
    return;
  }

  const codeEls = body.querySelectorAll('.line-code');
  const hits = [];

  for (const el of codeEls) {
    const raw = el.textContent || '';
    const { matches } = computeTextMatches(raw, q, {
      caseSensitive: Boolean(tab.findCase),
      regex: Boolean(tab.findRegex),
    });
    if (matches.length === 0) continue;
    let out = '';
    let last = 0;
    for (const m of matches) {
      out += escapeHtml(raw.slice(last, m.start));
      out += `<mark class="find-hit">${escapeHtml(raw.slice(m.start, m.end))}</mark>`;
      last = m.end;
    }
    out += escapeHtml(raw.slice(last));
    el.innerHTML = out;
    el.querySelectorAll('mark.find-hit').forEach((m) => hits.push(m));
  }

  if (hits.length === 0) {
    setFindCountLabel('0/0', false);
    return;
  }
  if (tab.findIdx >= hits.length) tab.findIdx = 0;
  if (tab.findIdx < 0) tab.findIdx = hits.length - 1;
  const activeHit = hits[tab.findIdx];
  activeHit.classList.add('current');
  activeHit.scrollIntoView({ block: 'center' });
  setFindCountLabel(`${tab.findIdx + 1}/${hits.length}`, false);
}

function updateLineSelectionBar(tab) {
  const bar = $('line-selection-bar');
  if (!tab || !tab.selStart || tab.editing || (tab.file?.kind === 'markdown' && tab.mdMode === 'rendered')) {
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
      const cls = `ctx-item${it.danger ? ' danger' : ''}`;
      const dis = it.disabled ? ' disabled' : '';
      return `<button class="${cls}" data-ctx-id="${it.id}"${dis}>${escapeHtml(it.label)}</button>`;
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
    if (!btn || btn.disabled) return;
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
  const submitExtraPath = () =>
    withActionGuard('add-root', $('btn-apply-path'), async () => {
      const val = $('manual-path-input').value.trim();
      if (!val) return;
      const scopeKey =
        state.extraRootsScopeKey || getExtraRootsScopeKey(state.conversationId, state.workspaceUris);
      const currentList = loadExtraRoots(scopeKey);
      const probe = await fetchApi('/api/workspaces', {
        conversationId: state.conversationId,
        workspaceUris: state.workspaceUris,
        extraRoots: [...currentList, val],
      });
      if (!probe.ok) {
        showToast(`添加目录失败: ${probe.error}`);
        return;
      }
      const valNorm = normalizePathComparable(val);
      const prevRootSet = new Set(state.workspaces.map((w) => w.rootPath));
      const addedWs = (probe.workspaces || []).find(
        (w) =>
          w.isExtra &&
          (!prevRootSet.has(w.rootPath) ||
            normalizePathComparable(w.rawInput || '') === valNorm ||
            normalizePathComparable(w.rootPath) === valNorm)
      );
      if (!addedWs) {
        const alreadyNative = (probe.workspaces || []).find(
          (w) => !w.isExtra && normalizePathComparable(w.rootPath) === valNorm
        );
        if (alreadyNative) {
          showToast('该目录已在当前工作区中');
        } else {
          showToast('目录不存在或无法访问，请检查路径');
        }
        return;
      }
      const nextList = currentList.filter(
        (item) => normalizePathComparable(item) !== normalizePathComparable(addedWs.rootPath)
      );
      nextList.push(addedWs.rootPath);
      saveExtraRoots(nextList, scopeKey);
      $('manual-path-input').value = '';
      $('path-input-bar').hidden = true;
      await syncWorkspaces(true);
      showToast(`已挂载目录到当前工作区: ${addedWs.name}`);
    });

  $('btn-apply-path').addEventListener('click', submitExtraPath);
  $('manual-path-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitExtraPath();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      $('path-input-bar').hidden = true;
    }
  });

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
    const convToggle = e.target.closest('.conv-header');
    if (convToggle) {
      state.convContext.expanded = !state.convContext.expanded;
      renderTree();
      return;
    }
    const convSub = e.target.closest('.conv-subtoggle');
    if (convSub) {
      if (convSub.dataset.convSub === 'artifacts') {
        state.convContext.artifactsExpanded = !state.convContext.artifactsExpanded;
      } else if (convSub.dataset.convSub === 'references') {
        state.convContext.referencesExpanded = !state.convContext.referencesExpanded;
      }
      renderTree();
      return;
    }
    const convRow = e.target.closest('.conv-row');
    if (convRow) {
      const lineStart = Number(convRow.dataset.lineStart) || null;
      const lineEnd = Number(convRow.dataset.lineEnd) || lineStart;
      openFileTab(convRow.dataset.root, convRow.dataset.rel, {
        rootName: convRow.dataset.rootName || '',
        jumpLine: lineStart,
        selStart: lineStart,
        selEnd: lineEnd,
        isBrain: convRow.dataset.isBrain === '1',
        virtualRoot: convRow.dataset.virtualRoot === '1',
      });
      return;
    }
    const removeBtn = e.target.closest('.ws-remove-btn');
    if (removeBtn) {
      e.stopPropagation();
      removeExtraRoot(removeBtn.dataset.root, removeBtn.dataset.raw || '', removeBtn.dataset.name || '');
      return;
    }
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
            label: '从当前工作区移除挂载目录',
            danger: true,
            action: () => removeExtraRoot(rootPath, ws.rawInput || '', ws.name || ''),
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
    const unpinBtn = e.target.closest('[data-unpin-key]');
    if (unpinBtn) {
      e.stopPropagation();
      toggleTabPin(unpinBtn.dataset.unpinKey);
      return;
    }
    const closeBtn = e.target.closest('[data-close-key]');
    if (closeBtn) {
      e.stopPropagation();
      closeTab(closeBtn.dataset.closeKey);
      return;
    }
    const tabEl = e.target.closest('.tab-item');
    if (tabEl) {
      const prev = getActiveTab();
      if (prev) prev.scrollTop = getTabScrollTop(prev);
      state.activeTabKey = tabEl.dataset.key;
      renderTabs();
      renderTree();
      renderViewer();
      reloadTabFromDisk(getActiveTab(), { notify: false });
    }
  });
  $('tab-bar').addEventListener('auxclick', (e) => {
    if (e.button !== 1) return;
    const tabEl = e.target.closest('.tab-item');
    if (!tabEl) return;
    const tab = state.tabs.find((t) => t.key === tabEl.dataset.key);
    if (tab?.pinned) {
      showToast('该标签页已固定，请先取消固定');
      return;
    }
    closeTab(tabEl.dataset.key);
  });
  $('tab-bar').addEventListener('contextmenu', (e) => {
    const tabEl = e.target.closest('.tab-item');
    if (!tabEl) return;
    e.preventDefault();
    const key = tabEl.dataset.key;
    const idx = state.tabs.findIndex((t) => t.key === key);
    const tab = state.tabs[idx];
    if (!tab) return;

    const hasPinned = state.tabs.some((t) => t.pinned);
    const otherClosable = state.tabs.filter((t) => t.key !== key && !t.pinned).map((t) => t.key);
    const rightClosable = state.tabs.slice(idx + 1).filter((t) => !t.pinned).map((t) => t.key);
    const allClosable = state.tabs.filter((t) => !t.pinned).map((t) => t.key);

    showContextMenu(e.clientX, e.clientY, [
      {
        id: 'c-pin',
        label: tab.pinned ? '取消固定标签页' : '固定标签页',
        action: () => toggleTabPin(key),
      },
      { sep: true },
      { id: 'c-cur', label: '关闭标签页', action: () => closeTab(key) },
      {
        id: 'c-oth',
        label: '关闭其他标签页',
        disabled: otherClosable.length === 0,
        action: async () => {
          for (const k of otherClosable) await closeTab(k);
        },
      },
      {
        id: 'c-right',
        label: '关闭右侧标签页',
        disabled: rightClosable.length === 0,
        action: async () => {
          for (const k of rightClosable) await closeTab(k);
        },
      },
      {
        id: 'c-all',
        label: hasPinned ? '关闭全部未固定标签页' : '关闭全部标签页',
        danger: true,
        disabled: allClosable.length === 0,
        action: async () => {
          for (const k of allClosable) await closeTab(k);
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
    tab.tocInitialized = true;
    renderViewer();
  });
  $('btn-anno-drawer').addEventListener('click', () => {
    state.annoDrawerOpen = !state.annoDrawerOpen;
    updateAnnotationToolbar(getActiveTab());
  });
  $('btn-anno-drawer-close').addEventListener('click', () => {
    state.annoDrawerOpen = false;
    updateAnnotationToolbar(getActiveTab());
  });
  $('btn-submit-annos').addEventListener('click', () => {
    const tab = getActiveTab();
    const pending = getTabAnnotations(tab).filter((a) => a.status !== 'sent');
    submitAnnotationsToAgent(pending, tab);
  });
  $('btn-anno-submit-all').addEventListener('click', () => {
    const tab = getActiveTab();
    const pending = getTabAnnotations(tab).filter((a) => a.status !== 'sent');
    submitAnnotationsToAgent(pending, tab);
  });
  $('btn-anno-clear-sent').addEventListener('click', () => {
    clearSentAnnotationsForTab(getActiveTab());
  });
  $('anno-drawer-list').addEventListener('click', (e) => {
    const tab = getActiveTab();
    if (!tab) return;
    const actBtn = e.target.closest('[data-anno-act]');
    if (actBtn) {
      e.stopPropagation();
      const id = actBtn.dataset.annoId;
      const anno = state.annotations.find((a) => a.id === id);
      if (!anno) return;
      if (actBtn.dataset.annoAct === 'delete') deleteAnnotationById(id);
      else if (actBtn.dataset.annoAct === 'send') submitAnnotationsToAgent([anno], tab);
      return;
    }
    const item = e.target.closest('[data-jump-anno-id]');
    if (!item) return;
    const anno = state.annotations.find((a) => a.id === item.dataset.jumpAnnoId);
    if (!anno) return;
    const body = $('viewer-body');
    const card = body.querySelector(`.inline-anno-card[data-anno-card-id="${CSS.escape(anno.id)}"]`);
    if (card) {
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const blk = card.closest('.inline-anno-stack')?.previousElementSibling;
      if (blk && blk.classList.contains('md-block')) {
        blk.classList.add('anno-flash');
        setTimeout(() => blk.classList.remove('anno-flash'), 1100);
      }
    } else if (anno.lineStart) {
      tab.jumpLine = anno.lineStart;
      renderViewer();
    }
  });
  $('btn-edit-toggle').addEventListener('click', () => {
    const tab = getActiveTab();
    if (!tab || !tab.file?.editable) return;
    tab.scrollTop = getTabScrollTop(tab);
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
    if (tab.editing) {
      $('btn-wrap-toggle')?.classList.toggle('active', tab.wrap);
      $('editor-shell')?.classList.toggle('wrap', tab.wrap);
      syncEditorScroll();
    } else {
      renderViewer();
    }
  });
  $('btn-copy-file').addEventListener('click', async () => {
    const tab = getActiveTab();
    if (!tab || !tab.file) return;
    const text = tab.editing ? tab.draftContent : (tab.file.content ?? '');
    const res = await fetchApi('/api/copy', { text });
    if (res.ok) {
      const lineCount = text ? text.split(/\r?\n/).length : 0;
      showToast(`已复制全文（${lineCount} 行）`);
    } else {
      showToast(`复制失败: ${res.error || '未知错误'}`);
    }
  });
  const openInpageFindForTab = (tab, { openReplace = false, focusReplace = false } = {}) => {
    if (!tab) return;
    ensureInpageFindDom();
    if (tab.editing) {
      const ta = $('editor-textarea');
      if (ta && ta.selectionStart !== ta.selectionEnd) {
        const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
        if (sel && !sel.includes('\n') && sel.length <= 120) {
          tab.findQuery = sel;
          tab.findIdx = 0;
        }
      }
      if (openReplace) tab.replaceOpen = true;
    }
    tab.findOpen = true;
    syncInpageFindBarUi(tab);
    if (tab.editing) {
      updateEditorHighlightAndFind(tab, { scrollToActive: Boolean(tab.findQuery) });
    } else {
      renderViewer();
    }
    if (focusReplace && tab.editing && tab.replaceOpen && tab.findQuery) {
      const repInput = $('inpage-replace-input');
      repInput?.focus();
      repInput?.select();
    } else {
      const findInput = $('inpage-find-input');
      findInput?.focus();
      findInput?.select();
    }
  };

  $('btn-find-in-file').addEventListener('click', () => {
    const tab = getActiveTab();
    if (!tab) return;
    if (tab.findOpen) {
      tab.findOpen = false;
      syncInpageFindBarUi(tab);
      if (tab.editing) {
        updateEditorHighlightAndFind(tab, { scrollToActive: false });
        $('editor-textarea')?.focus({ preventScroll: true });
      } else {
        renderViewer();
      }
    } else {
      openInpageFindForTab(tab, { openReplace: Boolean(tab.editing), focusReplace: false });
    }
  });
  $('btn-locate-in-tree').addEventListener('click', () => locateTabInTree(getActiveTab(), { silent: false }));
  $('btn-open-external').addEventListener('click', () => openTabExternal(getActiveTab()));
  $('btn-ask-agent').addEventListener('click', () => askAgentForTab(getActiveTab()));

  // In-page find & replace controls
  ensureInpageFindDom();
  const refreshFindResults = (tab, { scrollToActive = true } = {}) => {
    if (!tab) return;
    syncInpageFindBarUi(tab);
    if (tab.editing) {
      updateEditorHighlightAndFind(tab, { scrollToActive });
    } else {
      renderViewer();
    }
  };
  const closeInpageFind = (tab) => {
    if (!tab) return;
    tab.findOpen = false;
    syncInpageFindBarUi(tab);
    if (tab.editing) {
      updateEditorHighlightAndFind(tab, { scrollToActive: false });
      $('editor-textarea')?.focus({ preventScroll: true });
    } else {
      renderViewer();
    }
  };

  $('btn-toggle-replace')?.addEventListener('click', () => {
    const tab = getActiveTab();
    if (!tab || !tab.editing) return;
    tab.replaceOpen = !tab.replaceOpen;
    syncInpageFindBarUi(tab);
    if (tab.replaceOpen) $('inpage-replace-input')?.focus();
  });
  $('btn-find-case')?.addEventListener('click', () => {
    const tab = getActiveTab();
    if (!tab) return;
    tab.findCase = !tab.findCase;
    tab.findIdx = 0;
    refreshFindResults(tab, { scrollToActive: true });
  });
  $('btn-find-regex')?.addEventListener('click', () => {
    const tab = getActiveTab();
    if (!tab) return;
    tab.findRegex = !tab.findRegex;
    tab.findIdx = 0;
    refreshFindResults(tab, { scrollToActive: true });
  });
  $('inpage-find-input')?.addEventListener('input', () => {
    const tab = getActiveTab();
    if (!tab) return;
    tab.findQuery = $('inpage-find-input').value;
    tab.findIdx = 0;
    refreshFindResults(tab, { scrollToActive: true });
  });
  $('inpage-find-input')?.addEventListener('keydown', (e) => {
    if (isImeKeyEvent(e)) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      const tab = getActiveTab();
      if (!tab) return;
      tab.findIdx += e.shiftKey ? -1 : 1;
      refreshFindResults(tab, { scrollToActive: true });
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeInpageFind(getActiveTab());
    }
  });
  $('inpage-replace-input')?.addEventListener('input', () => {
    const tab = getActiveTab();
    if (!tab) return;
    tab.replaceQuery = $('inpage-replace-input').value;
  });
  $('inpage-replace-input')?.addEventListener('keydown', (e) => {
    if (isImeKeyEvent(e)) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      replaceCurrentInEditor(getActiveTab(), $('inpage-replace-input'));
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeInpageFind(getActiveTab());
    }
  });
  $('btn-replace-one')?.addEventListener('click', () => {
    replaceCurrentInEditor(getActiveTab(), $('inpage-replace-input'));
  });
  $('btn-replace-all')?.addEventListener('click', () => {
    replaceAllInEditor(getActiveTab(), $('inpage-replace-input'));
  });
  $('btn-find-prev')?.addEventListener('click', () => {
    const tab = getActiveTab();
    if (!tab) return;
    tab.findIdx -= 1;
    refreshFindResults(tab, { scrollToActive: true });
  });
  $('btn-find-next')?.addEventListener('click', () => {
    const tab = getActiveTab();
    if (!tab) return;
    tab.findIdx += 1;
    refreshFindResults(tab, { scrollToActive: true });
  });
  $('btn-find-close')?.addEventListener('click', () => {
    closeInpageFind(getActiveTab());
  });

  // Viewer body interactions: line gutter, MD copy/mermaid/TOC, link takeover, inline annotations
  $('viewer-body').addEventListener('click', (e) => {
    const tab = getActiveTab();
    if (!tab) return;

    const editorAct = e.target.closest('[data-anno-editor-act]');
    if (editorAct) {
      if (editorAct.dataset.annoEditorAct === 'save') {
        saveActiveAnnotation();
      } else {
        state.activeAnnoEditor = null;
        renderViewer();
      }
      return;
    }

    const annoAct = e.target.closest('[data-anno-act]');
    if (annoAct) {
      const id = annoAct.dataset.annoId;
      const anno = state.annotations.find((a) => a.id === id);
      if (!anno) return;
      if (annoAct.dataset.annoAct === 'delete') {
        deleteAnnotationById(id);
      } else if (annoAct.dataset.annoAct === 'send') {
        submitAnnotationsToAgent([anno], tab);
      } else if (annoAct.dataset.annoAct === 'edit') {
        state.activeAnnoEditor = {
          mode: 'edit',
          id: anno.id,
          rootPath: anno.rootPath,
          rootName: anno.rootName || tab.rootName,
          relPath: anno.relPath,
          targetType: anno.targetType,
          blockId: anno.blockId,
          lineStart: anno.lineStart,
          lineEnd: anno.lineEnd,
          quote: anno.quote,
          comment: anno.comment,
        };
        renderViewer();
      }
      return;
    }

    const blockAnnoBtn = e.target.closest('.md-block-anno-btn');
    if (blockAnnoBtn) {
      const blk = blockAnnoBtn.closest('.md-block');
      if (!blk) return;
      const clone = blk.cloneNode(true);
      clone.querySelectorAll('.md-block-anno-btn, .md-code-header').forEach((el) => el.remove());
      const quote = (clone.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 140);
      state.activeAnnoEditor = {
        mode: 'create',
        rootPath: tab.rootPath,
        rootName: tab.rootName,
        relPath: tab.relPath,
        targetType: 'md-block',
        blockId: blk.dataset.blockId || '',
        lineStart: Number(blk.dataset.lineStart) || null,
        lineEnd: Number(blk.dataset.lineEnd) || Number(blk.dataset.lineStart) || null,
        quote,
        comment: '',
      };
      renderViewer();
      return;
    }

    const quoteHl = e.target.closest('mark.anno-quote-hl');
    if (quoteHl) {
      const card = $('viewer-body').querySelector(
        `.inline-anno-card[data-anno-card-id="${CSS.escape(quoteHl.dataset.annoId || '')}"]`
      );
      card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    const mmdZoomBtn = e.target.closest('.md-mermaid-zoom');
    if (mmdZoomBtn) {
      openMermaidLightbox(mmdZoomBtn.dataset.mermaidZoom);
      return;
    }

    const mmdCanvas = e.target.closest('.md-mermaid-canvas');
    if (mmdCanvas && mmdCanvas.querySelector('svg')) {
      const selText = window.getSelection()?.toString()?.trim();
      if (!selText) {
        openMermaidLightbox(mmdCanvas.id);
        return;
      }
    }

    const mmdToggle = e.target.closest('.md-mermaid-toggle');
    if (mmdToggle) {
      const id = mmdToggle.dataset.mermaidToggle;
      const canvas = document.getElementById(id);
      const srcPre = $('viewer-body').querySelector(`.md-mermaid-source[data-mermaid-src-for="${CSS.escape(id)}"]`);
      if (canvas && srcPre) {
        const showSrc = srcPre.hidden;
        srcPre.hidden = !showSrc;
        canvas.hidden = showSrc;
        mmdToggle.textContent = showSrc ? '图表' : '源码';
      }
      return;
    }

    const filePill = e.target.closest('a.md-file-pill[data-file-href]');
    if (filePill) {
      e.preventDefault();
      handleMarkdownFileLink(filePill.getAttribute('data-file-href'), tab);
      return;
    }

    const anchorLink = e.target.closest('a.md-anchor-link[data-anchor]');
    if (anchorLink) {
      e.preventDefault();
      const target = document.getElementById(anchorLink.getAttribute('data-anchor'));
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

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
        fetchApi('/api/copy', { text: codeEl.textContent || '' }).then(() => {
          copyBtn.textContent = '已复制';
          setTimeout(() => {
            if (copyBtn.isConnected) copyBtn.textContent = '复制';
          }, 1200);
          showToast('已复制代码块');
        });
      }
      return;
    }

    const tocItem = e.target.closest('.md-toc-item');
    if (tocItem) {
      const target = document.getElementById(tocItem.dataset.tocId);
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });

  // Text-selection popover for inline annotations, Ask Agent & Copy (Markdown & Code preview)
  let viewerSelecting = false;
  const scheduleSelectionPopoverCheck = () => {
    if (selPopoverTimer !== null) {
      clearTimeout(selPopoverTimer);
      selPopoverTimer = null;
    }
    selPopoverTimer = setTimeout(() => {
      selPopoverTimer = null;
      const tab = getActiveTab();
      const resolved = resolveViewerSelection(tab);
      if (!resolved) {
        hideSelectionPopover();
        return;
      }
      showSelectionPopoverAt(resolved.rect, resolved.info);
    }, 10);
  };

  $('viewer-body').addEventListener('mousedown', (e) => {
    if (e.button === 0) viewerSelecting = true;
  });

  document.addEventListener('mouseup', (e) => {
    if (e.target.closest('#selection-popover')) {
      viewerSelecting = false;
      return;
    }
    const wasSelecting = viewerSelecting;
    viewerSelecting = false;
    if (!wasSelecting && !$('viewer-body').contains(e.target)) return;
    scheduleSelectionPopoverCheck();
  });

  document.addEventListener('keyup', (e) => {
    if (!e.shiftKey && e.key !== 'Shift') return;
    const tab = getActiveTab();
    if (!tab || tab.editing) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) {
      if (!$('selection-popover').hidden) hideSelectionPopover();
      return;
    }
    const anchorEl = nodeToElement(sel.anchorNode);
    if (anchorEl && $('viewer-body').contains(anchorEl)) {
      scheduleSelectionPopoverCheck();
    }
  });

  $('viewer-body').addEventListener('scroll', () => {
    const tab = getActiveTab();
    if (tab && !tab.editing) tab.scrollTop = $('viewer-body').scrollTop;
    if (!$('selection-popover').hidden || selPopoverTimer !== null) hideSelectionPopover();
  }, { passive: true });

  document.addEventListener('mousedown', (e) => {
    if (!e.target.closest('#selection-popover')) {
      hideSelectionPopover();
    }
  });

  $('btn-sel-annotate').addEventListener('click', () => {
    const tab = getActiveTab();
    const sel = state.pendingSelection;
    if (!tab || !sel) return;
    hideSelectionPopover();
    window.getSelection()?.removeAllRanges();
    state.activeAnnoEditor = {
      mode: 'create',
      rootPath: tab.rootPath,
      rootName: tab.rootName,
      relPath: tab.relPath,
      targetType: sel.targetType || 'md-selection',
      blockId: sel.blockId || '',
      lineStart: sel.lineStart,
      lineEnd: sel.lineEnd,
      quote: sel.quote,
      comment: '',
    };
    renderViewer();
  });

  $('btn-sel-ask').addEventListener('click', () => {
    const tab = getActiveTab();
    const sel = state.pendingSelection;
    if (!tab || !sel) return;
    hideSelectionPopover();
    const fullPath = `${tab.rootPath}/${tab.relPath}`;
    const lineRef = sel.lineStart ? `#L${sel.lineStart}${sel.lineEnd && sel.lineEnd !== sel.lineStart ? `-L${sel.lineEnd}` : ''}` : '';
    if (sel.targetType === 'code-lines') {
      const lang = tab.file?.language || '';
      const snippet = (sel.rawText || sel.quote).slice(0, 4000);
      sendToAgent(`关于 \`${tab.relPath}${lineRef}\`（完整路径：\`${fullPath}\`）中的这段代码：\n\`\`\`${lang}\n${snippet}\n\`\`\`\n\n请帮我解释或优化。`);
    } else {
      const snippet = (sel.rawText || sel.quote).slice(0, 2000).replace(/\r?\n/g, '\n> ');
      sendToAgent(`关于 \`${tab.relPath}${lineRef}\`（完整路径：\`${fullPath}\`）中的这段内容：\n> ${snippet}\n\n请帮我解释或优化。`);
    }
  });

  $('btn-sel-copy').addEventListener('click', () => {
    const sel = state.pendingSelection;
    if (!sel) return;
    hideSelectionPopover();
    fetchApi('/api/copy', { text: sel.rawText || sel.quote }).then(() => showToast('已复制选中文本'));
  });

  $('btn-annotate-line-ref').addEventListener('click', () => {
    const tab = getActiveTab();
    if (!tab || !tab.selStart) return;
    const a = Math.min(tab.selStart, tab.selEnd || tab.selStart);
    const b = Math.max(tab.selStart, tab.selEnd || tab.selStart);
    const lines = String(tab.file?.content || '').split(/\r?\n/).slice(a - 1, b);
    const quote = lines.join(' ').replace(/\s+/g, ' ').trim().slice(0, 180);
    state.activeAnnoEditor = {
      mode: 'create',
      rootPath: tab.rootPath,
      rootName: tab.rootName,
      relPath: tab.relPath,
      targetType: 'code-lines',
      blockId: '',
      lineStart: a,
      lineEnd: b,
      quote,
      comment: '',
    };
    renderViewer();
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
    const tag = document.activeElement?.tagName;
    const inEditable =
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      Boolean(document.activeElement?.isContentEditable);

    if (meta && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a' && !inEditable) {
      const body = $('viewer-body');
      const target = body?.querySelector('.md-body') || body?.querySelector('.code-view');
      if (target) {
        e.preventDefault();
        const range = document.createRange();
        range.selectNodeContents(target);
        const sel = window.getSelection();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(range);
        }
        return;
      }
    }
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
        if (tab.pinned) {
          showToast('当前标签页已固定，右键或点击图钉可取消固定');
        } else {
          closeTab(tab.key);
        }
      }
    } else if ((meta && e.altKey && e.key.toLowerCase() === 'f') || (e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'h')) {
      const tab = getActiveTab();
      if (tab && tab.editing && !($('btn-find-in-file').hidden)) {
        e.preventDefault();
        openInpageFindForTab(tab, { openReplace: true, focusReplace: true });
      }
    } else if (meta && e.key.toLowerCase() === 'f') {
      const tab = getActiveTab();
      if (tab && !($('btn-find-in-file').hidden)) {
        e.preventDefault();
        openInpageFindForTab(tab, { openReplace: Boolean(tab.editing), focusReplace: false });
      }
    } else if (e.key === 'Escape') {
      if (isImeKeyEvent(e)) return;
      if ($('mermaid-modal') && !$('mermaid-modal').hidden) {
        closeMermaidLightbox();
        return;
      }
      const tab = getActiveTab();
      if (tab?.findOpen) {
        closeInpageFind(tab);
        return;
      }
      hideContextMenu();
      hideSelectionPopover();
      if (state.activeAnnoEditor) {
        state.activeAnnoEditor = null;
        renderViewer();
      }
    }
  });

  let selOccTimer = null;
  document.addEventListener('selectionchange', () => {
    const tab = getActiveTab();
    if (!tab) return;
    if (tab.editing) {
      const ta = $('editor-textarea');
      if (ta && document.activeElement === ta && typeof ta._syncOccurrence === 'function') {
        ta._syncOccurrence();
      }
      return;
    }
    clearTimeout(selOccTimer);
    selOccTimer = setTimeout(() => {
      updateReadonlySelectionOccurrences();
    }, 60);
  });

  document.addEventListener(
    'compositionstart',
    () => {
      imeComposing = true;
    },
    true
  );
  document.addEventListener(
    'compositionend',
    () => {
      imeComposing = false;
      lastCompositionEndAt = performance.now();
    },
    true
  );
}

// ---------------------------------------------------------------------------
// Mermaid Zoom & Pan Lightbox
// ---------------------------------------------------------------------------
const mmdLightbox = {
  scale: 1,
  tx: 0,
  ty: 0,
  dragging: false,
  startX: 0,
  startY: 0,
  originTx: 0,
  originTy: 0,
  initialized: false,
};

function applyMermaidTransform() {
  const vp = $('mermaid-modal-viewport');
  if (vp) {
    vp.style.transform = `translate(${mmdLightbox.tx}px, ${mmdLightbox.ty}px) scale(${mmdLightbox.scale})`;
  }
  const lbl = $('mmd-zoom-label');
  if (lbl) lbl.textContent = `${Math.round(mmdLightbox.scale * 100)}%`;
}

function setMermaidScale(nextScale) {
  mmdLightbox.scale = Math.min(4, Math.max(0.25, Math.round(nextScale * 100) / 100));
  applyMermaidTransform();
}

function resetMermaidLightboxTransform() {
  mmdLightbox.scale = 1;
  mmdLightbox.tx = 0;
  mmdLightbox.ty = 0;
  applyMermaidTransform();
}

function closeMermaidLightbox() {
  const modal = $('mermaid-modal');
  if (modal) modal.hidden = true;
  const vp = $('mermaid-modal-viewport');
  if (vp) vp.innerHTML = '';
}

function ensureMermaidLightboxEvents() {
  if (mmdLightbox.initialized) return;
  mmdLightbox.initialized = true;

  const modal = $('mermaid-modal');
  const stage = $('mermaid-modal-stage');
  if (!modal || !stage) return;

  $('btn-mmd-zoom-in')?.addEventListener('click', () => setMermaidScale(mmdLightbox.scale + 0.25));
  $('btn-mmd-zoom-out')?.addEventListener('click', () => setMermaidScale(mmdLightbox.scale - 0.25));
  $('btn-mmd-zoom-reset')?.addEventListener('click', resetMermaidLightboxTransform);
  $('btn-mmd-close')?.addEventListener('click', closeMermaidLightbox);

  stage.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.15 : -0.15;
      setMermaidScale(mmdLightbox.scale + delta);
    },
    { passive: false }
  );

  stage.addEventListener('dblclick', (e) => {
    if (e.target === stage) {
      closeMermaidLightbox();
    } else {
      resetMermaidLightboxTransform();
    }
  });

  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (e.target === stage) {
      closeMermaidLightbox();
      return;
    }
    mmdLightbox.dragging = true;
    mmdLightbox.startX = e.clientX;
    mmdLightbox.startY = e.clientY;
    mmdLightbox.originTx = mmdLightbox.tx;
    mmdLightbox.originTy = mmdLightbox.ty;
    stage.classList.add('dragging');
    stage.setPointerCapture?.(e.pointerId);
  });

  stage.addEventListener('pointermove', (e) => {
    if (!mmdLightbox.dragging) return;
    mmdLightbox.tx = mmdLightbox.originTx + (e.clientX - mmdLightbox.startX);
    mmdLightbox.ty = mmdLightbox.originTy + (e.clientY - mmdLightbox.startY);
    applyMermaidTransform();
  });

  const endDrag = () => {
    if (!mmdLightbox.dragging) return;
    mmdLightbox.dragging = false;
    stage.classList.remove('dragging');
  };
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);
}

function openMermaidLightbox(canvasId) {
  const canvas = document.getElementById(canvasId);
  const svg = canvas?.querySelector('svg');
  const modal = $('mermaid-modal');
  const vp = $('mermaid-modal-viewport');
  if (!svg || !modal || !vp) return;

  ensureMermaidLightboxEvents();
  const clone = svg.cloneNode(true);
  // Let SVG scale cleanly at natural viewBox/width inside lightbox
  const vb = clone.getAttribute('viewBox');
  if (vb) {
    const parts = vb.split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts[2] > 0) {
      clone.style.width = `${Math.max(parts[2], 520)}px`;
      clone.style.maxWidth = 'none';
    }
  }
  vp.innerHTML = '';
  vp.appendChild(clone);
  modal.hidden = false;

  // Auto-fit initial scale so huge diagrams start cleanly inside viewport
  resetMermaidLightboxTransform();
  requestAnimationFrame(() => {
    const stage = $('mermaid-modal-stage');
    if (!stage) return;
    const stageRect = stage.getBoundingClientRect();
    const vpRect = vp.getBoundingClientRect();
    if (vpRect.width > 0 && vpRect.height > 0) {
      const fitW = (stageRect.width - 48) / vpRect.width;
      const fitH = (stageRect.height - 48) / vpRect.height;
      const initial = Math.min(1.35, Math.max(0.4, Math.min(fitW, fitH)));
      setMermaidScale(initial);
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

async function checkWorkspaceChanges() {
  if (document.visibilityState !== 'visible') return;
  try {
    const convId = getCurrentConversationId();
    const live = await fetchLiveSidecarUris(1000);
    let uris = null;
    if (live.ok) {
      if (live.uris.length > 0 || state.hasLiveSidecarUris) {
        uris = live.uris;
      }
    }
    if (uris === null && convId !== state.conversationId) {
      await syncWorkspaces(true);
      return;
    }
    if (uris !== null) {
      const scopeKey = getExtraRootsScopeKey(convId, uris);
      const extras = loadExtraRoots(scopeKey);
      const sig = `${convId}::${uris.map(normalizePathComparable).sort().join('|')}::${extras.join('|')}`;
      if (sig !== state.lastWorkspaceSig) {
        state.hasLiveSidecarUris = true;
        state.liveWorkspaceUris = uris;
        await syncWorkspaces(true);
      }
    }
  } catch {}
}

async function locateTabInTree(tab, { silent = false } = {}) {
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
    $('tree-container').hidden = false;
    $('tree-empty').hidden = true;
  }
  if (tab.isBrain || tab.virtualRoot) {
    state.convContext.expanded = true;
    if (tab.isBrain) state.convContext.artifactsExpanded = true;
    else state.convContext.referencesExpanded = true;
    renderTree();
    const convRows = $('tree-container').querySelectorAll('.conv-row');
    for (const r of convRows) {
      if (r.dataset.root === tab.rootPath && r.dataset.rel === tab.relPath) {
        r.scrollIntoView({ block: 'center' });
        r.classList.add('locate-flash');
        setTimeout(() => r.classList.remove('locate-flash'), 900);
        return;
      }
    }
    if (!silent) showToast('该文件来自本次对话引用，不在工作区目录树中');
    return;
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
  } else if (!silent) {
    showToast('当前文件被筛选条件隐藏，请关闭仅看变更或显示忽略目录后重试');
  }
}

let pendingOpenReqBusy = false;
let lastHandledOpenReqId = '';

async function checkPendingOpenRequest() {
  if (pendingOpenReqBusy) return;
  pendingOpenReqBusy = true;
  try {
    const res = await fetchApi('/api/consume-open-request', {
      conversationId: state.conversationId,
    });
    if (!res.ok || !res.request) return;
    const req = res.request;
    if (req.id && req.id === lastHandledOpenReqId) return;
    if (req.id) lastHandledOpenReqId = req.id;

    if (req.kind !== 'file') {
      if (req.error) showToast(req.error);
      return;
    }

    await openFileTab(req.rootPath, req.relPath, {
      rootName: req.rootName,
      isBrain: Boolean(req.isBrain),
      virtualRoot: Boolean(req.virtualRoot),
      forceReload: true,
    });
    const tab = getActiveTab();
    if (tab && req.locateInTree && !req.virtualRoot) {
      await locateTabInTree(tab, { silent: true });
    }
    showToast(`已从 Git Tree 打开 ${req.relPath}`);
  } catch {
    // 轮询期间忽略瞬时网络异常
  } finally {
    pendingOpenReqBusy = false;
  }
}

async function init() {
  migrateLegacyExtraRoots();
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
    await checkPendingOpenRequest();
  } catch (err) {
    $('header-title').textContent = 'File Tree';
    showToast(`初始化失败: ${err?.message || err}`);
  }

  const s = getSidecar();
  if (s && typeof s.onWorkspaceChange === 'function') {
    s.onWorkspaceChange((nextUris) => {
      if (Array.isArray(nextUris)) {
        state.hasLiveSidecarUris = true;
        state.liveWorkspaceUris = Array.from(
          new Set(nextUris.filter((u) => typeof u === 'string' && u.trim()))
        );
      }
      syncWorkspaces(true);
    });
  }

  window.addEventListener('focus', async () => {
    await syncWorkspaces(false);
    await checkPendingOpenRequest();
  });
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible') {
      await syncWorkspaces(false);
      await checkPendingOpenRequest();
    }
  });

  // Fast lightweight watcher for cross-plugin open requests (e.g. Git Tree -> File Tree)
  setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    checkPendingOpenRequest();
  }, 1000);

  // Live workspace change watcher + disk sync for active text/markdown preview
  setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    checkWorkspaceChanges();
    if (state.activeAnnoEditor || state.pendingSelection) return;
    const modal = $('mermaid-modal');
    if (modal && !modal.hidden) return;
    const tab = getActiveTab();
    if (!tab || tab.editing || tab.dirty || tab.loading) return;
    if (tab.file && (tab.file.kind === 'image' || tab.file.kind === 'binary' || (tab.file.size || 0) > 256 * 1024)) {
      return;
    }
    reloadTabFromDisk(tab, { notify: false });
  }, 3000);

  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    mq.addEventListener?.('change', () => {
      const tab = getActiveTab();
      if (tab && tab.file?.kind === 'markdown' && tab.mdMode === 'rendered') {
        renderViewer();
      }
    });
  }
}

init();
})();
