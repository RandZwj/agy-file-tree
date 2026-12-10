# Changelog

## v1.2.4
- **Code & Plaintext Selection Popover**: Extended the floating text-selection toolbar (`Add Annotation`, `Ask Agent`, `Copy`) to read-only code, plaintext, and Markdown source views in addition to rendered Markdown, accurately resolving selected line ranges into `code-lines` inline annotations, sending language-fenced snippets to Agent, and fixing drag-outside / `Shift+Arrow` / viewport-flip edge cases.
- **Mermaid Rendering Cleanup Fix**: Removed the offscreen render sandbox before mounting the rendered SVG and restricted cleanup to nodes outside the target canvas so rendered Mermaid diagrams (e.g., sequence diagrams) are never stripped right after rendering, while giving the offscreen sandbox `width: 100%` for accurate layout measurement.
- **Lock-Free Git Status Polling**: Set `GIT_OPTIONAL_LOCKS=0` on background `git status` polling so File Tree does not contend on `.git/index.lock` with Git Tree or external Git operations.

## v1.2.3
- **Tab Pinning & Close Protection**: Added right-click "Pin / Unpin Tab" in the preview tab bar; pinned tabs stay grouped on the left with a visual divider and a clickable pin icon, and are protected from `MAX_TABS` auto-eviction, middle-click / `Cmd+W` accidental closes, and batch close actions ("Close Others", "Close to the Right", "Close All Unpinned"), with disabled states for empty batch targets.

## v1.2.2
- **Cross-Plugin Open & Locate Handoff**: Added `POST /api/consume-open-request` and one-shot local handoff consumption so `agy-git-tree` (or other compatible plugins) can send a working-tree file to File Tree, automatically opening the file, revealing and highlighting it in the sidebar tree, isolating requests by `conversationId`, mapping nested sub-repo files into parent workspaces, and falling back to read-only virtual preview for external repos/worktrees.

## v1.2.1
- **Multiline Syntax Highlighting Fix**: Wrap multiline tokens (XML/HTML `<!-- ... -->` comments, `/* ... */` block comments, CDATA, and multiline strings) per line so line-based code rendering keeps balanced `<span>` styling across every line; also keep unclosed `<!--` / `/*` comments highlighted as comments instead of meta tags.
- **Mermaid Error Isolation & Viewport Lock**: Enable `suppressErrorRendering: true`, render Mermaid diagrams inside a fixed offscreen sandbox with guaranteed DOM cleanup, and lock `html, body` with `overflow: clip` so syntax errors never leak bomb SVGs to the page bottom or shift the header/search bar out of view on `scrollIntoView`.

## v1.2.0
- **Live Edit-Mode Syntax Highlighting**: Client-side multi-language highlighter overlay (Java, JS/TS, Python, Go, Rust, SQL, Shell, HTML/XML, CSS, YAML, JSON, INI, Diff, Markdown) synchronized with line-number gutter, scroll position, and word-wrap toggle.
- **In-Page Find & Replace (`Cmd+F`)**: Added replace input bar with case-sensitive and regex toggles, live match count & active-hit scroll, single replace, and replace-all while preserving native undo history.
- **Selection Occurrence Highlighting**: Automatically highlights matching occurrences of the selected word/token in both edit mode and read-only view (via CSS Custom Highlight API).
- **IME Composition Guard**: Prevents Chinese/Japanese IME composition `Enter`/`Esc` keystrokes from misfiring panel shortcuts.

## v1.1.0
- **Conversation Plans & References Takeover**: Pinned top collapsible section auto-discovers conversation Plans/artifacts (`brain/<id>/*.md`, expanded by default) and cited files/line ranges from `transcript.jsonl` (collapsed by default, independent scroll), intercepting `file://` and relative Markdown links inside the panel.
- **Plan-Grade Markdown & Offline Mermaid**: GitHub Alert cards, Plan `[NEW]`/`[MODIFY]`/`[DELETE]` badges, clickable File Pills, Diff tinting, responsive ScrollSpy TOC, rendered-view `Cmd+F`, live disk auto-reload, one-click copy-all, scoped `Cmd+A`, and offline Mermaid v11 with zoom/pan lightbox.
- **Unified Inline Annotations**: Selection popover & paragraph hover annotations in Markdown preview + line-range annotations in Code view, persisted per conversation with summary drawer and one-click structured submission to Agent.
- **Workspace & Stability Fixes**: Per-workspace/conversation scoped manual mounts with visible remove button, live workspace sync without stale metadata pollution, reliable root Git dirty-count badges, and seamless hover hit-area for paragraph annotation buttons.

## v1.0.0
- Initial release: multi-workspace flat file tree, split-pane multi-tab code/Markdown viewer & editor, dual-mode Files/Text (`ripgrep`) search, safe file operations, and Ask Agent integration.
