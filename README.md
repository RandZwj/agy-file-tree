# File Tree (`agy-file-tree`)

A native-style **Sidecar UI plugin** for **Google Antigravity** providing a split-pane multi-workspace file explorer, conversation Plan & cited reference takeover, Plan-grade Markdown preview (with offline Mermaid lightbox & ScrollSpy TOC), unified inline annotations with one-click Agent submission, dual-mode search, and lightweight editing.

原生风格的 **Google Antigravity** 多工作区文件浏览器与计划书阅读/批注插件（零 npm 运行时依赖、同屏双栏、计划书与引用代码接管、Plan 级 Markdown 渲染、统一划词/段落/代码行批注、双模极速搜索）。

## Features / 核心特性

- **Conversation Plans & References / 本次对话计划书与引用接管**：Pinned collapsible top section automatically discovers conversation artifacts (`brain/<id>/*.md`, expanded by default) and cited files/line ranges from `transcript.jsonl` (collapsed by default to keep the file tree compact). Intercepts `file://` and relative Markdown links directly inside the panel.
- **Plan-Grade Markdown & Offline Mermaid / Plan 级 Markdown 渲染与离线 Mermaid**：Two-phase GFM renderer with GitHub Alert cards, Plan `[NEW]`/`[MODIFY]`/`[DELETE]` badges, clickable File Pills with line badges, Diff tinting, responsive right-side ScrollSpy TOC, rendered-view `Cmd+F` search, live disk auto-reload, one-click full copy, scoped `Cmd+A`, and offline Mermaid v11 rendering with interactive zoom/pan lightbox.
- **Unified Inline Annotations / 统一内联批注与一键回传 Agent**：Supports text-selection popover and paragraph hover annotation in Markdown preview as well as line-range annotation in Code view; persists per-conversation annotations locally with a summary drawer and one-click structured submission to the active Agent.
- **Multi-Workspace Flat Tree / 多工作区文件树**：Simultaneous multi-repo browsing with Git status color badges (`M`/`A`/`D`/`U`/`C`), root dirty-count indicators, Git-changed-only filter, and ignored/hidden directory toggle.
- **Adaptive Split Pane & Multi-Tab / 自适应双栏与多标签**：Horizontal (`>= 600px`) or vertical (`< 600px`) split view with draggable divider, up to 16 independent Tabs, and tree collapse (`Cmd+B`).
- **Dual-Mode Search / 双模搜索**：
  - `Files`: Fuzzy subsequence matching or exact substring matching, with case-sensitive (`Aa`) toggle.
  - `Text`: Fast content search powered by `ripgrep` (`rg`) with automatic pure-Node fallback, supporting exact word (`精确`), case-sensitive (`Aa`), and regex (`.*`) modes.
- **Syntax Highlighting & Lightweight Editing / 代码高亮与轻量编辑**：Built-in tokenizer (Java, SQL, Python, JS/TS, JSON, YAML, XML/MyBatis, Bash, CSS, Diff), Tab indent, `Cmd+S` save, dirty dot indicator, and `mtimeMs` conflict guard.
- **Safe File Operations & Ask Agent / 安全文件操作与 Ask Agent 联动**：Create, rename, move to Trash (no hard delete), reveal in Finder, open in external IDE (IntelliJ IDEA / VS Code / Cursor), and clickable line gutter + `Shift+click` range selection to send code snippets or annotations to Agent.

## Changelog / 更新日志

### v1.1.0
- **本次对话计划书与引用接管**：左侧文件树顶部新增可折叠「本次对话」区块，自动汇总当前对话的 Plan/文档（默认展开）与引用的文件/代码行范围（默认折叠、独立滚动），并拦截 Markdown 内 `file://` 与相对路径链接在面板内直接跳转定位。
- **Plan 级 Markdown 阅读体验升级**：新增 GitHub Alert 图标与语义卡片、`[NEW]`/`[MODIFY]`/`[DELETE]` 标题徽章、可点击 File Pill、Diff 着色、右侧响应式 ScrollSpy 目录、渲染态 `Cmd+F` 查找、离线内置 Mermaid 图表（支持深浅色切换与点击放大/滚轮缩放/拖拽平移灯箱）。
- **Markdown 实时刷新与便捷复制**：外部文件更新后自动热刷新当前预览（支持再次点击/切 Tab/聚焦/3 秒轻量轮询且保持滚动位置）；新增工具栏一键复制全文按钮，并将 `Cmd+A` 作用域限制在当前文档/代码正文内。
- **统一内联批注系统**：同时支持 Markdown 渲染态（划词浮条 + 段落悬停批注）与代码态（选行批注），批注按对话本地持久化，支持侧栏抽屉统一管理并一键结构化发送给当前 Agent。
- **稳定性与细节修复**：修复根目录 Git 改动数徽章在焦点切换/缓存命中时偶发消失的问题，放宽 `git status` 超时并增加缓存兜底；优化段落右侧批注按钮悬停热区，消除点击断层。

### v1.0.0
- Initial release: multi-workspace flat file tree, split-pane multi-tab code/Markdown viewer & editor, dual-mode Files/Text (`ripgrep`) search, safe file operations, and Ask Agent integration.

## Shortcuts / 快捷键

| Shortcut | Action |
| :--- | :--- |
| `Cmd+P` | Focus search bar (Files mode) |
| `Cmd+Shift+F` | Focus search bar (Text mode) |
| `Cmd+B` | Toggle file tree panel |
| `Cmd+W` | Close active tab |
| `Cmd+S` | Save active file (in edit mode) |
| `Cmd+F` | Find in current file (Code & rendered Markdown) |
| `Cmd+A` | Select all content in active Markdown/Code viewer |
| `Esc` | Close modals / lightbox / context menu / search |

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
node --test tests/*.test.mjs
```

## License

[MIT](./LICENSE)
