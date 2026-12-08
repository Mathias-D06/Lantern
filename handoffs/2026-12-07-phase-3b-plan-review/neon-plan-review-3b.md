# Plan Review: Phase 3b

## Risks

1. **Citation deadlock & fragile `#t=S` lint.** Requiring `#t=S` on an exact transcript segment makes a silent recording impossible to summarize (`AGENTS.md` mandates a `source-summary` citing every raw file). Exact-segment matching also breaks existing citations whenever `vault/extracted/` is regenerated with a different Whisper model/version, contradicting J3.
2. **Git/hook/ingest friction on ignored media.** `AGENTS.md`'s `/ingest` runs `git add` on the raw file (which fails on git-ignored audio/video), `lint_wiki.py` currently errors on missing raw files, and `tools/hooks/pre-commit` does not verify that `vault/extracted/` files backing new citations are committed/clean.
3. **Notion attachments break vault invariants.** Copying attachments into `raw/notion/.../<stem>/<name>` turns unsupported binaries (`.xlsx`, `.svg`, etc.) into permanently un-ingested raw files, risks slug clashes, duplicates unchanged files across snapshots, and `attachments: list[tuple[str, bytes]]` buffers whole media files in RAM.
4. **PDF OCR misses & Notion link-rewrite ordering.** Running OCR only when `pdftotext` yields zero text misses scanned pages with headers, page numbers, or watermarks. Rewriting Notion inter-page links inside `read()` fails because `importer_core` hasn't yet resolved unchanged snapshots or `-2` collision suffixes.

## Missing pieces

1. **Same-stem media summary collisions.** `lint_wiki.py`'s `summary_names()` strips extensions, so `raw/x.pdf` and `raw/x.md` (or `x.png`/`x.wav`) have identical allowed `src-` names.
2. **J12 interface gaps.** `extract() -> (meta, [(locator, str)])` cannot mark `(OCR)` per PDF page; `extract.py` lacks `--written` (needed for Windows `git add --pathspec-from-file`); `Item.id` for Gemini days is unspecified; `document` items don't fit `list[Entry]`.
3. **Gemini Takeout & Notion export quirks.** Unhandled: non-English Gemini prefixes, non-chat activity rows, same-second turns, Notion's duplicate `*_all.csv` database files, and folder-input dates when no zip exists.
4. **50 MB hook specifics.** Should inspect staged blobs (`git cat-file -s :path`), not working-tree files.

## What I'd do differently

1. **Validate `#t=S` within `[0, duration]`** (warn, don't error, if off-segment) and allow locator-free citations for whole-file `source-summary` claims and silent recordings.
2. **Resolve Notion inter-page links in a core post-plan pass**, stream attachments instead of passing `bytes`, and preserve external `https://` URLs.
3. **Trigger PDF OCR below a low character threshold** (e.g., <20 non-whitespace chars) using Poppler's `pdfinfo` for page counts.

## Open questions

1. Should Notion attachments require individual ingestion, or be excluded/exempt for non-supported types?
2. What is the escape hatch for a legitimate >50 MB PDF?
3. In Notion, should external web URLs be kept while only unexported internal links drop to plain text?
