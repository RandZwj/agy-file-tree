// Two-phase GFM + Plan-grade Markdown Renderer (zero external deps, shared by browser & Node tests)
import { escapeHtml, highlightCode } from './syntax-highlighter.mjs';

const FILE_PILL_ICON =
  '<svg class="md-pill-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/>' +
  '<polyline points="14 2 14 8 20 8"/>' +
  '</svg>';

const ALERT_MAP = {
  NOTE: {
    cls: 'note',
    label: 'Note',
    icon: '<svg class="md-alert-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>',
  },
  TIP: {
    cls: 'tip',
    label: 'Tip',
    icon: '<svg class="md-alert-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/></svg>',
  },
  IMPORTANT: {
    cls: 'important',
    label: 'Important',
    icon: '<svg class="md-alert-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v4"/><path d="M12 14h.01"/></svg>',
  },
  WARNING: {
    cls: 'warning',
    label: 'Warning',
    icon: '<svg class="md-alert-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>',
  },
  CAUTION: {
    cls: 'caution',
    label: 'Caution',
    icon: '<svg class="md-alert-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>',
  },
};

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

function extractLineBadgeFromHref(href) {
  const hashIdx = href.indexOf('#');
  if (hashIdx === -1) return '';
  const frag = href.slice(hashIdx + 1);
  const m = frag.match(/^L?(\d+)(?:-L?(\d+))?$/i);
  if (!m) return '';
  return m[2] && m[2] !== m[1] ? `L${m[1]}-${m[2]}` : `L${m[1]}`;
}

function isLocalFileHref(href) {
  if (!href || href.startsWith('#')) return false;
  if (/^(https?:|mailto:|tel:|data:|javascript:|vbscript:|sidecar:|customization:)/i.test(href)) {
    return false;
  }
  return true;
}

function renderInline(text, options = {}) {
  const { baseRelDir = '', isHeading = false } = options;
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

  // 2. Plan change badges inside headings: [NEW], [MODIFY], [DELETE]
  if (isHeading) {
    str = str.replace(/\[(NEW|MODIFY|DELETE)\]/g, (_, kind) => {
      const cls = kind.toLowerCase();
      return stash(`<span class="md-plan-badge md-plan-badge-${cls}">${kind}</span>`);
    });
  }

  // 3. Safe inline HTML tags (<kbd>, <mark>, <br>, <sup>, <sub>)
  str = str.replace(/<br\s*\/?>/gi, () => stash('<br />'));
  str = str.replace(/<(kbd|mark|sup|sub)>([^<]{1,120})<\/\1>/gi, (_, tag, inner) => {
    const t = tag.toLowerCase();
    return stash(`<${t} class="md-${t}">${escapeHtml(inner)}</${t}>`);
  });

  // 4. Images ![alt](url "title")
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

  // 5. Links [text](url "title")
  str = str.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g, (_, label, url, title) => {
    const safeUrl = sanitizeHref(url);
    const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
    if (safeUrl.startsWith('#')) {
      return stash(
        `<a class="md-link md-anchor-link" href="${escapeHtml(safeUrl)}" data-anchor="${escapeHtml(safeUrl.slice(1))}"${titleAttr}>${renderInline(label, { ...options, isHeading: false })}</a>`
      );
    }
    if (/^file:\/\//i.test(safeUrl) || isLocalFileHref(safeUrl)) {
      const lineBadge = extractLineBadgeFromHref(safeUrl);
      const lineHtml = lineBadge
        ? `<span class="md-file-pill-line">${escapeHtml(lineBadge)}</span>`
        : '';
      return stash(
        `<a class="md-file-pill" href="${escapeHtml(safeUrl)}" data-file-href="${escapeHtml(safeUrl)}"${titleAttr || ` title="${escapeHtml(safeUrl)}"`}>` +
          `${FILE_PILL_ICON}` +
          `<span class="md-file-pill-label">${renderInline(label, { ...options, isHeading: false })}</span>` +
          `${lineHtml}` +
          `</a>`
      );
    }
    const isExternal = /^https?:/i.test(safeUrl);
    const targetAttrs = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';
    return stash(
      `<a class="md-link" href="${escapeHtml(safeUrl)}"${titleAttr}${targetAttrs}>${renderInline(label, { ...options, isHeading: false })}</a>`
    );
  });

  // 6. Escape remaining raw HTML before emphasis
  str = escapeHtml(str);

  // 7. Bold + Italic, Bold, Italic, Strikethrough
  str = str.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
  str = str.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  str = str.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  str = str.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  str = str.replace(/(^|[^a-zA-Z0-9])_([^_\n]+)_(?=[^a-zA-Z0-9]|$)/g, '$1<em>$2</em>');
  str = str.replace(/~~([^~]+)~~/g, '<del>$1</del>');

  // 8. Autolinks
  str = str.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (_, prefix, url) => {
    return `${prefix}<a class="md-link" href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`;
  });

  // 9. Restore stashed inline tokens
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
      itemClass = ` class="md-task-item${checked ? ' checked' : ''}"`;
      content = `<input type="checkbox" class="md-checkbox" disabled${checked ? ' checked' : ''} /><span>${renderInline(taskMatch[2], options)}</span>`;
    } else {
      content = renderInline(content, options);
    }
    i++;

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

