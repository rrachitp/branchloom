# Architecture

```mermaid
flowchart TB
  subgraph UI["src/ui (React)"]
    Pages["Pages: Library · Story · Map · Codex · Play · Settings"]
    Store["state/store.ts (zustand)<br/>undo/redo · autosave · toasts"]
    AIHook["state/ai.ts<br/>useAiRunner()"]
    Theme["theme/color.ts<br/>Material You (OKLCH)"]
  end
  subgraph Core["src/core (pure TypeScript)"]
    Model["model.ts (zod)"]
    Ops["ops.ts (immutable edits)"]
    Expr["expr.ts (conditions/effects)"]
    Graph["graph.ts (analysis, paths)"]
    Runtime["runtime.ts (play, saves, play-tester)"]
    Codex["codex.ts (templates, triggers)"]
    Prompt["prompt.ts (context, actions, templates)"]
    Grow["grow.ts (branch drafting + review)"]
    Tools["layout.ts · search.ts · templates.ts"]
    LLM["llm/ (OpenAI-compatible client, SSE, fallback)"]
    IO["io/ (JSON, Twee, HTML)"]
  end
  subgraph Platform["src/platform"]
    Repo["repository.ts<br/>atomic writes + backups"]
    Backends["Tauri fs · IndexedDB · memory"]
  end
  subgraph Rust["src-tauri (Rust)"]
    Keyring["secrets.rs (OS keychain)"]
    Files["files.rs (save/open dialogs)"]
    Sys["system.rs (Windows accent)"]
    Plugins["plugins: fs · http · dialog · opener"]
  end
  Player["src/player (exported HTML reader)"]
  CLI["src/cli (Node CLI)"]

  Pages --> Store --> Ops
  Pages --> AIHook --> Prompt --> LLM
  Store --> Repo --> Backends --> Plugins
  LLM -->|"fetch (Tauri HTTP)"| Plugins
  Pages --> Theme
  Store -.-> Keyring
  Pages -.-> Files
  Player --> Runtime
  CLI --> Graph & IO & Runtime
  Ops --> Model
  Runtime --> Expr
  Graph --> Expr
  Prompt --> Codex & Graph
  Grow --> Prompt
  Pages --> Grow & Tools
```

## Data flow of an edit
1. A component calls `useApp.getState().edit(story => updatePassage(story, id, patch), { coalesceKey })`.
2. `edit` runs the pure op, pushes the old story onto `past` (bounded to 100; typing in one field within 1.2 s is one step), clears `future`, marks the story dirty and (re)starts a 700 ms autosave timer.
3. `saveNow()` is queued on a single promise chain: validate with zod → write `stories/<id>.json.tmp` → copy the current file to `.bak.json` → rename tmp over the file. If the story changed during the write it stays dirty and is saved again.
4. On window close, `onBeforeClose` waits for the flush before destroying the window.

## Data flow of an AI request
1. `AiPanel` calls `useAiRunner().start(story, action)`.
2. `buildPrompt()` builds the system prompt (setup, POV, rating rules) and the context: codex entries triggered by recent text, summaries of earlier passages on the current path, recent passages in full, all trimmed to the token budget.
3. `endpointsFrom()` turns enabled providers into endpoints, reading API keys from the OS keychain.
4. `chatWithFallback()` streams tokens (batched to ~20 UI updates/s), falls back on retryable errors, and is cancelled by the hook's `AbortController` on Stop, on a new run, or on unmount.
5. The result is shown as a draft; only **Accept** changes the story (one undo step).

## Grow branch (v0.2)
`growBranch()` works on a private copy of the story: for each passage (breadth-first) it asks for choice ideas (quick task), then writes the passage behind each choice (prose task), adding drafts to the copy so deeper drafts see the path above them. Requests run one at a time, stop at the passage cap and honour Stop. The UI shows drafts in a review queue; `applyDrafts()` adds only accepted drafts whose ancestors are accepted, to the *current* story, in one `edit()` (one undo step).

## Security model
- **Untrusted inputs:** story files, Twee files, model output, provider error bodies. All story text is rendered through `renderMarkup()` (escape first, then a few safe tags). Exported HTML escapes JSON for `<script>` contexts.
- **No code execution from stories:** conditions/effects are interpreted (ADR 0005).
- **Tauri capabilities:** file access is limited to the app-data folder; user-chosen import/export paths are handled entirely in Rust. HTTP is allowed to any https host and to local/LAN http (validated in the UI). The webview CSP blocks remote scripts.
- **Secrets:** provider keys go to the OS credential store via `secret_get/set/delete` (Rust validates key names). Settings files never contain keys.

## Performance notes
- Map nodes are memoized; positions are local React Flow state during drags and committed once on drag stop.
- `onlyRenderVisibleElements` keeps large maps responsive.
- Expression parsing is cached (LRU, 500 entries).
- Play history is capped at 300 steps; the play-tester drops history entirely.
