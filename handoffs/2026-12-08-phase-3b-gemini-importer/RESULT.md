---
status: complete
---
# Phase 3b Gemini importer — Result

## Done
- Built `tools/import_gemini.py` on `tools/importer_core.py` (`SOURCE = "gemini-takeout"`, `FOLDER = "gemini"`, `read(export_path)`, `main(argv=None)`):
  - Accepts a Takeout zip, an unzipped folder, or a `MyActivity.json` file directly. For folders and zips, ignores `__MACOSX`/`.DS_Store`, prefers files whose immediate parent folder name contains `"gemini"` (case-insensitive) with an ancestor-folder fallback, and picks the shallowest `MyActivity.json`. If only `MyActivity.html` is present (or an `.html`/`.htm` file is passed directly), raises `ExportError` instructing the user to re-export in JSON format.
  - Validates the entire export before any write: requires a top-level JSON array, object rows, non-empty parseable ISO `time` strings, string `title` values, and valid `safeHtmlItem` lists of dicts with string `"html"`. Any unfamiliar row raises `ExportError` naming `row #N`.
  - Treats rows with a non-empty `safeHtmlItem` as turns; rows without `safeHtmlItem` (or with an empty list) are skipped and reported in a note (`skipped N Gemini activity row(s) (not a prompt with a reply)`).
  - Groups turns by UTC day into `chat` items (`id = "gemini-YYYY-MM-DD"`, `title = "gemini"`), sorted oldest first by `(dt, -orig_idx)` so Takeout's newest-first order is reversed cleanly—including for same-second rows.
  - Emits two entries per turn (`You` with the prompt, `Gemini` with the reply), with deterministic IDs `<sha256[:16]>-p` and `<sha256[:16]>-r` hashed from `(stamp(dt), prompt, position)` where `position` counts earlier turns with the same UTC timestamp and prompt, keeping same-second duplicates distinct and IDs stable across later exports.
  - Converts HTML replies to plain Markdown using a stdlib `HTMLParser` tree builder and recursive renderer (paragraphs, `<br>` line breaks, `<b>`/`<strong>`, `<i>`/`<em>`, `<s>`/`<del>`, inline `<code>`, `<pre><code>` fenced code blocks with optional `language-*`, `<a href>` links, ordered/unordered/nested lists, headings, blockquotes, tables, `<hr>`, unescaped entities, `<script>`/`<style>` dropped).
- **Prompt extraction and its limits:** `_shared_title_prefix()` computes the character-wise longest common prefix across all distinct turn `title` strings, then walks backward to the rightmost delimiter boundary (whitespace or `:` / `：`) that still leaves every turn with non-empty text, and strips that prefix from each turn's title. This works across languages without hardcoding `"Prompted "` (tested with English `"Prompted "`, French `"Requête envoyée : "`, and Japanese `"プロンプト："`), and avoids cutting mid-word when prompts share leading characters. Known limits:
  1. **Single-turn or all-identical-title exports:** with fewer than two distinct turn titles, a shared prefix cannot be distinguished from the prompt, so the full `title` is kept as-is (and if a later export adds a second distinct turn, the prefix starts getting stripped and the first turn's ID hash will change, falling back to timestamp comparison in `importer_core`).
  2. **All prompts sharing leading words:** in a tiny export where every prompt happens to start with the same word(s) (e.g. `"Prompted How ..."` on every turn), the shared word(s) are stripped along with the prefix.
  3. **Mixed prefixes in one export:** if a user changed their Google UI language mid-history or some turns use a different action verb/prefix, the common prefix across all turns shrinks to `""` and titles are kept unstripped rather than corrupting prompts.
- Built 13 unit tests in `tools/tests/test_import_gemini.py` covering all items in the brief (fixture UTC-day files, chronological `You`/`Gemini` order, HTML conversion, same-second duplicate prompts, skipped feedback/extension rows and count, zip/folder/json equivalence, idempotent re-run, continuation with `continues:`, same-second continuation ID stability, HTML-only and malformed-row failure with exit code 1 and no writes, French and Japanese non-English prefixes, shallowest-file selection, UTC offset grouping, single-turn behavior, `--dry-run`/`--written`, and extended HTML elements).
- Verified tests and dry run (using `C:\Users\mathi\AppData\Local\Python\bin\python.exe` because the WindowsApps `python.exe` alias is blocked in this sandbox):
  - `python -m unittest tools/tests/test_import_gemini.py`:
    `Ran 13 tests in 0.342s` / `OK`
  - `python tools/import_gemini.py tools/tests/fixtures/gemini-takeout --dry-run --vault <temp>`:
    ```text
    new        raw/gemini/2026/11/2026-11-20-gemini-gemini20.md  (4 messages)
    new        raw/gemini/2026/11/2026-11-21-gemini-gemini20.md  (6 messages)
    skipped 2 Gemini activity rows (not a prompt with a reply)
    Totals: 2 new, 0 continuations, 0 unchanged, 0 empty skipped
    Dry run: nothing written.
    ```

## Not done
- None.

## Could not verify
- `python -m unittest discover tools/tests` ran 95 tests in 18.567s: all 87 non-hook tests passed (including all 13 `test_import_gemini.py` tests and all other importer/core/extractor/lint tests), while the 8 pre-existing tests in `test_hook.py` failed in `setUp` (`self.commit("initial")`, empty output) because running git's shell pre-commit hook fails inside the Windows sandbox. Please re-run `python -m unittest discover tools/tests` outside the sandbox to confirm `test_hook.py` still passes alongside the new tests.

## Files changed
- `tools/import_gemini.py` (created)
- `tools/tests/test_import_gemini.py` (created)
- `handoffs/2026-12-08-phase-3b-gemini-importer/RESULT.md` (created and updated)
