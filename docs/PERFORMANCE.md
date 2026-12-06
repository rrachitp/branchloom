# Performance (H4)

Measured on a generated **2,000-passage** story with 200 codex entries, conditions and effects on every fifth choice, and loops (`tests/helpers/large.ts`). Numbers are averages from one local run of the test suites on the development sandbox (Node 22, 2 CPU cores); your machine will usually be faster. Reproduce with:

```bat
set BRANCHLOOM_PERF_LOG=1 && npx vitest run tests/perf tests/ui/map-model.test.ts --silent=false
```

| Operation | Time | Test limit (CI) |
|---|---:|---:|
| One keystroke edit (`updatePassage`) | 0.32 ms | 10 ms |
| Map rebuild after a keystroke (nodes + edges, cached per passage) | 1.69 ms | 16 ms (one frame) |
| Full story analysis (issues, reachability, expression checks) | 9.09 ms | 150 ms |
| Shortest path to the deepest passage | 0.41 ms | 30 ms |
| Build an AI prompt for the deepest passage | 0.58 ms | 100 ms |
| Save to JSON | 2.14 ms | 100 ms |
| Load and validate the JSON | 11.96 ms | 400 ms |
| 100 random playthroughs | 4.78 ms | 1,500 ms |
| Auto-layout of all 2,000 passages | < 500 ms | 500 ms |

## What keeps it fast
- **Immutable edits with structural sharing.** A keystroke copies one passage and the passages map, not the story.
- **Per-passage node cache** (`src/ui/pages/map/mapModel.ts`). Unchanged passages keep the same React Flow node object, so only the edited card re-renders.
- **Deferred work while typing.** The map and the issues list follow `useDeferredValue(story)`, so React renders the editor first and the map when idle.
- **Only visible map elements render** (`onlyRenderVisibleElements`).
- **Code splitting (H5).** The map (React Flow) and other pages load on first use. Initial JavaScript went from 674 kB to 386 kB.
