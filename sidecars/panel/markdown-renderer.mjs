// Two-phase GFM Markdown Renderer (zero external deps, shared by browser & Node tests)
import { escapeHtml, highlightCode } from './syntax-highlighter.mjs';

function slugifyHeading(text, usedSlugs) {
  const base =
    String(text || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, '')
      .trim()
      .replace(/\s+/g, '-') || 'section';
  let slug = base;
  let idx = 2;
  while (usedSlugs.has(slug)) {
    slug = `${base}-${idx++}`;
  }
  usedSlugs.add(slug);
  return slug;
}

function resolveRelativePath(baseRelDir, targetPath) {
  const cleanTarget = String(targetPath || '').trim().split(/[?#]/)[0];
  if (!cleanTarget) return '';
  if (/^(https?:|data:|mailto:|#)/i.test(cleanTarget)) return cleanTarget;
  if (cleanTarget.startsWith('/')) return cleanTarget.replace(/^\/+/, '');
  const parts = String(baseRelDir || '')
    .split('/')
    .filter(Boolean);
  for (const seg of cleanTarget.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (parts.length > 0) parts.pop();
    } else {
      parts.push(seg);
    }
  }
  return parts.join('/');
}

function sanitizeHref(href) {
  const trimmed = String(href || '').trim();
  if (/^(javascript|vbscript|data:text\/html):/i.test(trimmed)) return '#';
  return trimmed;
}

function renderInline(text, options = {}) {
  const { baseRelDir = '' } = options;
  const placeholders = [];
  const stash = (html) => {
    const token = `\u0000PH${placeholders.length}\u0000`;
    placeholders.push(html);
    return token;
  };

  let str = String(text ?? '');

  // 1. Inline code spans (supports single and multi-backtick fences)
  str = str.replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1/g, (_, _ticks, code) => {
    return stash(`<code class="md-inline-code">${escapeHtml(code.trim())}</code>`);
  });

  // 2. Images ![alt](url "title")
  str = str.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g, (_, alt, url, title) => {
    const cleanUrl = sanitizeHref(url);
    const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
    if (/^(https?:|data:image\/)/i.test(cleanUrl)) {
      return stash(
        `<img class="md-img" src="${escapeHtml(cleanUrl)}" alt="${escapeHtml(alt)}"${titleAttr} loading="lazy" />`
      );
    }
    const resolved = resolveRelativePath(baseRelDir, cleanUrl);
    return stash(
      `<img class="md-img md-local-img" data-local-path="${escapeHtml(resolved)}" alt="${escapeHtml(alt)}"${titleAttr} />`
    );
  });

  // 3. Links [text](url "title")
  str = str.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g, (_, label, url, title) => {
    const safeUrl = sanitizeHref(url);
    const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
    const isExternal = /^https?:/i.test(safeUrl);
    const targetAttrs = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';
    return stash(
      `<a class="md-link" href="${escapeHtml(safeUrl)}"${titleAttr}${targetAttrs}>${renderInline(label, options)}</a>`
    );
  });

  // 4. Escape remaining raw HTML before emphasis
  str = escapeHtml(str);

  // 5. Bold + Italic, Bold, Italic, Strikethrough
  str = str.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
  str = str.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  str = str.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  str = str.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  str = str.replace(/(^|[^a-zA-Z0-9])_([^_\n]+)_(?=[^a-zA-Z0-9]|$)/g, '$1<em>$2</em>');
  str = str.replace(/~~([^~]+)~~/g, '<del>$1</del>');

  // 6. Autolinks
  str = str.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (_, prefix, url) => {
    return `${prefix}<a class="md-link" href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`;
  });

  // 7. Restore stashed inline tokens
  return str.replace(/\u0000PH(\d+)\u0000/g, (_, idx) => placeholders[Number(idx)] ?? '');
}

function splitTableRow(line) {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1);
  const cells = [];
  let cur = '';
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
      cur += '|';
      i++;
    } else if (trimmed[i] === '|') {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += trimmed[i];
    }
  }
  cells.push(cur.trim());
  return cells;
}

