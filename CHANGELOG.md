# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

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

[Unreleased]: https://github.com/rrachitp/branchloom/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/rrachitp/branchloom/releases/tag/v0.1.0
