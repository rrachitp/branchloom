## What and why

<!-- One or two sentences. Link the roadmap item or issue. -->

## Checklist

- [ ] `npm run check` passes (lint, format, typecheck, tests)
- [ ] `cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test` pass (if Rust changed)
- [ ] New behaviour has tests
- [ ] Story format changes bump `SCHEMA_VERSION` and add a migration + fixture test
- [ ] CHANGELOG.md updated under "Unreleased"
- [ ] docs/ROADMAP.md updated if a roadmap item changed status