function parseTableAlignments(line) {
  const cells = splitTableRow(line);
  if (cells.length === 0) return null;
  const aligns = [];
  for (const c of cells) {
    if (!/^:?-{3,}:?$/.test(c)) return null;
    if (c.startsWith(':') && c.endsWith(':')) aligns.push('center');
    else if (c.endsWith(':')) aligns.push('right');
    else if (c.startsWith(':')) aligns.push('left');
    else aligns.push('');
  }
  return aligns;
}

function renderListBlock(lines, startIndex, options) {
  const firstMatch = lines[startIndex].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
  const baseIndent = firstMatch[1].length;
  const isOrdered = /^\d/.test(firstMatch[2]);
  const tag = isOrdered ? 'ol' : 'ul';
  const items = [];
  let i = startIndex;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      // Allow single blank line if next non-empty line continues same or deeper list
      if (i + 1 < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i + 1])) {
        i++;
        continue;
      }
      break;
    }
    const m = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    if (!m) break;
    const indent = m[1].length;
    if (indent < baseIndent) break;
    if (indent > baseIndent) {
      const nested = renderListBlock(lines, i, options);
      if (items.length > 0) {
        items[items.length - 1] += nested.html;
      } else {
        items.push(nested.html);
      }
      i = nested.nextIndex;
      continue;
    }
    const itemOrdered = /^\d/.test(m[2]);
    if (itemOrdered !== isOrdered) break;

    let content = m[3];
    let itemClass = '';
    const taskMatch = content.match(/^\[( |x|X)\]\s+(.*)$/);
    if (taskMatch) {
      const checked = taskMatch[1].toLowerCase() === 'x';
      itemClass = ' class="md-task-item"';
      content = `<input type="checkbox" class="md-checkbox" disabled${checked ? ' checked' : ''} /> ${renderInline(taskMatch[2], options)}`;
    } else {
      content = renderInline(content, options);
    }
    i++;

    // Gather continuation lines indented deeper than marker
    while (i < lines.length) {
      const next = lines[i];
      if (!next.trim()) break;
      if (/^(\s*)([-*+]|\d+[.)])\s+/.test(next)) break;
      const nextIndent = next.match(/^(\s*)/)[1].length;
      if (nextIndent > baseIndent) {
        content += ' ' + renderInline(next.trim(), options);
        i++;
      } else {
        break;
      }
    }
    items.push(`<li${itemClass}>${content}</li>`);
  }

  return {
    html: `<${tag} class="md-list md-${tag}">${items.join('')}</${tag}>`,
    nextIndex: i,
  };
}

const ALERT_MAP = {
  NOTE: { cls: 'note', label: 'Note' },
  TIP: { cls: 'tip', label: 'Tip' },
  IMPORTANT: { cls: 'important', label: 'Important' },
  WARNING: { cls: 'warning', label: 'Warning' },
  CAUTION: { cls: 'caution', label: 'Caution' },
};

