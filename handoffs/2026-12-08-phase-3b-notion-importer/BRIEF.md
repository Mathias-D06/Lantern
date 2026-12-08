---
from: lead
to: neon
status: reviewed
base: 613f583
may_read: ["AGENTS.md", "docs/plans/phase-3b.md", "tools/importer_core.py", "tools/import_claude.py", "tools/tests/test_importer_core.py", "tools/tests/make_fixtures.py", "tools/tests/fixtures/notion-export.zip"]
may_write: ["tools/import_notion.py", "tools/tests/test_import_notion.py", "handoffs/2026-12-08-phase-3b-notion-importer/RESULT.md"]
tools_assumed: ["python 3.9+"]
---
# Phase 3b Notion importer

## Goal
Build `tools/import_notion.py`, an importer on the shared core (`tools/importer_core.py`) that reads a Notion "Markdown & CSV" export, plus its tests in `tools/tests/test_import_notion.py`. The rules are in `docs/plans/phase-3b.md`, sections "Importer core (J7)" and "Notion importer (J8)". The core already handles naming, headers, redaction, unchanged and changed snapshots, link and attachment rewriting, dry runs and the report. Your module only turns an export into `Item`s.

## Inputs
1. `AGENTS.md`, then `docs/plans/phase-3b.md`.
2. `tools/importer_core.py`: its docstring is the contract (`SOURCE`, `FOLDER`, `read()`, `Item`, `Entry`, `ExportError`, `lantern:` and `lantern-file:` placeholders).
3. `tools/import_claude.py`: an existing importer on the core; copy its `main()` shape.
4. `tools/tests/test_importer_core.py`: how the core is tested (temporary vaults, `--vault`).
5. `tools/tests/make_fixtures.py` (the Notion part: `notion_files`, `make_notion`) and `tools/tests/fixtures/notion-export.zip`, the fake export to test against. Don't regenerate fixtures.

## What to build
- `SOURCE = "notion-export"`, `FOLDER = "notion"`, `read(export_path)`, and `main(argv=None)` calling `importer_core.run(...)`, runnable as `python tools/import_notion.py <export> [--dry-run] [--vault DIR] [--written FILE]`.
- Input: the export zip; nested `*Part-N.zip` files inside it are opened in place (`zipfile.ZipFile(outer.open(name))`, never read whole into memory); an unzipped export folder works too.
- Export day: the newest zip entry's timestamp (as UTC), or for a folder its newest file's modification time. Every item's single `Entry` has `at` = that time, `speaker` None, `id` = the item id.
- One `document` item per `.md` page. The item id is the 32-hex suffix of the file name, and the title is the name without it. `header={"notion_path": "Home / Projects"}` holds the chain of titles from the top page down to this one.
- A database is one item whose text is its CSV as a markdown table, with the item id from the CSV name. When both `Name <id>.csv` and `Name <id>_all.csv` exist, use `_all`. Each row page (the `.md` files in the database's folder) is its own item.
- Links: a relative link to a page or database in the export becomes `[text](lantern:<id>)`. A `notion.so` URL ending in a 32-hex id becomes `[text](lantern:<id>)` too, so the core keeps only the text when that page wasn't exported. Other `https://` links stay as they are. Notion percent-encodes spaces in link targets.
- Attachments: any other file a page links to (an image or a file in its folder) goes into `Item.attachments` as `(file name, opener)`, where `opener()` opens it from the zip or folder each time it's called. The link becomes `[label](lantern-file:N)` (or `![label](lantern-file:N)`). The core imports supported types and lists the rest as "not imported".
- Any shape you don't recognise (a page name without a 32-hex id, an unreadable zip) raises `ExportError` with a clear message, before anything is written.

## Done when
- `python -m unittest tools/tests/test_import_notion.py` passes, and so does `python -m unittest discover tools/tests` (all existing tests still pass).
- The tests cover, against the fixture zip in a temporary vault: one file per page, row page and database; titles and `notion_path`; `_all.csv` chosen; inter-page links resolved to file paths and the `notion.so` link reduced to its text; the external Wikipedia link kept; `sign.png` imported under `files/` and `budget.xlsx` reported "not imported"; a dry run that writes nothing; a re-run that writes nothing; a changed page (build a modified copy of the export in the test) that writes a new snapshot with `previous:`; an unzipped folder giving the same files; a malformed export failing with exit code 1 and writing nothing.
- `python tools/import_notion.py tools/tests/fixtures/notion-export.zip --dry-run --vault <a temp folder>` prints a sensible report.

## Do not
- Edit anything outside may_write, including this brief, the core, and the fixtures. If the core needs a change, describe it in RESULT.md under `## Not done` instead.
- Run git commands that change the repository.
- Read or write the repository's own vault folder: every test and trial run uses `--vault` with a temporary folder.

## Notes on your tools
- Write `handoffs/2026-12-08-phase-3b-notion-importer/RESULT.md` first, as a stub, and fill it in as you go. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`.
- This is Windows with Python 3.14; run Python as `python`. Use only the standard library.
- Run the tests yourself before finishing and paste the final summary line into RESULT.md.
