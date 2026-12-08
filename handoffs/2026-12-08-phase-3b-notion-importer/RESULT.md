---
status: complete
---

## Done
- Implemented `tools/import_notion.py` on `tools/importer_core.py` (stdlib only):
  - Defines `SOURCE = "notion-export"`, `FOLDER = "notion"`, `read(export_path)`, and `main(argv=None)` calling `importer_core.run(...)`.
  - Reads Notion "Markdown & CSV" export zips, streaming nested `*Part-N.zip` entries in place (`zipfile.ZipFile(outer.open(name))`, never reading part zips whole into memory), as well as unzipped export folders (and folders containing `*Part-N.zip`).
  - Sets the export timestamp (`Entry.at`) to the newest zip entry's UTC timestamp (or newest file modification time for an unzipped folder), with `speaker=None` and `id=item.id`.
  - Emits one `document` `Item` per `.md` page (including database row pages) and per database CSV, extracting the 32-hex ID suffix and stripped title, and recording `header={"notion_path": "Parent / Child / Page"}`.
  - Renders database CSVs as Markdown tables (escaping `|` and newlines); when both `Name <id>.csv` and `Name <id>_all.csv` exist, uses `_all.csv` while resolving links to either path.
  - Rewrites percent-encoded relative links to pages/databases and `notion.so` URLs ending in a 32-hex ID to `[text](lantern:<id>)` (keeping other `http(s)://` links untouched).
  - Rewrites links/images to other files in the export to `[label](lantern-file:N)` / `![label](lantern-file:N)` with lazy stream openers (`_ZipChainStream` closing all zip handles on exit, or `open(path, "rb")` for folders) so `importer_core` handles supported/unsupported attachment rules.
  - Validates the entire export and raises `ExportError` on unrecognized or malformed shapes (missing 32-hex ID on `.md`/`.csv`, duplicate IDs, unreadable zip or nested zip, empty export, missing path) before anything is written.
- Implemented `tools/tests/test_import_notion.py` (8 tests) covering:
  - Fixture zip import into a temporary `--vault`: 5 documents (Home, Projects, Reading list, Deep Work, Atomic Habits) with titles, IDs, `snapshot_at`, and `notion_path`; `_all.csv` chosen; inter-page links resolved; unexported `notion.so` link reduced to text; external Wikipedia link kept; `sign.png` imported under `raw/notion/files/` and `budget.xlsx` reported "not imported"; `--written` listing.
  - `--dry-run` writing nothing; re-run writing nothing (`5 unchanged`).
  - Changed page in a modified copy of the export writing a new snapshot with `previous:` and reusing the unchanged `sign.png`.
  - Unzipped folder producing identical files to the zip export, and folder export using the newest file's mtime.
  - Multi-part zip (`Part-1.zip` + `Part-2.zip`, deflated), CSV cell escaping (`|` and newlines), and exported `notion.so` URL resolution.
  - Malformed exports (`.md` without 32-hex ID, `.csv` without 32-hex ID, corrupt zip, corrupt nested part zip, empty zip, missing path) exiting with code 1 and writing nothing.
- Verified tests and CLI dry run:
  - `python -m unittest -v tools/tests/test_import_notion.py`:
    `Ran 8 tests in 0.465s` / `OK`
  - `python -m unittest tools/tests/test_import_notion.py tools/tests/test_importer_core.py tools/tests/test_import_claude.py`:
    `Ran 36 tests in 0.808s` / `OK`
  - `python tools/import_notion.py tools/tests/fixtures/notion-export.zip --dry-run --vault <temp>`:
    ```text
    new        raw/notion/2026/11/2026-11-20-atomic-habits-5678ef01.md  (document)
    new        raw/notion/2026/11/2026-11-20-deep-work-1234abcd.md  (document)
    new        raw/notion/2026/11/2026-11-20-home-0a1b2c3d.md  (document)
    new        raw/notion/2026/11/2026-11-20-projects-11112222.md  (document)
    new        raw/notion/2026/11/2026-11-20-reading-list-99990000.md  (document)
    file       raw/notion/files/184466e1-sign.png  (9674 bytes)
    not imported "Projects": budget.xlsx
    Totals: 5 new, 0 continuations, 0 unchanged, 0 empty skipped, 1 attachments, 1 not imported
    Dry run: nothing written.
    ```

## Not done
- Nothing remaining for the Notion importer or its tests.

## Could not verify
- `python -m unittest discover tools/tests` ran all 82 tests (`Ran 82 tests in 16.834s` / `FAILED (failures=8)`): all 74 non-hook tests passed (including all 8 new Notion tests and all 66 other existing tests), while the 8 tests in `tools/tests/test_hook.py` failed identically in `setUp` (`self.assertTrue(self.commit("initial"), self.last)`) both before and after our changes due to the sandbox environment blocking hook/git commits in temporary repos. Note also that in this sandbox, `C:\Users\mathi\AppData\Local\Python\bin` had to be prepended to `PATH` because the default `WindowsApps\python.exe` alias is inaccessible inside the sandbox.

## Files changed
- `tools/import_notion.py`
- `tools/tests/test_import_notion.py`
- `handoffs/2026-12-08-phase-3b-notion-importer/RESULT.md`
