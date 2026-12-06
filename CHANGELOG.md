# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.2.0] - 2026-12-06
Better writing, plus the v0.1.1 hardening items.

### Added
- **Grow branch (W1):** the AI drafts a whole subtree (levels × choices, capped) into a review queue. Edit, accept or reject each draft; rejecting a draft skips its children. Accepted drafts are added in one undo step. Requests are sequential and cancellable, with a request estimate and token count.
- **Which model does what (W2):** route prose (continue, write next, rewrite, bridge, grow) and quick tasks (choice ideas, recaps, codex) to different providers; the rest stay as fallbacks.
- **Prompt templates (W3, advanced mode):** edit every AI instruction with `{{placeholders}}` and optional `{{context}}` placement; reset to default. Rating and adult-age rules are always kept (ADR 0006).
- **Auto-layout (W4):** "Arrange" for the whole map and "Tidy branch" for one passage; Shift+drag multi-select keeps its selection while dragging.
- **Search & replace (W5):** across passage titles, text, recaps, notes, choices and the codex, with match case / whole words; Ctrl+Shift+F or the Search button; results jump to the passage or codex entry.
- **Story templates (W6):** Blank, Mystery, Fantasy quest, Romance and Dungeon crawl, each with setup, variables, codex (custom Clue and Monster types) and a playable skeleton map.
- **Rename-safe variables (H2):** renaming a variable updates every condition, effect and `{{variable}}` in text.
- **Delete key (H3)** removes the selected passage on the map after confirming.
- docs/PERFORMANCE.md and a 2,000-passage performance suite (H4).

### Changed
- **Faster start (H5):** pages load on demand; initial JavaScript 674 kB → 386 kB.
- Map nodes are cached per passage and the map/issues follow a deferred copy of the story, so typing stays smooth on very large stories.
- The AI tab is now called "AI"; Grow branch has its own tab.
- Story templates, the Twee importer and the example story load only when used.
- Node.js requirement corrected to 22.22.2+ or 24.15+ (what the test tools actually need); `setup.bat` checks it.

## [0.1.1] - 2026-12-06
### Fixed
- CI: the Node 20 jobs could never pass because Vitest 5 and jsdom need Node 22.12+. The project now requires Node 22.12+ (package.json, setup.bat check, docs) and CI tests Node 22 and 24.

### Changed
- CI uses the newest major versions of `actions/checkout` (v7), `actions/setup-node` (v6) and `actions/upload-artifact` (v7), pins Rust 1.97.0 and adds `cargo audit` next to `npm audit`.
- Dependabot runs monthly with one grouped minor/patch PR per ecosystem; major package versions are ignored.
- Added `FUTURE_ADDONS.md` (short backlog; the full plan stays in docs/ROADMAP.md).

## [0.1.0] - 2026-12-04
First release: the text studio.

### Added
- Story map with drag-to-link choices, minimap, issue badges, start and ending markers.
- Passage editor with simple formatting, variables in text, choices with conditions and effects, recaps, "Play from here".
- Safe expression language for conditions and effects, with inline validation.
- Codex with built-in and custom entry types, keyword triggers and AI flesh-out.
- AI co-writer: continue, suggest choices, write next passage, rewrite, recap, bridge. Streaming, stop, accept-to-apply.
- Providers: Ollama, LM Studio, KoboldCpp, llama.cpp, OpenRouter, Groq, Gemini, Cerebras, Mistral, custom; ordered fallback; keys in the OS keychain.
- Play mode with save slots, variable inspector and a random play-tester.
- Import/export: Branchloom JSON, Twine Twee 3 (SugarCube), single-file HTML player.
- Atomic saves with automatic backup and recovery; autosave; flush on close.
- Material You theming (light/dark/system, 12 accents, custom and Windows accent).
- 18+ confirmation for the Mature rating.
- CLI: validate, stats, playtest, export.
- Update check against GitHub releases; CI on Windows and Linux; Dependabot; release workflow.

[Unreleased]: https://github.com/rrachitp/branchloom/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/rrachitp/branchloom/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/rrachitp/branchloom/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/rrachitp/branchloom/releases/tag/v0.1.0