function renderBlocks(lines, options, toc, usedSlugs) {
  const html = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Blank line
    if (!line.trim()) {
      i++;
      continue;
    }

    // 1. Fenced code block (``` or ~~~, up to 3 leading spaces)
    const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})([^`]*)$/);
    if (fenceMatch) {
      const fence = fenceMatch[1];
      const fenceChar = fence[0];
      const fenceLen = fence.length;
      const lang = fenceMatch[2].trim().split(/\s+/)[0] || 'text';
      const codeLines = [];
      i++;
      while (i < lines.length) {
        const closeMatch = lines[i].match(new RegExp(`^\\s{0,3}${fenceChar}{${fenceLen},}\\s*$`));
        if (closeMatch) {
          i++;
          break;
        }
        codeLines.push(lines[i]);
        i++;
      }
      const rawCode = codeLines.join('\n');
      const highlighted = highlightCode(rawCode, lang);
      const codeId = `md-code-${html.length}-${i}`;
      html.push(
        `<div class="md-code-block" data-lang="${escapeHtml(lang)}">` +
          `<div class="md-code-header">` +
          `<span class="md-code-lang">${escapeHtml(lang)}</span>` +
          `<button type="button" class="md-code-copy" data-copy-target="${codeId}" title="复制代码">复制</button>` +
          `</div>` +
          `<pre class="md-pre"><code id="${codeId}">${highlighted}</code></pre>` +
          `</div>`
      );
      continue;
    }

    // 2. ATX Heading (# .. ######)
    const headingMatch = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const rawTitle = headingMatch[2].trim();
      const id = slugifyHeading(rawTitle, usedSlugs);
      toc.push({ level, id, text: rawTitle });
      html.push(`<h${level} id="${escapeHtml(id)}" class="md-h md-h${level}">${renderInline(rawTitle, options)}</h${level}>`);
      i++;
      continue;
    }

    // 3. Horizontal rule
    if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      html.push('<hr class="md-hr" />');
      i++;
      continue;
    }

    // 4. Blockquote / GitHub Alert
    if (/^\s{0,3}>\s?/.test(line)) {
      const quoteLines = [];
      while (i < lines.length && /^\s{0,3}>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s{0,3}>\s?/, ''));
        i++;
      }
      const alertMatch = quoteLines[0]?.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/i);
      if (alertMatch) {
        const key = alertMatch[1].toUpperCase();
        const meta = ALERT_MAP[key];
        const inner = renderBlocks(quoteLines.slice(1), options, toc, usedSlugs);
        html.push(
          `<div class="md-alert md-alert-${meta.cls}">` +
            `<div class="md-alert-title">${meta.label}</div>` +
            `<div class="md-alert-body">${inner}</div>` +
            `</div>`
        );
      } else {
        const inner = renderBlocks(quoteLines, options, toc, usedSlugs);
        html.push(`<blockquote class="md-blockquote">${inner}</blockquote>`);
      }
      continue;
    }

    // 5. GFM Table (header + separator)
    if (line.includes('|') && i + 1 < lines.length) {
      const aligns = parseTableAlignments(lines[i + 1]);
      if (aligns) {
        const headerCells = splitTableRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
          rows.push(splitTableRow(lines[i]));
          i++;
        }
        const ths = headerCells
          .map((c, idx) => {
            const align = aligns[idx] ? ` style="text-align:${aligns[idx]}"` : '';
            return `<th${align}>${renderInline(c, options)}</th>`;
          })
          .join('');
        const trs = rows
          .map((r) => {
            const tds = aligns
              .map((_, idx) => {
                const align = aligns[idx] ? ` style="text-align:${aligns[idx]}"` : '';
                return `<td${align}>${renderInline(r[idx] ?? '', options)}</td>`;
              })
              .join('');
            return `<tr>${tds}</tr>`;
          })
          .join('');
        html.push(
          `<div class="md-table-wrap"><table class="md-table"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div>`
        );
        continue;
      }
    }

    // 6. Lists (nested UL / OL / Task list)
    if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      const listRes = renderListBlock(lines, i, options);
      html.push(listRes.html);
      i = listRes.nextIndex;
      continue;
    }

    // 7. Paragraph (consume until blank line or block starter)
    const paraLines = [];
    while (i < lines.length) {
      const cur = lines[i];
      if (!cur.trim()) break;
      if (
        /^\s{0,3}(`{3,}|~{3,})/.test(cur) ||
        /^\s{0,3}#{1,6}\s+/.test(cur) ||
        /^\s{0,3}>\s?/.test(cur) ||
        /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(cur) ||
        /^\s*([-*+]|\d+[.)])\s+/.test(cur)
      ) {
        break;
      }
      if (cur.includes('|') && i + 1 < lines.length && parseTableAlignments(lines[i + 1])) {
        break;
      }
      paraLines.push(cur.trim());
      i++;
    }
    html.push(`<p class="md-p">${renderInline(paraLines.join(' '), options)}</p>`);
  }

  return html.join('\n');
}

export function renderMarkdown(markdown = '', options = {}) {
  const normalized = String(markdown ?? '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const toc = [];
  const usedSlugs = new Set();
  const html = renderBlocks(lines, options, toc, usedSlugs);
  return { html, toc };
}
