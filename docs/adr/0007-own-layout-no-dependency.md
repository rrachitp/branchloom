# ADR 0007: A small built-in layout instead of ELK or dagre

**Status:** accepted (v0.2.0)

## Decision
W4 auto-layout uses a ~90-line layered layout in `src/core/layout.ts`: breadth-first columns from the root (loops cannot create endless layers), one barycenter pass to reduce crossings, rows centred on the root, unreachable passages in a grid on the right.

## Why
Branching stories are mostly trees with a few loops, so a simple layered layout gives good results. ELK adds about 1.5 MB and a web worker; dagre is unmaintained. Keeping it in the pure core means it is unit-tested, works in the CLI later, and costs no bundle size.

## Consequences
Crossings are reduced but not minimised for heavily cross-linked stories. If that becomes a problem, ELK can be loaded lazily behind the same `layoutStory()` signature.
