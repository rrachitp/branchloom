# Testing

```bat
npm test            :: all Vitest suites (builds the player bundle first)
npm run coverage    :: same, with coverage thresholds (fails below them)
npm run check       :: lint + format check + typecheck + tests
cd src-tauri && cargo test && cargo clippy --all-targets -- -D warnings
```

## Suites (v0.1.0: 318 Vitest tests + 5 Rust tests, all passing)

| File | Tests | What it covers |
|---|---:|---|
| `tests/core/expr.test.ts` | 56 | Condition/effect parsing, precedence, short-circuit, type safety, division by zero, length/nesting limits, cache, printing for SugarCube |
| `tests/core/llm.test.ts` | 49 | SSE parser (every chunk split, CRLF, UTF-8 split mid-character), streaming, non-streaming, HTTP error mapping, cancellation, idle timeout, **listener/timer leak checks**, fallback rules, model listing, `<think>` stripping, provider URL validation |
| `tests/core/io.test.ts` | 24 | JSON round-trip, defaults, damaged files, version guards; Twee export/import incl. conditions, effects, variables, special characters; HTML export escaping; **runs the real exported player** in a DOM (play, back, keyboard, saves, XSS attempt) |
| `tests/core/ops.test.ts` | 22 | Immutability, passages, choices, variables, codex templates (lossless delete), duplicate |
| `tests/core/prompt.test.ts` | 21 | Context only from the current path, codex triggering, summaries, token budget trimming, every AI action, output parsers (JSON in prose, lists, titles, fields) |
| `tests/core/runtime.test.ts` | 16 | Play, effects, conditions, back, endings, warnings instead of crashes, bounded history, old-save repair, seeded play-tester |
| `tests/core/markup-codex.test.ts` | 12 | Markup rendering and XSS escaping, codex triggers (whole words, Unicode, regex characters) |
| `tests/core/updates.test.ts` | 11 | Version comparison, release check edge cases |
| `tests/core/graph.test.ts` | 10 | Issues, reachability with cycles, shortest path, 2,000-passage chain |
| `tests/core/cli.test.ts` | 6 | validate / stats / playtest / export, errors and exit codes |
| `tests/platform/repository.test.ts` | 19 | Atomic writes, backups, recovery, refusing invalid data, path traversal, save slots, settings |
| `tests/platform/backends.test.ts` | 11 | Tauri glue (mocked commands), IndexedDB backend, browser downloads (URL revoked), close-flush ordering |
| `tests/ui/theme.test.ts` | 25 | OKLCH round-trips, **WCAG AA contrast for all 12 accents in light and dark** |
| `tests/ui/store.test.ts` | 18 | Lifecycle, undo/redo/coalescing, bounded history, autosave debounce, serialized saves, failed-save recovery, **no pending timers left** |
| `tests/ui/app.test.tsx` | 18 | End-to-end journeys in jsdom: example story, new story, 18+ confirmation, map editing + undo, issues, play-through with saves, play-tester, theme, provider key stored as secret, AI suggestions with a fake streaming server, **AI request aborted on unmount**, readable network errors, codex, export |
| `src-tauri` (`cargo test`) | 5 | Secret key validation, Windows accent conversion, atomic export write, binary import rejection |

## Coverage (from `npm run coverage`, v0.1.0)
Measured on `src/core`, `src/cli/cli.ts`, `src/platform`, `src/ui/state`, `src/ui/theme`:
statements 96.4 %, branches 89.8 %, functions 95.8 %, lines 97.8 %.
Thresholds: 85 % lines/functions/statements, 75 % branches.

## Writing tests
- Core code: plain unit tests with `tests/helpers/story.ts` (`sampleStory()` gives a 4-passage story with variables, a condition, an effect and a loop).
- Network: `tests/helpers/fetch.ts` has `fakeFetch`, `sseResponse`, `hangingResponse` (for cancel/timeout).
- UI: render `<App platform={createMemoryPlatform()} />`; call `installDomStubs()` for React Flow. Prefer roles and labels in queries (they double as accessibility checks).
- Every bug fix starts with a failing test.