function renderDiffCodeHtml(rawCode) {
  return String(rawCode || '')
    .split('\n')
    .map((line) => {
      const escaped = escapeHtml(line);
      if (line.startsWith('+++') || line.startsWith('---')) {
        return `<span class="md-diff-line md-diff-meta">${escaped || ' '}</span>`;
      }
      if (line.startsWith('@@')) {
        return `<span class="md-diff-line md-diff-hunk">${escaped || ' '}</span>`;
      }
      if (line.startsWith('+')) {
        return `<span class="md-diff-line md-diff-add">${escaped || ' '}</span>`;
      }
      if (line.startsWith('-')) {
        return `<span class="md-diff-line md-diff-del">${escaped || ' '}</span>`;
      }
      return `<span class="md-diff-line">${escaped || ' '}</span>`;
    })
    .join('\n');
}

function wrapAnnotatableBlock(innerHtml, lineStart, lineEnd, ctx) {
  if (ctx.nested) return innerHtml;
  const blockId = `blk-${ctx.blockSeq++}`;
  return (
    `<div class="md-block" data-block-id="${blockId}" data-line-start="${lineStart}" data-line-end="${lineEnd}">` +
    `<button type="button" class="md-block-anno-btn" data-anno-block="${blockId}" title="针对此段落添加批注">` +
    `<svg class="ico ico-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>` +
    `<path d="M12 8v6"/><path d="M9 11h6"/>` +
    `</svg>` +
    `</button>` +
    `${innerHtml}` +
    `</div>`
  );
}

