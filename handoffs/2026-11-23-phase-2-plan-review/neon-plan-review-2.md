# Phase 2 Plan Review (Neon)

## Ranked Risks

- **R1 (High) — Same-day continuation collision:** Paths use `YYYY-MM-DD-<slug>-<id8>.md` and abort if the file exists. Continuing a chat on the same UTC date (or twice on a later date) hits the same path and permanently blocks re-imports unless the title changed.
- **R2 (High) — Redaction gaps and false positives:** Scanning only message text misses secrets in `attachments.extracted_content`, `tool_use` inputs, and titles. Broad `password`/`secret`/`token` regexes corrupt prose/code in immutable `raw/` files, while missing `sk_live_`, `Bearer`/JWT, `AIza`, and `xox*`. First-4-char previews (`AKIA…`, `ghp_…`) cannot distinguish matches in dry runs.
- **R3 (Medium) — Brittle continuation & header parsing:** `created_at > last_message_at` drops same-second messages and misses re-ordered/branched edits. Hand-rolled stdlib YAML parsing also risks breaking on titles with colons, quotes, or newlines.
- **R4 (Medium) — Schema edge cases:** Preferring `content` whenever present drops messages when `content: []` coexists with populated `text`. Null `name`, other `sender` values, and unknown block types are unhandled.

## Missing Pieces

- **M1 — `continues:` path:** A bare filename breaks across `YYYY/MM/` folders and `AGENTS.md`'s vault-relative path rule.
- **M2 — `tool_use` formatting:** No truncation or newline-stripping spec for `<short input>`, risking huge or multiline quotes.
- **M3 — Windows commit scale:** Staging hundreds of files via CLI args can hit Windows command-length limits; needs `--pathspec-from-file`.
- **M4 — Phantom pre-commit hook:** Plan mentions a pre-commit hook, but only `.claude/settings.json` deny rules exist.

## What I'd Do Differently

- **D1 — Collision-safe continuations:** Append `-p2`, `-p3` (or `HHMM`) on same-day continuations and use vault-relative `continues:` paths (`raw/claude/YYYY/MM/...`).
- **D2 — Tighter, wider secret scan:** Scan attachments and tool inputs; restrict generic secret regexes to high-signal token shapes; show masked line context in dry runs.
- **D3 — Robust state & YAML:** Tie-break same-second messages with `last_message_id` and message order; serialize/parse frontmatter strings as JSON strings (valid YAML, exact stdlib parsing).
- **D4 — Safer content extraction:** Fall back to `text` when `content` is empty; emit a placeholder for unknown block types.

## Open Questions

- **Q1:** Should the importer support `--since` to avoid dumping years of old chats at once?
- **Q2:** Is fixing a post-commit, pre-ingest false-positive redaction allowed, or is the file already immutable?
- **Q3:** Should the "pre-commit hook" reference be removed or implemented?
