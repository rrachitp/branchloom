# Testing

```bat
npm test            :: all Vitest suites (builds the player bundle first)
npm run coverage    :: same, with coverage thresholds (fails below them)
npm run check       :: lint + format check + typecheck + tests
cd src-tauri && cargo test && cargo clippy --all-targets -- -D warnings
```

## Suites (v0.2.0: 377 Vitest tests + 5 Rust tests, all passing)

| File | Tests | What it covers |
|---|---:|---|
| `tests/core/expr.test.ts` | 56 | Condition/effect parsing, precedence, short-circuit, type safety, division by zero, limits, cache, SugarCube printing |
| `tests/core/llm.test.ts` | 49 | SSE parser, streaming, errors, cancellation, idle timeout, **leak checks**, fallback rules, model listing |
| `tests/core/ops.test.ts` | 27 | Immutability, passages, choices, variables, codex, **rename-safe variables (H2)** |
| `tests/core/io.test.ts` | 24 | JSON, Twee import/export, HTML export escaping, **runs the real exported player** |
| `tests/core/prompt.test.ts` | 21 | Path-only context, codex triggers, budget trimming, every AI action, output parsers |
| `tests/core/runtime.test.ts` | 16 | Play, effects, back, endings, bounded history, old-save repair, play-tester |
| `tests/core/grow-templates.test.ts` | 14 | **Grow branch** (BFS drafting, context from drafts, caps, cancel/errors), review queue rules, **prompt templates** and the always-kept safety rules |
| `tests/core/markup-codex.test.ts` | 12 | Markup and XSS escaping, codex triggers |
| `tests/core/updates.test.ts` | 11 | Version comparison, release check |
| `tests/core/graph.test.ts` | 10 | Issues, reachability with cycles, shortest path |
| `tests/core/templates.test.ts` | 8 | Every **story template** is valid, error-free and fully playable (100% coverage, ≥ 2 endings); the dialog card list matches |
| `tests/core/layout.test.ts` | 6 | **Auto-layout**: columns, no overlaps, loops, unreachable passages, branch tidy, 2,000 passages |
| `tests/core/search.test.ts` | 6 | **Search & replace**: fields, match case, whole words, literal queries, caps, codex names never emptied |
| `tests/core/cli.test.ts` | 6 | validate / stats / playtest / export |
| `tests/perf/large-story.test.ts` | 6 | **2,000-passage performance** (see docs/PERFORMANCE.md) |
| `tests/platform/repository.test.ts` | 19 | Atomic writes, backups, recovery, refusing invalid data, path safety |
| `tests/platform/backends.test.ts` | 11 | Tauri glue, IndexedDB backend, browser downloads, close-flush |
| `tests/ui/theme.test.ts` | 25 | OKLCH, **WCAG AA contrast for all 12 accents** |
| `tests/ui/store.test.ts` | 18 | Undo/redo, autosave, serialized saves, **no pending timers left** |
| `tests/ui/app.test.tsx` | 18 | End-to-end v0.1 journeys in jsdom |
| `tests/ui/v02.test.tsx` | 9 | End-to-end v0.2: rename variable, Delete key, Grow branch review + undo, model routing, template editor, Arrange, search/replace, codex jump, story templates |
| `tests/ui/map-model.test.ts` | 5 | Map node cache reuse, edge updates, **keystroke cost on 2,000 passages** |
| `src-tauri` (`cargo test`) | 5 | Secret key validation, Windows accent conversion, atomic export write, binary import rejection |

## Coverage (from `npm run coverage`, v0.2.0)
Measured on `src/core`, `src/cli/cli.ts`, `src/platform`, `src/ui/state`, `src/ui/theme`:
statements 96.6 %, branches 90.4 %, functions 96.2 %, lines 98.0 %.
Thresholds: 85 % lines/functions/statements, 75 % branches.

## Writing tests
- Core code: plain unit tests with `tests/helpers/story.ts` (`sampleStory()` gives a 4-passage story with variables, a condition, an effect and a loop).
- Network: `tests/helpers/fetch.ts` has `fakeFetch`, `sseResponse`, `hangingResponse` (for cancel/timeout).
- UI: render `<App platform={createMemoryPlatform()} />`; call `installDomStubs()` for React Flow. Prefer roles and labels in queries (they double as accessibility checks).
- Every bug fix starts with a failing test.
