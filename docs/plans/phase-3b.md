---
status: reviewing
---
# Phase 3b — Full input support, tested on fake data only

PDFs, images, audio and video with page and timestamp citations, plus Notion and Gemini importers, all built and proven on synthetic data before any real material goes in. Grill decisions are numbered J1–J12 and logged in `docs/decisions.md`.

## Scope

- Extraction of PDFs (with OCR for scanned pages), images, audio and video into a regenerable `vault/extracted/` folder, entirely local.
- Page citations for PDFs and timestamp citations for audio and video, understood by `AGENTS.md`, ingest and lint.
- A shared importer core; the Claude importer moved onto it; Notion and Gemini importers built on it.
- Storage rules for large media, and a size guard in the hook.
- Synthetic fixtures, an end-to-end run on fake data, and a "how to add each type" guide in the README.
- Out of scope: the graph (Phase 4), a Vulkan build of whisper.cpp, OCR of video frames, Takeout's HTML format, and any real material.

## Machine and tools (J1, J5, J6)

Extraction targets this laptop: Ryzen AI 9 365, integrated Radeon 880M, Vulkan 1.4. No RX 9070 XT is attached. Installed during the build, after your approval at Gate 1:

| Tool | Source | Used for |
|---|---|---|
| FFmpeg Essentials 9.0.2 | winget `Gyan.FFmpeg.Essentials` | audio and video to 16 kHz mono WAV; making the video fixture |
| Tesseract OCR 5.4 | winget `UB-Mannheim.TesseractOCR` | images and scanned PDF pages |
| Poppler 26.09 | winget `oschwartz10612.Poppler` | `pdftoppm` renders scanned PDF pages for OCR |
| whisper.cpp, official Windows CPU release | `github.com/ggml-org/whisper.cpp` releases | transcription |
| Whisper models `base` (142 MiB), `large-v3-turbo-q5_0` (547 MiB) | Hugging Face `ggerganov/whisper.cpp` | `base` for tests, the other for real files |

`pdftotext` (xpdf 4.06, bundled with Git) is already present. whisper.cpp and the models live in `%LOCALAPPDATA%\Lantern\`, outside the repo. `tools/extract.py` reads `LANTERN_WHISPER` and `LANTERN_WHISPER_MODEL`, defaulting to paths there. A Vulkan build or a bigger GPU later is a change to those two values, not to code. Everything runs locally; nothing is uploaded.

## Media storage (J2)

- PDFs and images are committed like any raw file and get the same permanence protection.
- Audio (`mp3 m4a wav ogg opus flac`) and video (`mp4 mov mkv webm`) under `vault/raw/` are git-ignored by extension. Their extracted transcript is committed, and its header records the original's SHA-256, size and duration.
- Lint warns when a cited audio or video file is missing from disk or its hash no longer matches. A missing git-ignored file is a warning, not the "missing raw file" error, since another clone never has it.
- The pre-commit hook refuses any staged file over 50 MB, measured on the staged blob (`git cat-file -s :path`).
- `vault/raw/large/` is git-ignored too, for anything else over 50 MB, such as a huge PDF. Its files are extracted and hash-recorded like audio.
- Ingest never `git add`s a git-ignored raw file; it commits the extracted file instead.
- You back up audio and video originals yourself, for example with OneDrive; GitHub doesn't hold them.

## Extracted text (J3)

- `vault/extracted/` mirrors `raw/`: `raw/docs/report.pdf` → `extracted/docs/report.pdf.md`.
- Only `tools/extract.py` writes there. Files can be regenerated, so the raw/ hook doesn't protect them; they are committed so ingest and lint work without re-running Whisper.
- Header, as JSON values like the importer headers: `source` (the raw path), `sha256`, `size`, `extractor`, `tool_version`, `model` (audio and video), `language` (audio and video), `extracted_at`, and `pages` or `duration`.
- Body: PDFs `## Page 1`, `## Page 2 (OCR)` …; images `## Text`; audio and video one line per segment, `[00:01:23] text`. A recording with no speech says so in its body.
- `python tools/extract.py [--vault DIR] [--dry-run] [--written FILE] [raw paths…]` extracts every raw PDF, image, audio or video file whose extraction is missing or whose hash has changed, prints what it wrote, and lists the written files in `--written` for `git add --pathspec-from-file`. You approve extraction of real files the same way as imports, after a dry run; an approved run is committed as `extract | N files`.

## Citations (J4)

