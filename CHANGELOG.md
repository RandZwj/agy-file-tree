# Changelog

## v1.1.0
- **Conversation Plans & References Takeover**: Pinned top collapsible section auto-discovers conversation Plans/artifacts (`brain/<id>/*.md`, expanded by default) and cited files/line ranges from `transcript.jsonl` (collapsed by default, independent scroll), intercepting `file://` and relative Markdown links inside the panel.
- **Plan-Grade Markdown & Offline Mermaid**: GitHub Alert cards, Plan `[NEW]`/`[MODIFY]`/`[DELETE]` badges, clickable File Pills, Diff tinting, responsive ScrollSpy TOC, rendered-view `Cmd+F`, live disk auto-reload, one-click copy-all, scoped `Cmd+A`, and offline Mermaid v11 with zoom/pan lightbox.
- **Unified Inline Annotations**: Selection popover & paragraph hover annotations in Markdown preview + line-range annotations in Code view, persisted per conversation with summary drawer and one-click structured submission to Agent.
- **Workspace & Stability Fixes**: Per-workspace/conversation scoped manual mounts with visible remove button, live workspace sync without stale metadata pollution, reliable root Git dirty-count badges, and seamless hover hit-area for paragraph annotation buttons.

## v1.0.0
- Initial release: multi-workspace flat file tree, split-pane multi-tab code/Markdown viewer & editor, dual-mode Files/Text (`ripgrep`) search, safe file operations, and Ask Agent integration.
