# File Tree (`agy-file-tree`)

A native-style, zero-dependency **Sidecar UI plugin** for **Google Antigravity** providing a split-pane multi-workspace file explorer, multi-tab code/Markdown viewer & lightweight editor, dual-mode search, and Ask Agent integration.

原生风格的 **Google Antigravity** 多工作区文件浏览器插件（零第三方 npm 依赖、同屏双栏、多标签阅读与轻量编辑、双模极速搜索）。

## Features / 核心特性

- **Multi-Workspace Flat Tree / 多工作区文件树**：Simultaneous multi-repo browsing with Git status color badges (`M`/`A`/`D`/`U`/`C`), Git-changed-only filter, and ignored/hidden directory toggle.
- **Adaptive Split Pane & Multi-Tab / 自适应双栏与多标签**：Horizontal (`>= 600px`) or vertical (`< 600px`) split view with draggable divider, up to 16 independent Tabs, and tree collapse (`Cmd+B`).
- **Dual-Mode Search / 双模搜索**：
  - `Files`: Fuzzy subsequence matching or exact substring matching, with case-sensitive (`Aa`) toggle.
  - `Text`: Fast content search powered by `ripgrep` (`rg`) with automatic pure-Node fallback, supporting exact word (`精确`), case-sensitive (`Aa`), and regex (`.*`) modes.
- **Syntax Highlighting & GFM Markdown / 代码高亮与 Markdown 渲染**：Built-in zero-dependency tokenizer (Java, SQL, Python, JS/TS, JSON, YAML, XML/MyBatis, Bash, CSS, Diff) and two-phase GFM Markdown renderer (tables, GitHub Alerts, TOC outline, local image hydration).
- **Lightweight Inline Editing / 轻量编辑**：Edit text/code/Markdown files directly with Tab indent, `Cmd+S` save, unsaved dirty dot indicator, and `mtimeMs` external-modification conflict guard.
- **Safe File Operations & Ask Agent / 安全文件操作与 Ask Agent 联动**：Create, rename, move to Trash (no hard delete), reveal in Finder, open in external IDE (IntelliJ IDEA / VS Code / Cursor), clickable line gutter + `Shift+click` range selection to send code snippets to Agent.

## Shortcuts / 快捷键

| Shortcut | Action |
| :--- | :--- |
| `Cmd+P` | Focus search bar (Files mode) |
| `Cmd+Shift+F` | Focus search bar (Text mode) |
| `Cmd+B` | Toggle file tree panel |
| `Cmd+W` | Close active tab |
| `Cmd+S` | Save active file (in edit mode) |
| `Cmd+F` | Find in current file |
| `Esc` | Close modals / context menu / search |

## Platform & Requirements / 运行环境

- **OS**: macOS (currently uses macOS Finder `open`, `/Applications` IDE detection, Trash, and `pbcopy`)
- **Runtime**: Node.js >= 18
- **Optional**: `ripgrep` (`rg`) for accelerated search (falls back automatically to pure Node.js if absent)

## Installation / 安装方式

### Option 1: Antigravity CLI
```bash
agy plugin install https://github.com/RandZwj/agy-file-tree
```

### Option 2: Manual Git Clone
```bash
git clone https://github.com/RandZwj/agy-file-tree.git ~/.gemini/config/plugins/agy-file-tree
```
Then open Antigravity **Customizations** and enable **File Tree**.

## Testing / 运行测试

```bash
node --test tests/fs-service.test.mjs
```

## License

[MIT](./LICENSE)
