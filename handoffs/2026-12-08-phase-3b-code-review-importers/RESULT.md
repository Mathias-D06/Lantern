---
status: complete
---
## Done
1. `tools/import_gemini.py` (`_shared_title_prefix`): **Silent prompt corruption.** Scanning backwards from `len(lcp)` strips the longest shared prefix: if all turns start with the same words (`"Prompted Explain X"`, `"Prompted Explain Y"`), real prompt text (`"Explain "`) is permanently deleted from `vault/raw/`. One differing verb prefix also disables stripping for all turns. Fix: snap to the first delimiter (`:`/`：` + space if in `lcp`, else first word+space) and detect the dominant prefix instead of requiring 100% match.
2. `tools/import_notion.py` (`_read_zip_entries`, `_load_export`, `read`): **`.md`/`.csv` attachments abort imports.** Every `.md`/`.csv` is decoded as UTF-8 and forced through `_split_name_id`, though `importer_core.TEXT_TYPES` supports `.md`/`.csv` attachments (including non-UTF-8). Attached `notes.md` or `data.csv` fails the export with "no 32-hex Notion id". Fix: route ID-less `.md`/`.csv` inside ID-suffixed page folders to `files_map` as lazy binary openers; keep rejecting top-level ID-less `.md`/`.csv`.
3. `tools/import_gemini.py` (`read`): **Unfamiliar schemas silently skipped (deviates from J9).** Any dict with string `time` and `title` but no `safeHtmlItem` increments `skipped`, so a renamed reply field or directly passed `Search/MyActivity.json` exits 0 with zero imports. Empty `title` or empty rendered `reply_md` also writes blank turns. Fix: reject unknown row keys, validate Takeout fields, require non-empty `title`, and skip or fail on blank replies.
4. `tools/import_notion.py` (`_read_zip_entries`, `_load_export`, `_normalize_path`): **Duplicate zip paths silently overwrite.** `entries[norm] = ...` clobbers earlier entries across `Part-N.zip` archives, bypassing duplicate-ID checks in `read()`. Internal `./` segments stay unnormalized, breaking link lookup. Fix: normalize with `posixpath.normpath` and raise `ExportError` on duplicate `norm`.
5. `tools/import_notion.py` (`_ZipChainStream`, `_rewrite_links`): **Unhandled zip errors and code-block link mangling.** `_ZipChainStream` leaves `BadZipFile`/`RuntimeError`/`zlib.error` unwrapped, crashing `importer_core.run` on corrupt/encrypted attachments. `_rewrite_links` also rewrites links inside fenced/inline code. Fix: wrap stream zip errors in `ExportError` and skip code spans/fences before substituting links.
6. `tools/import_gemini.py` (`_TreeBuilder.handle_starttag`, `_render_table`): **HTML conversion bugs.** `_AUTO_CLOSE` only checks stack top, so `<li><p>a<li><p>b` pops `p` and nests the second `<li>` (same for `<td>`). `_render_table` uses `_render_inline`, concatenating `<p>` blocks in cells without separators. Fix: close `p` before `_AUTO_CLOSE`, and join cell blocks with `<br>`.
7. **Missing tests** (`tools/tests/test_import_notion.py`, `test_import_gemini.py`): Notion — `.md`/`.csv` attachments, duplicate IDs/paths, page-database ID overlap, corrupt zip attachments, code-block links, unexported relative `.md` links. Gemini — prompts sharing leading words, unknown row keys, non-Gemini JSON file, multiple/empty `safeHtmlItem`, HTML tables, unclosed `<li><p>`.

## Not done
- None.

## Could not verify
- None (dry-ran both importers on fixtures into a temp vault).

## Files changed
- `handoffs/2026-12-08-phase-3b-code-review-importers/RESULT.md`
