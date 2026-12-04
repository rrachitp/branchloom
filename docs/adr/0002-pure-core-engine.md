# ADR 0002: A pure, framework-free core engine

**Status:** accepted (v0.1.0)

## Decision
All story logic lives in `src/core/` as pure TypeScript with no React, DOM or Tauri imports (enforced by an ESLint `no-restricted-imports` rule). Platform differences sit behind `src/platform/platform.ts`.

## Why
- The same code runs in the app, the exported HTML player, the CLI and tests.
- Pure functions on immutable data make undo/redo trivial (keep old references) and make tests fast and deterministic.
- Swapping the UI later (e.g. a mobile layout) does not touch the engine.

## Consequences
- Every edit is `story => newStory`; the store keeps bounded undo stacks of references (cheap structural sharing).
- I/O (fetch, files, keychain) is injected, so LLM and storage code is tested with fakes.
