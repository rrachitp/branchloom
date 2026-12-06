# Branchloom roadmap and handoff

This file is the single source of truth for where the project stands and what comes next.
It is written so that **any new chat (or contributor) can continue the work in the same way**.

> **Continuing in a new chat?** Attach this file and `GITHUB_PLAYBOOK.md`, then say:
> "Continue Branchloom from docs/ROADMAP.md. Next up: <item id>." The rules in
> [Working agreement](#working-agreement) apply to every change.

---

## 1. Snapshot

| | |
|---|---|
| Repo | `https://github.com/rrachitp/branchloom` (MIT, owner rrachitp) |
| What | Desktop studio for branching CYOA / CHYOA stories with optional AI co-writing (local or free cloud LLMs) |
| Current version | **0.2.0** (Sprint 2: hardening + better writing) |
| Stack | Tauri 2 (Rust shell) + React 19 + TypeScript 6 + Vite 8, React Flow 12 for the map, zustand 5, zod 4 |
| Tests | Vitest 5 + Testing Library (jsdom), `cargo test` for Rust |
| Backlog | Short list in `FUTURE_ADDONS.md`; full plan below |
| Lint/format | ESLint 10 (typescript-eslint, react-hooks), Prettier 3, rustfmt, clippy `-D warnings` |
| CI | `.github/workflows/ci.yml`: web job on ubuntu + windows × Node 22/24 LTS, Rust job (pinned 1.97.0) on ubuntu + windows, `npm audit` + `cargo audit` |
| Release | push tag `vX.Y.Z` → `release.yml` builds the Windows installer into a **draft** GitHub release |
| Target devices | Laptop (Ryzen 7435HS + RTX 4060 8 GB), desktop (Ryzen 7950X + RTX 4070 Ti Super 16 GB), Galaxy S25 (later, v0.4) |

### Commands
```bat
setup.bat        :: once: npm ci + cargo fetch (checks Node/Rust)
run.bat          :: desktop app (npm run tauri dev)
run_web.bat      :: browser version, no Rust needed (npm run dev)
build_exe.bat    :: installer (npm run tauri build)
npm run check    :: lint + format + typecheck + tests  (run before every commit)
npm run coverage :: tests with coverage thresholds
npm run cli -- validate examples/the-lighthouse-keeper.branchloom.json
```

### Where things live
| Path | Contents | Rule |
|---|---|---|
| `src/core/` | Story model (zod), immutable ops, expression language, graph analysis, play runtime, codex, prompt builder + templates, grow branch, layout, search, story templates, LLM client, import/export, update check | **No React, no Tauri, no DOM.** Enforced by ESLint `no-restricted-imports`. |
| `src/platform/` | `Platform` interface: file storage (atomic + backup), secrets, HTTP, dialogs. Tauri, browser (IndexedDB) and memory backends | Only place that imports `@tauri-apps/*` |
| `src/ui/` | React app: `state/` (store, settings, AI hook), `theme/` (Material You colour), `components/`, `pages/` | UI reads state via zustand selectors; edits go through `useApp().edit()` |
| `src/player/` | Stand-alone reader embedded in exported HTML (built to `src/generated/player.js`) | Reuses `src/core/runtime.ts` |
| `src/cli/` | Node CLI (validate, stats, playtest, export) | I/O injected for tests |
| `src-tauri/` | Rust: keyring secrets, Windows accent, save/open dialogs, plugins, capabilities | Least privilege; see `capabilities/default.json` |
| `tests/` | `core/`, `platform/`, `ui/` (store + end-to-end app tests), `helpers/` | Every bug fix gets a test |
| `docs/` | This roadmap, architecture, ADRs, testing, story format, local models guide | Keep in sync with code |

---

## 2. Working agreement

**Process (lightweight agile).** Work is planned as versions (milestones) made of epics; each epic is a set of user stories with acceptance criteria. One story = one branch = one PR. Status is tracked in this file (tick the box when merged) and in `CHANGELOG.md` under "Unreleased".

**Definition of Done** (every story):
1. Acceptance criteria met and demonstrated (screenshot or test).
2. `npm run check` green; Rust: `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test` green.
3. New logic has unit tests; new user flows get a case in `tests/ui/app.test.tsx`.
4. No new `any`, no `eval`, no `dangerouslySetInnerHTML` except with `renderMarkup()` output.
5. Resources are released: every `addEventListener` / timer / `AbortController` has a cleanup path (unmount, `finally`, or dispose). See the leak tests in `tests/core/llm.test.ts` and `tests/ui/store.test.ts`.
6. Story format change → bump `SCHEMA_VERSION`, add a migration in `src/core/io/json.ts`, add a fixture test that opens an old file.
7. Docs updated: this file, `CHANGELOG.md`, and `docs/` pages the change touches.
8. Honest numbers only in README (copy them from an actual test/coverage run).

**Conventions.** Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`). Semantic Versioning. Branch names `feat/<item-id>-short-name`. British/US spelling as already used in the file being edited.

**Maintenance cadence.**
- Monthly: Dependabot opens one grouped minor/patch PR per ecosystem (npm, cargo) and one for GitHub Actions. Merge if CI is green. Major versions of packages are ignored by design; plan them as roadmap items.
- Monthly: `npm outdated`, `cargo outdated`; plan majors as stories (e.g. React Flow 13, TypeScript 7 once typescript-eslint supports it). CI pins Rust (`RUST_TOOLCHAIN` in ci.yml) and tests Node 22/24 LTS; bump on purpose.
- CI runs `npm audit` and `cargo audit`; a new advisory turns the audit job red and is fixed as a P1 item.
- Each release: run the manual test checklist (section 5), update CHANGELOG, tag, review the draft release.

---

## 3. Done

### v0.1.0: Text studio (Sprint 1) ✅
- [x] **Story model** with zod validation, schema versioning and migration hook; repair of dangling references on load.
- [x] **Story map** (React Flow): drag, connect to create choices, double-click to add, minimap, fit, issue badges, start/ending markers. One drag = one undo step.
- [x] **Passage editor**: title, text (`**bold**`, `*italic*`, `{{var}}`), choices (reorder, link, create target), endings, recap, tags/notes (advanced mode), "Play from here".
- [x] **Expression language** for conditions/effects: parser + interpreter (no `eval`), type-safe assignments, length and depth limits, validation with friendly messages.
- [x] **Variables** editor (number / yes-no / text).
- [x] **Analysis**: dead ends, unreachable passages, unlinked/broken choices, bad conditions/effects; clickable issues list.
- [x] **Codex**: built-in types (character, location, faction, item, world rule, free note), user-defined types with custom fields, keyword triggers, "always send", AI flesh-out with "fill empty / replace all".
- [x] **AI co-writer**: continue, suggest choices (pick which to add), write next passage for a choice (auto-linked), rewrite with instruction, recap, bridge two passages. Streaming, Stop, Try again; nothing changes until Accept; each accept is one undo step.
- [x] **Context builder**: setup + triggered codex + summaries of earlier passages on the current path + last passages in full, trimmed to a token budget.
- [x] **Providers**: Ollama, LM Studio, KoboldCpp, llama.cpp, OpenRouter, Groq, Gemini, Cerebras, Mistral, custom; ordered fallback on 429/5xx/network; idle timeout; `<think>` stripping; model list loading; connection test. Keys in OS keychain (Windows Credential Manager) via Rust.
- [x] **Play mode**: reader view, back, restart, 10 save slots per story with repair of old saves, variable inspector, warnings, 300-run random play-tester (coverage, endings, stuck runs, loops).
- [x] **Export/import**: Branchloom JSON, Twine Twee 3 (SugarCube conditions/effects/variables round-trip), single-file HTML player with saves and keyboard shortcuts.
- [x] **Persistence**: atomic writes, automatic `.bak` of the previous version, automatic recovery, refusal to write invalid data, serialized autosave (700 ms debounce), flush on close.
- [x] **UI standard**: Material You dynamic colour (OKLCH, ported from ragdesk), light/dark/system, 12 accents + custom + Windows accent, nav rail with animated pill, cards, chips, toasts, empty states, native title bar follows theme, Ctrl+T.
- [x] **Safety**: Mature rating requires an 18+ confirmation; prompts for mature stories require adult characters; CSP; least-privilege Tauri capabilities; user-chosen files handled only in Rust.
- [x] **CLI**: validate / stats / playtest / export.
- [x] **Updates**: GitHub release check on start (toggle) and in Settings; release workflow; Dependabot.
- [x] 318 automated tests (Vitest) + 5 Rust tests; CI matrix on Windows and Linux.

### v0.1.1: CI fix (Sprint 2) ✅
- [x] Node 20 removed from CI (test tools need Node 22+); newest action majors; Rust pinned; `cargo audit`; monthly grouped Dependabot; `FUTURE_ADDONS.md`.

### v0.2.0: Hardening + better writing (Sprint 2) ✅
- [x] **H2** Rename-safe variables (declaration, conditions, effects, `{{var}}` text; formatting and strings preserved).
- [x] **H3** Delete key on the map (with confirmation; ignored while typing).
- [x] **H4** 2,000-passage performance suite + `docs/PERFORMANCE.md`; per-passage map node cache; deferred map/analysis while typing.
- [x] **H5** Code splitting: initial JS 674 kB → 386 kB.
- [x] **W1** Grow branch with review queue (edit/accept/reject, children follow rejected parents, one undo step, sequential and cancellable).
- [x] **W2** Per-task model routing (prose vs quick tasks).
- [x] **W3** Prompt template editor (advanced mode); safety rules always kept (ADR 0006).
- [x] **W4** Auto-layout (Arrange, Tidy branch) without a new dependency (ADR 0007); stable multi-select.
- [x] **W5** Search & replace across passages, choices and codex.
- [x] **W6** Story templates: Blank, Mystery, Fantasy quest, Romance, Dungeon crawl.
- [x] Node minimum corrected to 22.22.2+/24.15+; 377 Vitest tests + 5 Rust tests.

---

## 4. Next up

Priorities: **P1** = next release, **P2** = soon, **P3** = later. Pick the top unchecked P1 item unless the user says otherwise.

### v0.1.x: Hardening (H1 still open: needs your laptop and PC)
- [ ] **H1. First run on real Windows hardware.** Run `setup.bat` → `run.bat` → `build_exe.bat` on the laptop and desktop; walk the manual checklist (section 5). File bugs as issues. *AC: installer installs and the app passes the checklist on both machines.*
- [x] **H2. Rename-safe variables.** Renaming a variable rewrites conditions, effects and `{{var}}` in text. *AC: unit test renames `gold`→`coins` across a story; undo restores.*
- [x] **H3. Delete key on the map** deletes the selected passage after the existing confirm dialog. *AC: app test.*
- [x] **H4. Large story performance.** Generate a 2,000-passage story; map pans at 60 fps, typing stays under 16 ms per keystroke (memoize analysis per passage, debounce analysis). *AC: benchmark script in `scripts/`, numbers recorded in docs.*
- [x] **H5. Code-split the main bundle** (React Flow and pages lazy-loaded). *AC: initial JS under 400 kB.*

### v0.2: Better writing (done except the P3 items, which move to v0.2.x)
- [x] **W1 (P1). Grow branch.** AI drafts a subtree N levels deep (choices → passages) into a review queue; accept/edit/reject per passage. Respect provider limits (sequential, cancellable, shows token use).
- [x] **W2 (P1). Per-task model routing.** Pick a fast model for suggestions/recaps and a strong model for prose (settings: task → ordered providers).
- [x] **W3 (P2). Prompt templates editor** (advanced mode) with variables like `{{setup}}`, `{{codex}}`, `{{path}}`; reset to default.
- [x] **W4 (P2). Auto-layout** (ELK or dagre) and multi-select move; "tidy branch" action.
- [x] **W5 (P2). Search & replace** across passages and codex; jump to result.
- [x] **W6 (P2). Story templates gallery** for new stories (mystery, romance, dungeon crawl) built from codex templates + skeleton map.
- [ ] **W7 (P3). Reader freeform mode** (CHYOA-style): in Play, the reader types an action; AI writes a new branch that is saved back as a draft for the author.
- [ ] **W8 (P3). Codex interview mode**: AI asks 5 questions, then fills the entry.

### v0.3: Visuals and VN (P1, next)
- [ ] **V1. Story assets.** Per-story `assets/` folder (images, later audio) with import, thumbnails, reference counting; packaged in export.
- [ ] **V2. Image generation** behind the same provider pattern: local ComfyUI / Forge (HTTP API), AI Horde (free, crowd-sourced). Character "look anchor" (tags + seed + reference image) for consistency. Prompt built from codex + passage; editable before generating.
- [ ] **V3. Visual-novel mode** (`mode: 'vn'`): scenes with background, characters on stage (sprite + expression), dialogue lines, choices; VN player with typewriter text, auto/skip, backlog. Separate editor from text mode.
- [ ] **V4. Hybrid mode**: text passages with an illustration panel.
- [ ] **V5. Character card import/export** (SillyTavern Character Card V2/V3 JSON and PNG `tEXt` chunks) into codex entries.
- [ ] **V6 (P3). Ren'Py export** for VN stories.

### v0.4: Everywhere (P2)
- [ ] **M1. Android build** (Tauri 2 mobile) for the Galaxy S25: reader + light editing, touch-friendly map. Platform: keystore-backed secrets plugin, app-private storage.
- [ ] **M2. LAN model access** guide + UI helper ("Find Ollama on my network") so the phone/laptop can use the 4070 Ti Super desktop.
- [ ] **M3. Sync via folder** (user picks a OneDrive/Drive/Dropbox folder; last-writer-wins with conflict copies).
- [ ] **M4. Reader personas** (`{{player}}` name/pronouns stored once, used across stories).

### v0.5: Mature mode and model profiles (P3)
- [ ] **A1. Model profiles**: sampler presets per model (temperature, top-p, min-p, repetition penalty) passed where providers support them; profiles for popular local creative-writing models.
- [ ] **A2. AI Horde text provider** (opt-in workers).
- [ ] **A3. Content tags and warnings** per story; exported player shows a content notice before mature stories; library filter by rating.
- [ ] **A4. Provider policy flags**: mark which providers allow mature content; mature stories are never sent to providers marked "prohibited". Store builds (Play Store) ship with mature mode off.
- Non-negotiable: no sexual content involving minors (age field required for characters in mature stories), no sexual imagery of real people.

### v1.0: Polish (P3)
- [ ] Signed auto-updater (`tauri-plugin-updater` + signing key in CI secrets).
- [ ] Accessibility audit (keyboard-only map editing, screen-reader labels on nodes).
- [ ] i18n scaffolding.
- [ ] Local log file + "Copy diagnostics" button for bug reports.
- [ ] Text-to-speech narration in Play/export.
- [ ] Documentation site (GitHub Pages) with the example story playable.

---

### v0.2.x: Small follow-ups (P2)
- [ ] Keep the Grow branch review queue when switching passages (or warn before discarding).
- [ ] "Continue this branch" quick action on dead-end leaves added by Grow branch.
- [ ] W7 Reader freeform mode and W8 Codex interview mode (P3, from v0.2).

## 5. Manual test checklist (each release)
1. Fresh install via the NSIS installer; app opens, title bar follows dark mode, Windows accent toggle works.
2. Open example story → map shows 8 passages, no issues.
3. Create a story, add 3 passages and choices via drag, set a condition with a variable, play it.
4. Close the window right after typing; reopen → the text is there (flush on close).
5. Ollama on the same PC: Load models, Test, Continue writing, Stop mid-stream, Suggest choices → add, Write next.
6. Ollama on the desktop from the laptop over LAN (`http://192.168.x.x:11434/v1`).
7. A cloud provider with a key: key saved (Credential Manager shows `dev.rrachitp.branchloom`), rate-limit fallback to a second provider.
8. Export HTML → open in Edge from disk → play, save, reload, load. Export Twee → import into Twine 2 (SugarCube) → links/conditions work.
9. Corrupt a story file by hand → app opens the backup and shows a toast.
10. Settings → Updates → Check now.
11. New story from each template → Play → "Run playthroughs" shows 100%.
12. Grow branch (2 levels × 2 choices) with Ollama → reject one draft → its children show "skipped" → Add → Ctrl+Z.
13. Settings → Which model does what: quick tasks to a small model; Suggest choices uses it (check the model chip).
14. Rename a variable on the Story page; conditions and `{{var}}` text follow. Ctrl+Shift+F → replace a word everywhere → Ctrl+Z.

## 6. Known limitations (v0.2.0)
- Windows-only Rust code (registry accent, Credential Manager) compiles and passes clippy on `windows-latest` CI (first confirmed in run 47274501434); it cannot be compiled in the development sandbox.
- Coverage thresholds apply to `core/`, `cli/`, `platform/`, `ui/state`, `ui/theme`; pages are covered by end-to-end tests in jsdom (React Flow canvas dragging is not simulated) and were checked by hand in Chrome against a fake local AI server.
- Grow branch drafts are lost if you select another passage before adding them (the panel is per passage). A warning or a saved queue would help (v0.2.x).
- Leaf passages added by Grow branch are dead ends until you continue them (shown in the issues list, by design).
- Auto-layout reduces but does not minimise crossings in heavily cross-linked stories (ADR 0007).
- No image, VN or mobile support yet (v0.3/v0.4).

## 7. Decision records
See `docs/adr/`. Add a new ADR for any decision that would surprise a future reader (new dependency, format change, security trade-off).