function renderBlocks(lines, options, toc, usedSlugs, ctx) {
  const html = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Blank line
    if (!line.trim()) {
      i++;
      continue;
    }

    const startLine = ctx.lineOffset + i;

    // 1. Fenced code block (``` or ~~~, up to 3 leading spaces)
    const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})([^`]*)$/);
    if (fenceMatch) {
      const fence = fenceMatch[1];
      const fenceChar = fence[0];
      const fenceLen = fence.length;
      const lang = (fenceMatch[2].trim().split(/\s+/)[0] || 'text').toLowerCase();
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
      const endLine = ctx.lineOffset + i - 1;
      const rawCode = codeLines.join('\n');
      const codeId = `md-code-${ctx.codeSeq++}`;

      if (lang === 'mermaid') {
        const mmdId = `mmd-${ctx.mermaidSeq++}`;
        const highlighted = highlightCode(rawCode, 'text');
        const blockHtml =
          `<div class="md-code-block md-mermaid-block" data-lang="mermaid">` +
          `<div class="md-code-header">` +
          `<span class="md-code-lang">mermaid</span>` +
          `<div class="md-code-header-actions">` +
          `<button type="button" class="md-code-action md-mermaid-zoom" data-mermaid-zoom="${mmdId}" title="放大预览图表">放大</button>` +
          `<button type="button" class="md-code-action md-mermaid-toggle" data-mermaid-toggle="${mmdId}">源码</button>` +
          `<button type="button" class="md-code-copy" data-copy-target="${codeId}" title="复制代码">复制</button>` +
          `</div>` +
          `</div>` +
          `<div class="md-mermaid-canvas" id="${mmdId}" data-mermaid-source="${escapeHtml(rawCode)}">` +
          `<div class="md-mermaid-loading">正在渲染 Mermaid 图表...</div>` +
          `</div>` +
          `<pre class="md-pre md-mermaid-source" data-mermaid-src-for="${mmdId}" hidden><code id="${codeId}">${highlighted}</code></pre>` +
          `</div>`;
        html.push(wrapAnnotatableBlock(blockHtml, startLine, endLine, ctx));
        continue;
      }

      const highlighted = lang === 'diff' ? renderDiffCodeHtml(rawCode) : highlightCode(rawCode, lang);
      const blockHtml =
        `<div class="md-code-block${lang === 'diff' ? ' md-code-diff' : ''}" data-lang="${escapeHtml(lang)}">` +
        `<div class="md-code-header">` +
        `<span class="md-code-lang">${escapeHtml(lang)}</span>` +
        `<button type="button" class="md-code-copy" data-copy-target="${codeId}" title="复制代码">复制</button>` +
        `</div>` +
        `<pre class="md-pre"><code id="${codeId}">${highlighted}</code></pre>` +
        `</div>`;
      html.push(wrapAnnotatableBlock(blockHtml, startLine, endLine, ctx));
      continue;
    }

    // 2. Collapsible <details> block
    if (/^\s*<details\b[^>]*>\s*$/i.test(line)) {
      const innerLines = [];
      let summaryText = '展开详情';
      i++;
      while (i < lines.length && !/^\s*<\/details>\s*$/i.test(lines[i])) {
        const sumMatch = lines[i].match(/^\s*<summary\b[^>]*>([\s\S]*?)<\/summary>\s*$/i);
        if (sumMatch) {
          summaryText = sumMatch[1].trim() || summaryText;
        } else {
          innerLines.push(lines[i]);
        }
        i++;
      }
      if (i < lines.length && /^\s*<\/details>\s*$/i.test(lines[i])) i++;
      const endLine = ctx.lineOffset + i - 1;
      const inner = renderBlocks(innerLines, options, toc, usedSlugs, {
        ...ctx,
        nested: true,
        lineOffset: startLine + 1,
      });
      const detailsHtml =
        `<details class="md-details">` +
        `<summary class="md-summary">${renderInline(summaryText, options)}</summary>` +
        `<div class="md-details-body">${inner}</div>` +
        `</details>`;
      html.push(wrapAnnotatableBlock(detailsHtml, startLine, endLine, ctx));
      continue;
    }

    // 3. ATX Heading (# .. ######)
    const headingMatch = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const rawTitle = headingMatch[2].trim();
      const plainTitle = rawTitle.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/`/g, '');
      const id = slugifyHeading(plainTitle, usedSlugs);
      toc.push({ level, id, text: plainTitle });
      const headingHtml = `<h${level} id="${escapeHtml(id)}" class="md-h md-h${level}">${renderInline(rawTitle, { ...options, isHeading: true })}</h${level}>`;
      html.push(wrapAnnotatableBlock(headingHtml, startLine, startLine, ctx));
      i++;
      continue;
    }

    // 4. Horizontal rule
    if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      html.push('<hr class="md-hr" />');
      i++;
      continue;
    }

    // 5. Blockquote / GitHub Alert (supports both standalone [!NOTE] and same-line [!NOTE] text)
    if (/^\s{0,3}>\s?/.test(line)) {
      const quoteLines = [];
      while (i < lines.length && /^\s{0,3}>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s{0,3}>\s?/, ''));
        i++;
      }
      const endLine = ctx.lineOffset + i - 1;
      const alertMatch = quoteLines[0]?.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\s+(.*))?$/i);
      if (alertMatch) {
        const key = alertMatch[1].toUpperCase();
        const meta = ALERT_MAP[key];
        const bodyLines = alertMatch[2]
          ? [alertMatch[2], ...quoteLines.slice(1)]
          : quoteLines.slice(1);
        const inner = renderBlocks(bodyLines, options, toc, usedSlugs, {
          ...ctx,
          nested: true,
          lineOffset: startLine,
        });
        const alertHtml =
          `<div class="md-alert md-alert-${meta.cls}">` +
          `<div class="md-alert-title">${meta.icon}<span>${meta.label}</span></div>` +
          `<div class="md-alert-body">${inner}</div>` +
          `</div>`;
        html.push(wrapAnnotatableBlock(alertHtml, startLine, endLine, ctx));
      } else {
        const inner = renderBlocks(quoteLines, options, toc, usedSlugs, {
          ...ctx,
          nested: true,
          lineOffset: startLine,
        });
        html.push(
          wrapAnnotatableBlock(`<blockquote class="md-blockquote">${inner}</blockquote>`, startLine, endLine, ctx)
        );
      }
      continue;
    }

    // 6. GFM Table (header + separator)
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
        const endLine = ctx.lineOffset + i - 1;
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
        const tableHtml = `<div class="md-table-wrap"><table class="md-table"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div>`;
        html.push(wrapAnnotatableBlock(tableHtml, startLine, endLine, ctx));
        continue;
      }
    }

    // 7. Lists (nested UL / OL / Task list)
    if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      const listRes = renderListBlock(lines, i, options);
      const endLine = ctx.lineOffset + listRes.nextIndex - 1;
      html.push(wrapAnnotatableBlock(listRes.html, startLine, endLine, ctx));
      i = listRes.nextIndex;
      continue;
    }

    // 8. Paragraph (consume until blank line or block starter)
    const paraLines = [];
    while (i < lines.length) {
      const cur = lines[i];
      if (!cur.trim()) break;
      if (
        /^\s{0,3}(`{3,}|~{3,})/.test(cur) ||
        /^\s*<details\b[^>]*>\s*$/i.test(cur) ||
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
    const endLine = ctx.lineOffset + i - 1;
    html.push(
      wrapAnnotatableBlock(`<p class="md-p">${renderInline(paraLines.join(' '), options)}</p>`, startLine, endLine, ctx)
    );
  }

  return html.join('\n');
}

export function renderMarkdown(markdown = '', options = {}) {
  const normalized = String(markdown ?? '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const toc = [];
  const usedSlugs = new Set();
  const ctx = {
    nested: false,
    lineOffset: 1,
    blockSeq: 1,
    codeSeq: 1,
    mermaidSeq: 1,
  };
  const html = renderBlocks(lines, options, toc, usedSlugs, ctx);
  return { html, toc };
}