- PDF: `[^1]: [raw/docs/report.pdf, p. 4](../raw/docs/report.pdf#page=4)`.
- Audio and video: `[^2]: [raw/audio/memo.m4a, 01:23](../raw/audio/memo.m4a#t=83)`, seconds from the cited segment's start.
- Images and text files: no locator.
- **Decided at Gate 1 (2026-12-08): yes** (changes your Q4 answer): a `source-summary` may also cite a PDF, audio or video file without a locator, for claims about the whole file ("a 40-minute recording of the weekly call"). Content pages always need locators. This is what lets a silent recording, which has no segment to point at, still get its required summary.
- `#t=S` must lie within the recording's duration (error); a time that doesn't fall on a transcript segment is a warning, so regenerating a transcript with another Whisper model can't break existing citations.
- `sources:` lists files without the fragment. Each different page or time is its own footnote.
- Ingest reads a media file's extracted text and cites the raw file with the locator.

## PDFs (J6), images, audio and video (J10)

- **PDF:** page count from Poppler's `pdfinfo`, then `pdftotext -f N -l N` per page. A page with fewer than 20 non-whitespace characters (blank, or only a header, page number or watermark) is rendered with `pdftoppm` and read by Tesseract, and marked `(OCR)`.
- **Image:** Tesseract over `png jpg jpeg webp tif tiff bmp`.
- **Audio:** FFmpeg to 16 kHz mono WAV, then whisper.cpp with timestamps; language auto-detected and recorded, never translated.
- **Video:** the same on the soundtrack only. On-screen text is not extracted.

## Importer core (J7)

`tools/importer_core.py` holds everything `tools/import_claude.py` does today: the CLI (`<export> [--dry-run] [--vault] [--written]`), whole-export validation before any write, redaction, naming, JSON headers, never overwriting, and the report. An importer is a small module that provides:

```python
SOURCE = "notion-export"            # header value
FOLDER = "notion"                   # raw/<FOLDER>/YYYY/MM/
def read(export_path) -> list[Item] # raises ExportError on any unexpected shape
```

```python
Entry(id: str, at: datetime, speaker: str | None, text: str)
Item(id: str, title: str, kind: "chat" | "document", entries: list[Entry],
     header: dict = {}, attachments: list[tuple[str, Callable[[], BinaryIO]]] = [])
```

- `chat` items keep today's behaviour exactly: named by the first new entry's date, continuations hold only entries after the newest file's `last_message_id`, linked by `continues:`.
- `document` items are snapshots with exactly one entry (`at` = export time, no speaker, the page's markdown): named by the export day, header `document_id`, `content_sha256` and, for a changed page, `previous:` (the earlier snapshot's path). An unchanged page writes nothing.
- `header` adds importer-specific fields such as `notion_path`.
- **Attachments** are opened only when written, so large files stream instead of sitting in memory. Only supported types are imported (text, PDF, image, audio, video); others are listed in the page's text and the report as "not imported". Each is stored once by content, at `raw/<FOLDER>/files/<sha8>-<name>`, so an unchanged attachment isn't copied again for each snapshot, and the hash prefix keeps its name from clashing with wiki slugs.
- **Links between items** are emitted by `read()` as `lantern:<item id>` placeholders, and the core rewrites them to the final raw paths after naming, so suffixes and unchanged snapshots resolve correctly. Unresolved placeholders keep only their text; ordinary `https://` links are kept as they are.
- `tools/import_claude.py` moves onto the core first, and its 21 existing tests must pass unchanged.

## Extractor interface (J7)

`tools/extract.py` maps extensions to functions `extract(path) -> (meta: dict, sections: list[Section])`, where `Section(locator, text, ocr=False)` and a locator is a page number, `None` for images, or a start time in seconds. The shared code writes the extracted file and its header; an extractor never touches the vault.

## Notion importer (J8)

From a "Markdown & CSV" export zip, with no API keys:

- One `document` item per page; identity is the 32-hex ID suffix, stripped from the title. `notion_path: "Parent / Child / Page"` records the hierarchy.
- Dated by the export day, taken from the zip entries' timestamps.
- A database becomes one item whose body is its CSV as a markdown table; each row page is its own item with its properties. When both `Name <id>.csv` and `Name <id>_all.csv` exist, the `_all` file is used.
- Links to pages in the same export become `lantern:` placeholders for the core; external `https://` links are kept; links to unexported Notion pages keep only their text.
- Attachments go through the core's attachment rules.
- Nested `Part-N.zip` files are read in place. An unzipped export folder is accepted too, dated by its newest file's modification time.

## Gemini importer (J9)

From Google Takeout's "My Activity → Gemini Apps" in JSON format:

- HTML exports are rejected with a message to re-export as JSON.
- One `chat` item per UTC day, with item ID `gemini-YYYY-MM-DD` and title `gemini`; each turn becomes a **You** entry (the prompt) and a **Gemini** entry (the reply, HTML converted to plain markdown). Turn IDs are a hash of time, prompt and position, so identical prompts in the same second stay distinct.
- Rows that aren't a prompt with a reply (feedback, extension use and other activity) are skipped and counted in the report. The prompt is recognised by structure, not by the English "Prompted" prefix, so other interface languages work.
- A row whose structure is unfamiliar stops the run before anything is written. The layout comes from experience rather than published documentation, so your first real dry run confirms it.

