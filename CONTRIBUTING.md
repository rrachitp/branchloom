# Contributing

Thanks for helping! The full working agreement (Definition of Done, conventions, maintenance cadence) is in [docs/ROADMAP.md](docs/ROADMAP.md#2-working-agreement). The short version:

1. Pick an item from the roadmap (or open an issue first for anything new).
2. Branch: `feat/<item-id>-short-name` or `fix/<issue>-short-name`.
3. Write the test first for bug fixes.
4. Keep `src/core` free of React/Tauri/DOM imports (ESLint enforces it).
5. Run before pushing:
   ```bat
   npm run check
   cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test
   ```
6. Update `CHANGELOG.md` (Unreleased) and the roadmap checkbox.
7. Commit with Conventional Commits, e.g. `feat(map): delete passages with the Delete key`.

## Development setup (Windows)
- Node.js 24 LTS, or 22.22.2+ (`winget install OpenJS.NodeJS.LTS`)
- Rust (`winget install Rustlang.Rustup`) and the Visual Studio C++ build tools
- `setup.bat`, then `run.bat` (desktop) or `run_web.bat` (browser)

## Releasing
1. Move "Unreleased" items in `CHANGELOG.md` under a new version heading.
2. Bump the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json` (they must match).
3. Run the manual checklist in the roadmap.
4. `git tag v0.2.0 && git push --tags` → the Release workflow builds the installer into a draft release. Review it and publish.

## Dependency updates
Dependabot opens one grouped PR per month for npm and for Cargo minor/patch versions, and one for GitHub Actions. Merge when CI is green. Major versions of packages are ignored by Dependabot on purpose: plan them as roadmap stories and read the upstream migration guide first. A red cross on a Dependabot PR only means that upgrade does not build; `main` is unaffected.
