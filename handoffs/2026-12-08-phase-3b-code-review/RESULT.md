---
status: complete
---

## Done

1. **`tools/importer_core.py` (`run`, L353–365):** `--written` includes git-ignored attachments (audio, video, `raw/large/`). `vault/GUIDE.md` stages imports via `git add --pathspec-from-file=<written>`, which fails on ignored paths and stages nothing. **Change:** omit git-ignored paths from `--written` (still report them on stdout).
2. **`tools/importer_core.py` (`plan_item`, L211–216; `run`, L301–324):** `content_sha256` hashes `body` with unresolved `lantern-file:N` placeholders before attachments are hashed. Replacing an attachment without editing page text marks the page unchanged, so `run` skips its attachments and silently drops the update. **Change:** hash attachments first and fold their hashes into `content_sha256`.
3. **`tools/importer_core.py` (`render`, L267–282):** `ITEM_LINK` and `FILE_LINK` run on all items, including Claude/Gemini chats, silently mangling literal `[x](lantern:id)` or `[x](lantern-file:0)` text. **Change:** restrict `ITEM_LINK` to placeholder-emitting importers/kinds and `FILE_LINK` to items with attachments.
4. **`tools/importer_core.py` (`read_header`, L110; `existing_state`, L157; `plan_item`, L223; `run`, L338):** `existing_state` scans `files/*.md` and `read_header` doesn't catch `UnicodeDecodeError` (not an `OSError`), so one non-UTF-8 `.md` attachment breaks future imports. Header redactions go unreported in dry runs, and text attachments skip redaction. **Change:** skip `files/` in `existing_state`, catch `UnicodeDecodeError`, report header redactions, and decide on redacting text attachments.
5. **`tools/hooks/pre-commit` (L33–39):** Only untracked `vault/extracted/` files (`ls-files --others`) are checked, missing unstaged edits to tracked regenerable extracted files read by `lint_wiki.py`. **Change:** also refuse unstaged changes from `git diff --name-only -- vault/extracted/` on wiki commits.
6. **`tools/lint_wiki.py` (`lint`, L247; `locator_problems`, L165–174):** `unquote(link[1]).partition("#")` decodes `%23` before splitting, breaking `#` filenames. Also, `git_ignored()` matches any `raw/large/` path, letting missing non-media files (`raw/large/x.md`) pass with only a warning. **Change:** partition on `#` before `unquote()`, and error on missing non-media `raw/large/` targets.
7. **`tools/extract.py` (`extract_media`, L135–140; `candidates`, L220–226):** Audio-less videos fail `ffmpeg` instead of writing `(no speech detected)`; bad Whisper JSON raises uncaught `OSError`/`JSONDecodeError`. Explicit CLI paths with unsupported/typoed extensions are silently dropped (exit 0), and default `rglob` scans dot-folders. **Change:** probe audio streams, wrap JSON reads in `ExtractError`, validate explicit paths before filtering, and skip dot-folders.
8. **Missing tests (`tools/tests/`):** `test_importer_core.py` (`--written` with ignored/`raw/large/` attachments, attachment-only update, literal `lantern:` in chats, non-UTF-8 `.md` in `files/`); `test_hook.py` (50 MB staged blob vs working copy, unstaged `vault/extracted/` edit); `test_lint_wiki.py` (`%23` filenames, missing non-media in `raw/large/`).

## Not done
None.

## Could not verify
Test execution (static review only, per `tools_assumed: ["git (read-only)"]`).

## Files changed
- `handoffs/2026-12-08-phase-3b-code-review/RESULT.md`
