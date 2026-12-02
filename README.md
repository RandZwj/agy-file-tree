# File Tree (`agy-file-tree`)

Native-style **Sidecar UI plugin** for **Google Antigravity**: multi-workspace file explorer, conversation Plan & cited reference takeover, Plan-grade Markdown preview (offline Mermaid lightbox & ScrollSpy TOC), unified inline annotations with one-click Agent submission, dual-mode search, and lightweight editing.

原生风格的 **Google Antigravity** 多工作区文件浏览器与计划书阅读/批注插件（同屏双栏、计划书与引用代码接管、Plan 级 Markdown 渲染、统一批注回传 Agent、双模极速搜索）。

## Features / 核心特性

- **Conversation Plans & References**：Pinned top section lists conversation Plans (`brain/<id>/*.md`) and cited files/lines from `transcript.jsonl`, intercepting `file://` and relative links inside the panel.
- **Plan-Grade Markdown & Mermaid**：GFM tables, GitHub Alerts, `[NEW]`/`[MODIFY]`/`[DELETE]` badges, clickable File Pills, ScrollSpy TOC, rendered `Cmd+F`, live disk reload, copy-all, scoped `Cmd+A`, and offline Mermaid zoom/pan lightbox.
- **Unified Inline Annotations**：Markdown selection/block annotations + Code line-range annotations, locally persisted with summary drawer and one-click submit to Agent.
- **Multi-Workspace Tree & Search**：Multi-repo tree with Git status badges, scoped manual mounts with one-click unmount, `Files` fuzzy/exact search, and `Text` `ripgrep` search.
- **Lightweight Editor & Safe Ops**：Live syntax-highlighted inline editing, in-page Find & Replace (`Cmd+F`, regex/case, undo-preserving), selection occurrence highlighting, `Cmd+S` save with `mtimeMs` conflict guard, create/rename/Trash, reveal in Finder, and open in external IDE.

## Shortcuts / 快捷键

| Shortcut | Action |
| :--- | :--- |
| `Cmd+P` / `Cmd+Shift+F` | Search files / text |
| `Cmd+B` / `Cmd+W` | Toggle tree / close tab |
| `Cmd+S` / `Cmd+F` / `Cmd+A` | Save / find & replace in file / scoped select all |
| `Esc` | Close modals / lightbox / menus |

## Requirements & Installation

- **OS / Runtime**: macOS, Node.js >= 18 (optional `ripgrep`)
- **Install**: `agy plugin install https://github.com/RandZwj/agy-file-tree`
- **Tests**: `node --test tests/*.test.mjs`
- **Changelog**: See [CHANGELOG.md](./CHANGELOG.md)

## License

[MIT](./LICENSE)
