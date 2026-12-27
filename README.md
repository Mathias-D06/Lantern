# Lantern

**A second brain that looks like one: your notes become a wiki that cites every source, and a graph you can fly through.**

![Loose cells drift together into a brain, which then turns](docs/demo/brain.webp)

<p>
  <img src="docs/demo/sky.webp" width="49%" alt="A page opened in the Constellation style: its links light up as arcs, then the whole sky is back">
  <img src="docs/demo/styles.webp" width="49%" alt="The Galaxy, Black hole, Lantern festival and Topographic styles, one after the other">
</p>

The recordings show 1,500 invented pages, never real notes. To see them yourself, download `lantern.exe` from the
[latest release](https://github.com/Mathias-D06/Lantern/releases/latest) and run it with `--demo`:

```powershell
.\lantern.exe --demo 1500
```

---

Lantern is a personal second brain in the style of an LLM wiki: original material goes into `vault/raw/`, and an AI maintains a linked, fully cited wiki built from it in `vault/wiki/`. It's made for [Claude Code](https://claude.com/claude-code), but any agent that reads `AGENTS.md` can follow the same rules, which are in `vault/GUIDE.md`.

## Start your own

1. Clone this repository and keep your copy **private**: your notes are committed to it. A fork of a public repository is public, so don't put notes in a fork.
2. Run `sh tools/install-hooks.sh` once. Its hooks keep `vault/raw/` files permanent, check every wiki commit, and stop your notes from being pushed to GitHub by accident. To push them to a private repository of your own on purpose, run `git config lantern.pushVault true`.
3. Put a note in `vault/raw/` and run `/ingest` in Claude Code.
4. Open your `vault/` folder in the app (see [The Lantern app](#the-lantern-app)).

Python 3.9 or later is all the wiki tools need. Extracting text from PDFs, images, audio and video also needs Poppler, Tesseract, FFmpeg and whisper.cpp.

## Folder structure

```text
Lantern/
├── .claude/
│   ├── settings.json       # denies Claude's file tools on vault/raw/
│   └── skills/             # /ingest and /lint, which follow vault/GUIDE.md
├── AGENTS.md               # where an agent starts
├── CLAUDE.md               # imports AGENTS.md
├── app/                    # the viewer: Tauri + React + three.js, read-only
│   ├── src/                # the interface; src/graph/ holds the seven graph styles
│   ├── src-tauri/          # the Rust side: the only code that touches files
│   ├── fixtures/           # invented vaults and graphs for development and tests
│   └── tests/              # browser and packaged-app tests
├── tools/
│   ├── hooks/              # pre-commit and pre-push
│   ├── build_graph.py      # the wiki's graph into vault/graph/graph.json
│   ├── extract.py          # PDF, image, audio and video text into vault/extracted/
│   ├── import_claude.py    # imports a Claude.ai export into vault/raw/claude/
│   ├── import_gemini.py    # imports Google Takeout's Gemini activity into vault/raw/gemini/
│   ├── import_notion.py    # imports a Notion export into vault/raw/notion/
│   ├── importer_core.py    # what every importer shares
│   ├── install-hooks.sh    # points git at tools/hooks/
│   ├── lint_wiki.py        # mechanical wiki checks from vault/GUIDE.md
│   ├── make_figures.py     # the constellation data in app/src/graph/
│   └── tests/              # run: python -m unittest discover tools/tests
└── vault/
    ├── GUIDE.md            # vault rules and the ingest, edit, query and lint procedures
    ├── raw/                # your original material; read-only for the AI
    ├── extracted/          # text of raw PDFs, images, audio and video; written by tools/extract.py
    ├── wiki/               # AI-maintained pages, with index.md, log.md and overview.md
    ├── outputs/            # saved query answers
    └── graph/              # graph.json for the viewer; built by tools/build_graph.py
```

## Adding each type of material

Every import and every extraction of real material starts with `--dry-run`. Read the report, and run it for real only if it looks right. Nothing is uploaded: extraction runs on this PC.

| Material | Put it in | Then |
|---|---|---|
| Notes, text files | `vault/raw/` | `/ingest` |
| Voice notes | say "note for Lantern …" to [Wisp](https://github.com/Mathias-D06/Wisp) and confirm the text; it saves to `vault/raw/notes/` | `/ingest` |
| PDF | `vault/raw/` (over 50 MB: `vault/raw/large/`) | extract, then `/ingest` |
| Image (`png jpg jpeg webp tif tiff bmp`) | `vault/raw/` | extract, then `/ingest` |
| Audio (`mp3 m4a wav ogg opus flac`) or video (`mp4 mov mkv webm`) | `vault/raw/` (git-ignored: back these up yourself, e.g. OneDrive) | extract, then `/ingest` |
| Claude.ai export | the zip, anywhere | `python tools/import_claude.py <zip> --dry-run` |
| Notion export ("Markdown & CSV", with subpages) | the zip, anywhere | `python tools/import_notion.py <zip> --dry-run` |
| Gemini (Google Takeout: My Activity → Gemini Apps, **JSON** format) | the Takeout folder or zip, anywhere | `python tools/import_gemini.py <folder> --dry-run` |

Extract text from new PDFs, images, audio and video:

```bash
python tools/extract.py --dry-run
python tools/extract.py --written extracted.txt
```

The extracted text goes to `vault/extracted/`, beside your untouched originals. Wiki pages cite the original file with a page (`#page=4`) or a time in seconds (`#t=83`). Transcription uses whisper.cpp; `LANTERN_WHISPER` and `LANTERN_WHISPER_MODEL` choose the program and the model, which default to `%LOCALAPPDATA%\Lantern\`. The tools it needs: FFmpeg, Tesseract, Poppler and whisper.cpp.

To re-check everything on fake data in a throwaway clone: `python tools/tests/e2e.py setup <dir>`, ingest one file of each type there, then `python tools/tests/e2e.py check <dir>` and `clean <dir>`.

## Building the wiki

In Claude Code, `/ingest` turns the oldest un-ingested raw file into wiki pages (or `/ingest 5`, or `/ingest <path>`), and `/lint` reports problems and fixes the ones you approve. `python tools/lint_wiki.py` runs the checks directly, and `python tools/build_graph.py` rebuilds `vault/graph/graph.json`, which every wiki commit carries (`--check` tests it without writing).

## The Lantern app

A read-only desktop viewer for the vault: a 3D graph, pages with every footnote's source beside them, a dashboard and search. It reads the vault and writes nothing in it. The dashboard's **Today** card shows three of your longest-unvisited pages, a different three each day.

The graph view has seven styles (Neural, Galaxy, Black hole, Lantern festival, Constellation, Topographic and a flat 2D map): **Style** in its toolbar changes the look, the quality and the motion. **List** shows the same pages as a table, **Timeline** plays the graph from its first page to today, and **Focus** (or `F`) hides everything but the map. Pages can be grabbed and thrown, and quality goes from Low to **Extreme**, which needs a strong graphics card. In Neural, 200 pages or more form a brain with a region for each cluster; in Constellation, every cluster is a real constellation for as long as there are any left.

Needs Node, Rust (stable, MSVC) and the Visual Studio C++ build tools. In `app/`:

```bash
npm install                         # once
npx vitest run                      # front-end tests
npx tauri build --no-bundle         # makes src-tauri/target/release/lantern.exe
```

Run `lantern.exe` and choose your `vault/` folder when it asks; it remembers it. `npx tauri dev` opens the fake vault in `app/fixtures/vault/`, never yours. For tests, `lantern.exe --test-mode --vault <folder>` opens any folder without remembering it and only logs instead of opening files or links. `lantern.exe --demo 1500` opens an invented vault of any size and saves nothing. `node tests/readme-demo.mjs` records the pictures at the top again.

## Licence

Lantern is released under the [MIT License](LICENSE). The constellation data made by others keeps its own licences, listed in [THIRD-PARTY.md](THIRD-PARTY.md).
