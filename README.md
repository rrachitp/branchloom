# Branchloom

[![CI](https://github.com/rrachitp/branchloom/actions/workflows/ci.yml/badge.svg)](https://github.com/rrachitp/branchloom/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?logo=typescript&logoColor=white)
![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

**A desktop studio for branching "choose your own adventure" stories.** Write every passage yourself, or bring in an AI co-writer that runs on your own GPU (Ollama, LM Studio, KoboldCpp) or on a free cloud tier. Nothing the AI writes touches your story until you accept it.

| Light | Dark |
|---|---|
| ![Story map, light](docs/screenshots/map-light.png) | ![Story map, dark](docs/screenshots/map-dark.png) |
| ![Play mode with the path tester](docs/screenshots/play-light.png) | ![Codex entry](docs/screenshots/codex-dark.png) |

**New in 0.2:** Grow branch review queue, story templates, search, and an arranged map.

| | |
|---|---|
| ![Grow branch review queue](docs/screenshots/grow-light.png) | ![Story template gallery](docs/screenshots/templates-light.png) |
| ![Search and replace](docs/screenshots/search-dark.png) | ![Map after Grow branch and Arrange](docs/screenshots/arranged-dark.png) |

## Features

| Area | What you get |
|---|---|
| **Story map** | Passages as cards, choices as arrows. Drag to link, double-click to add, minimap, start and ending markers, live issue badges. |
| **Writing** | Simple formatting (`**bold**`, `*italic*`), variables in text (`{{gold}}`), choices with conditions (`gold >= 10`) and effects (`gold -= 5`) checked as you type. Undo/redo for everything. |
| **Codex** | Characters, places, factions, items, world rules, free notes, plus **your own entry types** with custom fields. Keyword triggers decide what the AI sees. |
| **AI co-writer** | Continue writing, suggest choices, write the passage behind a choice, rewrite with an instruction, recap, bridge two passages, flesh out codex entries. Streaming with Stop; accept or discard. |
| **Grow branch** | The AI drafts a whole subtree (levels × choices, capped) into a review queue. Edit, accept or reject each draft before anything is added; one undo step. |
| **Templates & tools** | Start from Mystery, Fantasy quest, Romance or Dungeon crawl. Search & replace everywhere (Ctrl+Shift+F), one-click map layout, rename variables safely, Delete key. |
| **Smart context** | The AI sees only *this* branch: setup, triggered codex entries, recaps of earlier passages on the path and the last passages in full, trimmed to a token budget so small free tiers work. |
| **Free providers** | Ollama, LM Studio, KoboldCpp, llama.cpp, OpenRouter, Groq, Gemini, Cerebras, Mistral or any OpenAI-compatible server. Ordered fallback when one is rate-limited or offline, a fast model for quick tasks and a strong one for prose, and editable prompt templates. Keys live in Windows Credential Manager. |
| **Play & test** | Reader view, back, restart, save slots, variable inspector, and a 300-run random play-tester that finds unreachable passages, stuck runs and loops. |
| **Share** | Export a **single HTML file** that plays anywhere (works offline and on GitHub Pages), Twine/SugarCube `.twee` (conditions and variables included), or the Branchloom JSON. Import from Twine. |
| **Safe by design** | Atomic saves with automatic backup and recovery, validated files, no code execution from story files, 18+ confirmation for Mature stories. |
| **Looks** | Material You dynamic colour: light/dark/system, 12 accents, custom colour or your Windows accent. |

## Quick start (Windows)

```bat
setup.bat        :: once: checks Node.js and Rust, installs packages
run.bat          :: opens the desktop app (the first start compiles it, a few minutes)
run_web.bat      :: or: try it in your browser, no Rust needed
build_exe.bat    :: builds an installer in src-tauri\target\release\bundle\nsis
```

You need [Node.js 24 LTS](https://nodejs.org) (or 22.22.2+) and, for the desktop app, [Rust](https://rustup.rs) with the Visual Studio C++ build tools. `setup.bat` prints the exact `winget` commands if something is missing.

Then: **Library → Open example story**, or **New story**. To use AI, open **Settings → AI providers**, press **Load models** on Ollama (or add a cloud provider and paste a key) and **Test**. See [docs/LOCAL_MODELS.md](docs/LOCAL_MODELS.md) for which model sizes fit an 8 GB or 16 GB GPU and how to use your desktop's GPU from a laptop.

## CLI

The same engine is available on the command line, useful for checking stories in CI:

```bat
npm run cli -- validate examples/the-lighthouse-keeper.branchloom.json
::  The Lighthouse Keeper: 0 error(s), 0 warning(s).

npm run cli -- playtest examples/the-lighthouse-keeper.branchloom.json --runs 500
::  500 random runs (seed 1)
::  coverage 100.0%  endings reached 2  stuck runs 0  loops 0

npm run cli -- export my-story.twee --to html --out my-story.html
```

`validate` and `playtest` exit with code 1 when they find problems.

## Architecture

```mermaid
flowchart LR
  UI["React UI<br/>map · editor · codex · play · settings"] --> Store["zustand store<br/>undo/redo · autosave"]
  UI --> AI["AI runner<br/>abort on unmount"]
  Store --> Core["Core engine (pure TS)<br/>model · ops · expressions · analysis · runtime"]
  AI --> Prompt["Prompt builder<br/>path context · codex triggers · budget"] --> LLM["OpenAI-compatible client<br/>SSE · fallback · timeouts"]
  Store --> Repo["Repository<br/>atomic writes · backups"]
  Repo --> Tauri["Tauri 2 (Rust)<br/>fs · http · keychain · dialogs"]
  LLM --> Tauri
  Core --> Player["Exported HTML player"]
  Core --> CLI["CLI"]
```

More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and the decision records in [docs/adr](docs/adr).

## Project structure

```
branchloom/
├── src/
│   ├── core/          story engine: model, ops, expr, graph, runtime, codex, prompt, grow, layout, search, templates, llm/, io/
│   ├── platform/      storage (atomic + backups), secrets, HTTP, dialogs: Tauri / browser / memory
│   ├── ui/            React app: state/, theme/, components/, pages/
│   ├── player/        reader embedded in exported HTML
│   └── cli/           command-line tool
├── src-tauri/         Rust shell: keychain, Windows accent, file dialogs, capabilities
├── tests/             core/, platform/, ui/ (store + end-to-end), helpers/
├── examples/          the-lighthouse-keeper.branchloom.json
├── docs/              ROADMAP (handoff), ARCHITECTURE, TESTING, STORY_FORMAT, LOCAL_MODELS, adr/
├── .github/           CI, release, Dependabot, issue/PR templates
└── setup.bat · run.bat · run_web.bat · build_exe.bat
```

## Design notes

- **Tauri + React instead of PySide6.** A story map needs a real graph editor (React Flow), exports are web pages anyway, and Tauri 2 can later target Android with the same code. The trade-off is that the desktop build needs Rust ([ADR 0001](docs/adr/0001-tauri-react-typescript.md)).
- **A pure core.** All logic is framework-free TypeScript, so the app, the exported player, the CLI and the tests run the same code. ESLint blocks UI imports in `src/core` ([ADR 0002](docs/adr/0002-pure-core-engine.md)).
- **One AI client for everything.** Local servers and free clouds share the OpenAI format; adding a provider is a preset. Fallback only happens before any text is streamed, so answers are never spliced together ([ADR 0003](docs/adr/0003-openai-compatible-llm-client.md)).
- **Branch-aware context.** A passage deep in one branch should not "remember" events from another, so prompts are built from the shortest path to the passage, with recaps for older passages.
- **No code in story files.** Conditions and effects use a tiny interpreted language instead of JavaScript, so shared stories cannot run code ([ADR 0005](docs/adr/0005-safe-expression-language.md)).
- **Review before anything changes.** Grow branch drafts into a separate working copy; only accepted drafts are added, as one undo step. Custom prompt templates can never remove the rating rules ([ADR 0006](docs/adr/0006-templates-keep-safety-rules.md)).
- **Saving you can trust.** Validate → write temp → keep a backup → rename. A damaged file opens from the backup automatically ([ADR 0004](docs/adr/0004-story-file-format.md)).

## Development

```bat
npm run check       :: lint + format + typecheck + tests
npm run coverage    :: tests with coverage thresholds
cd src-tauri && cargo clippy --all-targets -- -D warnings && cargo test
```

CI runs the same checks on Windows and Ubuntu (Node 22 and 24, Rust 1.97.0), plus `npm audit` and `cargo audit`.

Current numbers (from an actual run of v0.2.0): **377 Vitest tests and 5 Rust tests, all passing**; coverage on the engine, platform and state code is 98.0 % of lines and 90.4 % of branches. A 2,000-passage story analyses in about 9 ms and a keystroke costs under 2 ms ([docs/PERFORMANCE.md](docs/PERFORMANCE.md)). Details per suite in [docs/TESTING.md](docs/TESTING.md).

Planning, the working agreement and what to build next are in **[docs/ROADMAP.md](docs/ROADMAP.md)** (short version: [FUTURE_ADDONS.md](FUTURE_ADDONS.md)). Contributions: see [CONTRIBUTING.md](CONTRIBUTING.md). Security: see [SECURITY.md](SECURITY.md).

## License

MIT © rrachitp