## AGENTS.md changes

- **Vault:** `raw/` may hold PDFs, images, audio and video; audio and video stay out of git; `vault/extracted/` is written only by `tools/extract.py`; importers are `tools/import_*.py`, each run for real only after an approved dry run.
- **Citations:** the locator rules above.
- **Ingest:** for a media file, read its extracted text, then cite the raw file with locators; a file that isn't extracted yet is refused until it is. Step 7 stages the extracted file instead of a git-ignored raw file.
- **Summary names:** when two raw files share a stem (`x.pdf`, `x.md`) and the path form is taken too, the name includes the extension: `src-x-pdf`.
- **Speakers:** Gemini is named as another speaker, like Claude.
- **Lint:** the new checks below.

## Lint and hook changes

New **errors:** a content page's footnote to a PDF without `#page=N`, or to audio or video without `#t=S`; a page that doesn't exist; a time outside the recording; a locator on any other file type; a cited media file with no extracted file.

New **warnings:** a raw PDF, image, audio or video file with no extracted file, or whose hash differs from its extracted header; a cited git-ignored file missing from disk; a `#t=S` that falls between transcript segments.

**Hook:** refuses any staged file over 50 MB (staged blob size), and refuses a wiki commit that cites a media file whose extracted file is untracked, as it already does for untracked raw files.

## Fixtures and tests (J11)

`tools/tests/make_fixtures.py` builds every fixture with local tools only and writes it to `tests/fixtures/`, where the results are committed:

- `doc.pdf`: page 1 with a text layer of known words; page 2 an image of known words with no text layer.
- `sign.png`: known words drawn with Windows' .NET graphics.
- `speech.wav`: known sentences spoken by Windows' built-in speech engine; `talk.mp4`: that audio over a plain coloured picture, made with FFmpeg.
- `notion-export.zip`: nested pages, a database with row pages, ID-suffixed names, an attachment, inter-page links and a nested `Part-1.zip`.
- `gemini-takeout/`: a `My Activity/Gemini Apps/MyActivity.json` with several turns over two days.

Tests check that key words appear, and that timestamps fall within one second of where the words are, since OCR and Whisper are not word-perfect. Tests that need an installed tool skip with a reason when it's missing; done requires no skips.

## End to end (J11)

In a throwaway clone, never the real `vault/`: import the fake Claude, Notion and Gemini exports, place the PDF, image, audio and video fixtures in `raw/`, run extraction, ingest one of each type (Claude chat, Notion page, Notion database, Gemini day, PDF, image, audio, video), and run lint. A check script then confirms that each `#page=N` footnote's claim words appear on page N of the extracted text and each `#t=S` footnote's words are in the segment at S. Then the clone is deleted. Nothing synthetic is committed into `vault/`.

Phase 4 must re-run this fake-data run with the graph build added before it can be marked done.

## Neon (J12)

- Claude builds first: the importer core and Claude refactor, `tools/extract.py`, the PDF and audio/video extractors, the fixtures, the `AGENTS.md`, lint and hook changes, `.gitignore`, the installs, the end-to-end run and the README guide.
- Neon then builds the **Notion importer**, the **Gemini importer** and the **image (OCR) extractor**, each with its tests in one run against the core and fixtures. Claude reviews every diff, runs the tests and fixes or returns what's wrong, at most two rounds per part. Claude commits after review.
- Neon reviews this plan (step 4) and the full diff (step 8).

## Done means

- Every input type passes the end-to-end run on fake data, with citations pointing at the right page or time and lint clean.
- All tests pass with none skipped, the Claude importer's 21 included.
- Both Neon reviews are resolved and logged.
- The README has a short "how to add each type" guide.
- `AGENTS.md`, `docs/roadmap.md` and `docs/decisions.md` are updated, and `vault/` holds no synthetic file.
- Real material waits until you approve a dry run of each real export and of its extraction.

## Roadmap entry

- [ ] **Phase 3b — Full input support, tested on fake data only** · `todo`
  PDFs, images, audio and video, with a regenerable extracted-text folder beside the untouched originals, page citations for PDFs and timestamp citations for audio and video, and `AGENTS.md`, ingest and lint support for both. All extraction runs locally on this PC (AMD RX 9070 XT, so no CUDA). Notion importer (export ZIP of Markdown and CSV, no API keys; nested pages, databases, ID-suffixed names) and Gemini importer (Google Takeout). A decision on how large media is stored in git. Claude designs the `AGENTS.md` changes and a shared importer interface; Neon builds both importers and at least one extractor against it. Tested only on synthetic fixtures in a throwaway vault; no real material goes in until each real export's dry run is approved.
