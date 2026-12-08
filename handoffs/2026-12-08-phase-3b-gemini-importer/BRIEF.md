---
from: lead
to: neon
status: reviewed
base: 8b0feee
may_read: ["AGENTS.md", "docs/plans/phase-3b.md", "tools/importer_core.py", "tools/import_claude.py", "tools/import_notion.py", "tools/tests/test_importer_core.py", "tools/tests/test_import_claude.py", "tools/tests/make_fixtures.py", "tools/tests/fixtures/gemini-takeout/"]
may_write: ["tools/import_gemini.py", "tools/tests/test_import_gemini.py", "handoffs/2026-12-08-phase-3b-gemini-importer/RESULT.md"]
tools_assumed: ["python 3.9+"]
---
# Phase 3b Gemini importer

## Goal
Build `tools/import_gemini.py`, an importer on the shared core (`tools/importer_core.py`) that reads Google Takeout's "My Activity → Gemini Apps" export in JSON format, plus its tests in `tools/tests/test_import_gemini.py`. The rules are in `docs/plans/phase-3b.md`, sections "Importer core (J7)" and "Gemini importer (J9)". The core already handles naming, headers, redaction, continuations, dry runs and the report. Your module only turns an export into `Item`s.

## Inputs
1. `AGENTS.md`, then `docs/plans/phase-3b.md`.
2. `tools/importer_core.py`: its docstring is the contract (`SOURCE`, `FOLDER`, `read()` returning items or `(items, notes)`, `Item`, `Entry`, `ExportError`).
3. `tools/import_claude.py`: an existing chat importer on the core; copy its `main()` shape. `tools/import_notion.py` is another importer on the core.
4. `tools/tests/test_importer_core.py` and `tools/tests/test_import_claude.py`: how importers are tested (temporary vaults, `--vault`).
5. `tools/tests/make_fixtures.py` (the Gemini part: `gemini_row`, `make_gemini`) and the fake export `tools/tests/fixtures/gemini-takeout/`. Don't regenerate fixtures.

## What to build
- `SOURCE = "gemini-takeout"`, `FOLDER = "gemini"`, `read(export_path)`, and `main(argv=None)` calling `importer_core.run(...)`, runnable as `python tools/import_gemini.py <export> [--dry-run] [--vault DIR] [--written FILE]`.
- Input: a Takeout zip or folder (or the `MyActivity.json` itself). Find the `MyActivity.json` inside a folder whose name contains "Gemini"; the shallowest one wins. If only a `MyActivity.html` is there, raise `ExportError` saying to re-export with the JSON format.
- One `chat` item per UTC day: item id `gemini-YYYY-MM-DD`, title `gemini`. Entries oldest first (Takeout lists newest first). Each turn becomes two entries: speaker `You` with the prompt, then speaker `Gemini` with the reply converted from HTML to plain markdown (paragraphs, line breaks, bold, italics, links as `[text](href)`, lists, code blocks; entities unescaped).
- Entry ids: a hash of the turn's time, prompt and position, where position counts earlier rows with the same time and prompt, so two identical prompts in the same second stay distinct and ids stay stable when a later export adds newer rows. The two entries of a turn get distinct ids (for example `<hash>-p` and `<hash>-r`).
- A row is a turn when it has a reply (`safeHtmlItem` with `html`). Find the prompt by structure, not by the English word "Prompted": for example, strip the leading text that every turn's `title` shares. Say in RESULT.md how you did it and its limits.
- Rows that aren't a turn (feedback, extension use, other activity) are skipped and counted in a report note, e.g. `skipped 2 Gemini activity rows (not a prompt with a reply)`.
- A row whose structure is unfamiliar (not an object, no parseable `time`, a non-string `title`, a malformed `safeHtmlItem`) raises `ExportError` naming the row, before anything is written.

## Done when
- `python -m unittest tools/tests/test_import_gemini.py` passes, and so does `python -m unittest discover tools/tests` (all existing tests still pass).
- The tests cover, against the fixture in a temporary vault: one file per UTC day; `You` and `Gemini` entries in time order; the HTML reply converted (bold, italics, list, link, code, `&amp;`); the two same-second identical prompts both kept; the feedback and extension rows skipped and counted; a zip of the folder giving the same files; a re-run writing nothing; a later export with one more turn writing a continuation with `continues:`; an HTML-only export and a malformed row each failing with exit code 1 and writing nothing; a non-English prefix (build a variant in the test) still finding the prompts.
- `python tools/import_gemini.py tools/tests/fixtures/gemini-takeout --dry-run --vault <a temp folder>` prints a sensible report.

## Do not
- Edit anything outside may_write, including this brief, the core, other importers and the fixtures. If the core needs a change, describe it in RESULT.md under `## Not done` instead.
- Run git commands that change the repository.
- Read or write the repository's own vault folder: every test and trial run uses `--vault` with a temporary folder.

## Notes on your tools
- Write `handoffs/2026-12-08-phase-3b-gemini-importer/RESULT.md` first, as a stub, and fill it in as you go. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`.
- This is Windows with Python 3.14; run Python as `python`. Use only the standard library.
- Run the tests yourself before finishing and paste the final summary line into RESULT.md.
