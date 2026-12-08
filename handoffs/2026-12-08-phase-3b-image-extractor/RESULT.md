---
status: complete
---
# Phase 3b image extractor — Result

## Done
- Added `extract_image(path)` to `tools/extract.py`, calling the existing `ocr(path)` and `version("tesseract", "--version")` and returning `({"extractor": "tesseract", "tool_version": ...}, [Section(None, text)])`.
- Imported `IMAGE_TYPES` from `importer_core` and registered `extract_image` in `EXTRACTORS` for every extension in `IMAGE_TYPES` (`png`, `jpg`, `jpeg`, `webp`, `tif`, `tiff`, `bmp`). No other changes were needed in `tools/extract.py`.
- Added `tools/tests/test_extract_image.py` covering:
  - Registration of every extension in `IMAGE_TYPES` in `EXTRACTORS`.
  - `extract()` on `tools/tests/fixtures/sign.png` finding `OPEN`, `DAILY`, `NINE`, and `FIVE` (case-insensitive) with `extractor == "tesseract"`, Tesseract's `tool_version`, and a single `Section(None, text)`.
  - CLI extraction on a temporary `--vault` with `raw/photos/sign.png` writing `extracted/photos/sign.png.md` with `source`, `extractor`, `tool_version`, `sha256`, and `size` in the header and a `## Text` section, plus a re-run reporting `Totals: 0 to extract, 1 up to date`.
  - Converting `sign.png` to a JPEG copy via `ffmpeg` (located with `find_tool`) and extracting it with `extract()`.
  - Extracting a blank white PNG (no text) and rendering `## Text\n\n(no text)\n`.
  - Skipping tests with a reason via `@needs("tesseract")` / `@needs("tesseract", "ffmpeg")` when a required tool is missing.
- Ran `C:\Users\mathi\AppData\Local\Python\bin\python.exe -m unittest -v tools/tests/test_extract_image.py` (using the real Python binary because the WindowsApps `python.exe` alias is blocked in this sandbox):
  ```
  Ran 5 tests in 0.723s

  OK
  ```
  (Nothing skipped.)
- Ran `C:\Users\mathi\AppData\Local\Python\bin\python.exe -m unittest discover -v tools/tests`:
  ```
  Ran 101 tests in 19.323s

  FAILED (failures=8)
  ```
  All 93 non-hook tests passed with nothing skipped (`test_extract`: 9/9, `test_extract_image`: 5/5, `test_import_claude`: 21/21, `test_import_gemini`: 14/14, `test_import_notion`: 8/8, `test_importer_core`: 7/7, `test_lint_wiki`: 29/29).

## Not done
- None.

## Could not verify
- `tools/tests/test_hook.py` (8 tests): all 8 failed in `HookTest.setUp` (`self.commit("initial")`) because Git's MSYS2 `sh` cannot run inside the sandbox (`sh -c "echo hi"` exits with status 1 and no output). Please re-run `python -m unittest discover tools/tests` outside the sandbox during review to confirm `test_hook.py` passes alongside the other 93 tests.

## Files changed
- `tools/extract.py`
- `tools/tests/test_extract_image.py`
- `handoffs/2026-12-08-phase-3b-image-extractor/RESULT.md`
