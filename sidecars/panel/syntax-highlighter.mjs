// Lightweight zero-dependency single-pass lexical syntax highlighter (ESM, shared by browser & Node tests)

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const EXT_LANG_MAP = {
  '.java': 'java',
  '.kt': 'java',
  '.kts': 'java',
  '.groovy': 'java',
  '.sql': 'sql',
  '.py': 'python',
  '.pyi': 'python',
  '.js': 'js',
  '.mjs': 'js',
  '.cjs': 'js',
  '.jsx': 'js',
  '.ts': 'ts',
  '.tsx': 'ts',
  '.mts': 'ts',
  '.json': 'json',
  '.jsonc': 'json',
  '.yml': 'yaml',
  '.yaml': 'yaml',
  '.xml': 'xml',
  '.html': 'xml',
  '.htm': 'xml',
  '.svg': 'xml',
  '.vue': 'xml',
  '.sh': 'bash',
  '.zsh': 'bash',
  '.bash': 'bash',
  '.css': 'css',
  '.scss': 'css',
  '.less': 'css',
  '.properties': 'ini',
  '.ini': 'ini',
  '.toml': 'ini',
  '.env': 'ini',
  '.conf': 'ini',
  '.diff': 'diff',
  '.patch': 'diff',
  '.md': 'markdown',
  '.markdown': 'markdown',
};

const NAME_LANG_MAP = {
  dockerfile: 'bash',
  makefile: 'bash',
  '.gitignore': 'ini',
  '.env': 'ini',
  '.editorconfig': 'ini',
};

export function detectLanguage(filePath = '') {
  const normalized = String(filePath).toLowerCase();
  const base = normalized.split(/[/\\]/).pop() || '';
  if (NAME_LANG_MAP[base]) return NAME_LANG_MAP[base];
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx >= 0) {
    const ext = base.slice(dotIdx);
    if (EXT_LANG_MAP[ext]) return EXT_LANG_MAP[ext];
  }
  return 'text';
}

