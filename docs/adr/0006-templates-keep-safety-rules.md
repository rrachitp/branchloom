# ADR 0006: Custom prompt templates cannot remove safety rules

**Status:** accepted (v0.2.0)

## Context
W3 lets advanced users rewrite every instruction Branchloom sends to the AI. The system prompt carries the audience-rating rule (all ages / teen / adults only), and codex flesh-out for mature stories requires characters to be adults.

## Decision
Templates are filled with `{{placeholders}}`, but after filling, `systemPrompt()` always appends the rating rule if the template dropped it, and flesh-out always appends the adult-age rule for mature stories. Tests in `tests/core/grow-templates.test.ts` check both.

## Consequences
- Users get full control over wording and context placement (`{{context}}`), without being able to switch off the content rules by accident or on purpose.
- Blank templates fall back to the defaults, so a cleared field never breaks the AI features.
