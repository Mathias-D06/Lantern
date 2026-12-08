---
from: lead
to: neon
status: reviewed
base: 5622b66
may_read: ["AGENTS.md", "docs/plans/phase-3b.md", "tools/extract.py", "tools/importer_core.py", "tools/tests/test_extract.py", "tools/tests/make_fixtures.py", "tools/tests/fixtures/sign.png"]
may_write: ["tools/extract.py", "tools/tests/test_extract_image.py", "handoffs/2026-12-08-phase-3b-image-extractor/RESULT.md"]
tools_assumed: ["python 3.9+", "tesseract", "ffmpeg"]
---
# Phase 3b image extractor

## Goal
Add the image (OCR) extractor to `tools/extract.py`, plus its tests in `tools/tests/test_extract_image.py`. The rules are in `docs/plans/phase-3b.md`, sections "Extracted text (J3)", "PDFs (J6), images, audio and video (J10)" and "Extractor interface (J7)". The PDF and audio/video extractors, the shared writer and the CLI already exist; an image needs one function and one table entry.

## Inputs
1. `AGENTS.md`, then `docs/plans/phase-3b.md`.
2. `tools/extract.py`: `Section`, `EXTRACTORS`, `ocr()`, `version()`, `find_tool()`, `render()` and `main()`.
3. `tools/importer_core.py`: `IMAGE_TYPES`, the image extensions.
4. `tools/tests/test_extract.py`: how extractors are tested, including skipping when a tool is missing.
5. `tools/tests/make_fixtures.py` (`SIGN`, `draw_text`) and `tools/tests/fixtures/sign.png`. Don't regenerate fixtures.

## What to build
- `extract_image(path)` returning `({"extractor": "tesseract", "tool_version": <tesseract's version line>}, [Section(None, text)])`, using the existing `ocr()` and `version()`.
- Register it in `EXTRACTORS` for every extension in `IMAGE_TYPES`. Change nothing else in `extract.py` unless a test shows a real bug; if you do, explain it in RESULT.md.

## Done when
- `python -m unittest tools/tests/test_extract_image.py` passes with nothing skipped, and so does `python -m unittest discover tools/tests`.
- The tests cover: `extract()` on `sign.png` finds the words OPEN, DAILY, NINE and FIVE (case-insensitive; OCR is fuzzy, so check words, not exact lines); the CLI on a temporary vault with the image under `raw/` writes `extracted/<path>.png.md` with `extractor`, `tool_version`, `sha256` and `size` in its header and a `## Text` section; a re-run reports it up to date; a JPEG copy of the image (make it in the test with `ffmpeg`, found via `find_tool`) extracts too; an image with no text renders `## Text` followed by `(no text)`.
- Tests that need Tesseract or FFmpeg skip with the reason when it's missing, like `test_extract.py` does.

## Do not
- Edit anything outside may_write, including this brief and the fixtures.
- Run git commands that change the repository.
- Read or write the repository's own vault folder: every test uses `--vault` with a temporary folder.

## Notes on your tools
- Write `handoffs/2026-12-08-phase-3b-image-extractor/RESULT.md` first, as a stub, and fill it in as you go. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`.
- This is Windows with Python 3.14; run Python as `python`. Tesseract is at `C:\Program Files\Tesseract-OCR\tesseract.exe`, which `find_tool` already knows.
- Run the tests yourself before finishing and paste the final summary line into RESULT.md.