const KEYWORDS = {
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

function wrapToken(cls, text) {
  if (!text.includes('\n')) {
    return `<span class="tok-${cls}">${escapeHtml(text)}</span>`;
  }
  // 按行独立包裹 <span>，避免调用方 .split('\n') 渲染逐行 DOM 时截断跨行 token 标签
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

function highlightXml(code) {
  const tokenRe = /(<!--(?:[\s\S]*?-->|[\s\S]*$))|(<!\[CDATA\[[\s\S]*?\]\]>)|(<![\s\S]*?>)|(<\/?[A-Za-z_][\w:.-]*)|(\/?>)|(\s+[A-Za-z_:][\w:.-]*)(?=\s*=)|("[^"]*"|'[^']*')/g;
  let out = '';
  let last = 0;
  let m;
  while ((m = tokenRe.exec(code)) !== null) {
    if (m.index > last) out += escapeHtml(code.slice(last, m.index));
    if (m[1]) out += wrapToken('comment', m[1]);
    else if (m[2] || m[3]) out += wrapToken('meta', m[2] || m[3]);
    else if (m[4] || m[5]) out += wrapToken('tag', m[4] || m[5]);
    else if (m[6]) out += wrapToken('attr', m[6]);
    else if (m[7]) out += wrapToken('string', m[7]);
    last = tokenRe.lastIndex;
  }
  if (last < code.length) out += escapeHtml(code.slice(last));
  return out;
}

function highlightJson(code) {
  const tokenRe = /("(?:\\.|[^"\\])*")(\s*:)?|(\btrue\b|\bfalse\b|\bnull\b)|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;
  let out = '';
  let last = 0;
  let m;
  while ((m = tokenRe.exec(code)) !== null) {
    if (m.index > last) out += escapeHtml(code.slice(last, m.index));
    if (m[1]) {
      out += wrapToken(m[2] ? 'attr' : 'string', m[1]);
      if (m[2]) out += escapeHtml(m[2]);
    } else if (m[3]) {
      out += wrapToken('keyword', m[3]);
    } else if (m[4]) {
      out += wrapToken('number', m[4]);
    }
    last = tokenRe.lastIndex;
  }
  if (last < code.length) out += escapeHtml(code.slice(last));
  return out;
}

function highlightYaml(code) {
  return code
    .split('\n')
    .map((line) => {
      const trimmed = line.trimStart();
      if (trimmed.startsWith('#')) return wrapToken('comment', line);
      const kv = line.match(/^(\s*(?:-\s+)?)([A-Za-z0-9_.-]+)(\s*:)(.*)$/);
      if (kv) {
        const [, indent, key, colon, rest] = kv;
        let valHtml = escapeHtml(rest);
        const rTrim = rest.trim();
        if (/^(true|false|null|~)$/i.test(rTrim)) {
          valHtml = wrapToken('keyword', rest);
        } else if (/^-?\d+(?:\.\d+)?$/.test(rTrim)) {
          valHtml = wrapToken('number', rest);
        } else if (/^["'].*["']$/.test(rTrim)) {
          valHtml = wrapToken('string', rest);
        } else if (rTrim.includes(' #')) {
          const idx = rest.indexOf(' #');
          valHtml = escapeHtml(rest.slice(0, idx)) + wrapToken('comment', rest.slice(idx));
        }
        return escapeHtml(indent) + wrapToken('attr', key) + escapeHtml(colon) + valHtml;
      }
      return escapeHtml(line);
    })
    .join('\n');
}

function highlightIni(code) {
  return code
    .split('\n')
    .map((line) => {
      const t = line.trimStart();
      if (t.startsWith('#') || t.startsWith(';') || t.startsWith('!')) {
        return wrapToken('comment', line);
      }
      if (/^\[.*\]$/.test(t)) return wrapToken('meta', line);
      const eq = line.indexOf('=');
      if (eq > 0) {
        return wrapToken('attr', line.slice(0, eq)) + '=' + wrapToken('string', line.slice(eq + 1));
      }
      return escapeHtml(line);
    })
    .join('\n');
}

function highlightDiff(code) {
  return code
    .split('\n')
    .map((line) => {
      if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('@@')) {
        return wrapToken('meta', line);
      }
      if (line.startsWith('+')) return wrapToken('add', line);
      if (line.startsWith('-')) return wrapToken('del', line);
      return escapeHtml(line);
    })
    .join('\n');
}

function highlightCStyle(code, lang) {
  const kwSet = KEYWORDS[lang] || KEYWORDS.js;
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
    if (m[1]) {
      out += wrapToken('comment', m[1]);
    } else if (m[2]) {
      out += wrapToken('string', m[2]);
    } else if (m[3]) {
      out += wrapToken('meta', m[3]);
    } else if (m[4]) {
      out += wrapToken('number', m[4]);
    } else if (m[5]) {
      const word = m[5];
      const lookup = caseInsensitive ? word.toLowerCase() : word;
      if (kwSet.has(lookup)) {
        out += wrapToken('keyword', word);
      } else if (/^[A-Z][A-Za-z0-9_]*$/.test(word) && lang !== 'sql') {
        out += wrapToken('type', word);
      } else {
        out += escapeHtml(word);
      }
    }
    last = tokenRe.lastIndex;
  }
  if (last < code.length) out += escapeHtml(code.slice(last));
  return out;
}

export function highlightCode(code = '', lang = 'text') {
  const text = String(code ?? '');
  const norm = String(lang || 'text').toLowerCase();
  if (norm === 'xml' || norm === 'html' || norm === 'svg' || norm === 'vue') return highlightXml(text);
  if (norm === 'json' || norm === 'jsonc') return highlightJson(text);
  if (norm === 'yaml' || norm === 'yml') return highlightYaml(text);
  if (norm === 'ini' || norm === 'properties' || norm === 'toml' || norm === 'env') return highlightIni(text);
  if (norm === 'diff' || norm === 'patch') return highlightDiff(text);
  if (['java', 'sql', 'python', 'js', 'ts', 'bash', 'css'].includes(norm)) {
    return highlightCStyle(text, norm);
  }
  return escapeHtml(text);
}
