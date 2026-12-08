# Phase 2 Code Review (Neon)

Reviewed `git diff 8073d2b..HEAD` against `AGENTS.md` and `docs/plans/phase-2.md`. Overall code is clean (`open(..., "x")` and JSON-encoded headers are solid). Ranked findings:

## Bugs

1. **[High] Same-second continuations loop infinitely in `existing_state()` (`tools/import_claude.py:135-147`).**
   `existing_state()` scans `sorted(root.rglob("*.md"))` and updates `newest[cid]` only on strict `at > current["at"]`. When a continuation shares `last_message_at` with its predecessor (Test 13's scenario), `-2.md` sorts before `-3.md` (and an earlier title like `alpha` sorts before `beta`), so the newer file is ignored. Subsequent re-runs re-import those messages into `-4.md`, `-5.md`… indefinitely. **Fix:** select the tip of each conversation's `continues:` chain (not targeted by another file's `continues:`), using `last_message_at` only as tie-breaker.

2. **[High] `ASSIGNMENT` redaction misses JSON-quoted keys (`tools/import_claude.py:34-37`).**
   `\b(password|...|api_key|...)(\s*[:=]\s*)` fails when keys are quoted (`"api_key": "secret123456"`). Because `one_line()` serializes `tool_use` inputs with `json.dumps()`, assignment secrets in tool calls and JSON snippets enter immutable `raw/` files unredacted. Also tighten `Bearer\s+` (`line 31`) to `Bearer[ \t]+` so it cannot cross newlines.

## Deviations from Plan

3. **[Medium] Redaction report omits `kind` and clips late-line matches (`tools/import_claude.py:221,228,261-263`).**
   Plan requires reporting title, `kind`, and redacted line (cut to 100 chars). Slicing `line[:100]` without printing `kind` hides both kind and `[REDACTED:...]` whenever a secret appears past column 100. Checking `"[REDACTED:" in l` also false-positives on literal prose, and multiline titles break one-line output.

4. **[Low] `--written` writes absolute resolved paths (`tools/import_claude.py:275`).**
   Plan specifies vault paths; resolved absolute paths can fail `git add --pathspec-from-file` on Windows across symlinks or drive-case differences, and `args.written.parent` is not created if missing.

## Risks

5. **[Medium] Partial schema validation (`tools/import_claude.py:92-113,170-195`).**
   `render_message()` runs outside `try/except ExportError`: non-list `content`, non-dict `attachments`/`files` items, or non-string fields raise uncaught exceptions. `m["uuid"]` is not coerced to `str` (unlike `c["uuid"]`), `c["uuid"][:8]` is unsanitized for filenames, and `read_export()` picks an arbitrary `rglob`/zip match without preferring root `conversations.json` or skipping `__MACOSX/`.

## Missing Tests (`tools/tests/test_import_claude.py`)

- Re-run after a 2nd/3rd same-second continuation and after a title change (catches #1).
- JSON-quoted assignment secrets in `tool_use` inputs and prose (catches #2).
- Secrets past column 100 on long lines (catches #3).
- `new_messages()` timestamp fallback when `last_message_id` is absent (deleted/branched message).
- Non-UTC offsets crossing UTC day/month boundaries, nested zips, and non-importer `.md` files in `vault/raw/claude/`.
