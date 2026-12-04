# ADR 0004: Story files are versioned JSON validated by zod

**Status:** accepted (v0.1.0)

## Decision
A story is one JSON document (`*.branchloom.json`) with `schemaVersion`. Everything loaded from disk or imported goes through `parseStory()` (zod validation + migrations). The repository also validates before writing, writes atomically (tmp + rename) and keeps the previous version as `.bak.json`.

## Why
- Human-readable, diff-friendly, easy to back up and to process with the CLI.
- Validation means a damaged or malicious file cannot crash the app; the backup means a crash mid-save cannot lose a story.

## Consequences
- Format changes require a migration and a fixture test (see Definition of Done).
- Images (v0.3) will live next to the JSON in an assets folder, referenced by relative path, not embedded as base64.
