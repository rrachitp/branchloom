# ADR 0005: A small interpreted expression language for conditions and effects

**Status:** accepted (v0.1.0)

## Decision
Choice conditions (`gold >= 10 && hasKey`) and effects (`gold -= 5; hasKey = true`) use a tiny language parsed into an AST and interpreted by `src/core/expr.ts`. No `eval`/`new Function`.

## Why
Stories are shared files. Running JavaScript from them would let a downloaded story execute code. The language is also simpler for writers, gives clear error messages, and maps directly to SugarCube for Twine export.

## Consequences
- Types are enforced (a number variable cannot become text), division by zero is an error, length and nesting are capped.
- Broken logic never crashes play: the choice is hidden or the effect skipped, and a warning is shown in the inspector.
