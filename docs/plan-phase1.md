# Lantern — Phase 1 plan: the vault and its rules

Lantern is a personal second brain in the style of Karpathy's LLM Wiki: you drop original material into `raw/`, and an AI maintains a linked wiki built from it. Phase 1 sets up the vault and the rules only.

## Layout

```text
Lantern/
├── AGENTS.md            # the single rulebook
├── CLAUDE.md            # contains only `@AGENTS.md`
├── .gitignore           # adds vault/.obsidian/
├── .claude/settings.json  # deny Edit/Write on vault/raw/**
├── app/.gitkeep         # empty; Neon builds the viewer later
└── vault/
    ├── raw/.gitkeep     # your original material
    ├── graph/.gitkeep   # empty; contents decided with the viewer
    ├── outputs/.gitkeep # generated answers and reports
    └── wiki/
        ├── index.md     # catalogue of every page, grouped by type
        ├── log.md       # append-only log of every ingest and edit
        └── overview.md  # living summary of the vault
```

`README.md` gets the updated tree.

## raw/

- Text only: markdown or plain text. Web clips and transcripts are converted to markdown before they go in. PDFs, images and audio wait for a later phase.
- You choose the layout and filenames; `YYYY-MM-DD-slug.md` is suggested, subfolders are allowed. Citations use the full path.
- The AI only reads `raw/`. It never creates, edits, renames or deletes anything there.
- Once a file is ingested, nobody renames, deletes or replaces it. A change is a new file.
- Enforcement: deny rules for `Edit` and `Write` on `vault/raw/**` in `.claude/settings.json`. These block Claude's file tools only; shell commands and Neon are bound by the written rule.

## wiki/

- Only the AI writes here. Your corrections and additions go into `raw/` as notes and are ingested.
- Flat folder. Slugs are lowercase kebab-case; people use their full name (`jane-doe`), with a qualifier on a clash (`jane-doe-school`).
- A page is renamed only if every `[[link]]` to it is updated in the same edit and the rename is logged.
- Page types: `topic`, `project`, `person`, `decision`, `source-summary`. Each `source-summary` covers exactly one raw file.
- Required frontmatter on every page except `index.md`, `log.md` and `overview.md`:

  ```yaml
  ---
  type: topic
  created: 2026-11-23
  updated: 2026-11-23
  sources: ["raw/2026-11-23-sleep-notes.md"]
  group: health
  ---
  ```

- `group` is one free-text label per page, used by the viewer to cluster the graph. Reuse an existing label before creating a new one.
- Wiki links are `[[slug]]` or `[[slug|label]]`, between wiki pages only. The vault must open correctly in Obsidian.

## Citations

- Every claim has a footnote linking to its raw file: `Naps cut alertness dips.[^1]` with `[^1]: [raw/2026-11-23-sleep-notes.md](../raw/2026-11-23-sleep-notes.md)`. Consecutive sentences from the same file may share one footnote; a single footnote for a whole page is not enough.
- A page's `sources:` list equals the set of raw files its footnotes cite.
- Only raw files are sources. Files in `outputs/` are never cited; an output worth keeping is folded into wiki pages with the raw citations behind it.
- When a new source contradicts the wiki, both claims stay, each with its source, under a "Conflicts" section on that page. You settle it by writing a raw note.

## Workflow

- **Ingest** runs only when you ask. A raw file is un-ingested if no `source-summary` lists it in `sources:`.
- After each ingest or edit the AI appends to `log.md` (`## [YYYY-MM-DD] ingest | raw/file.md` or `## [YYYY-MM-DD] edit | …`, then bullets naming pages created or updated), updates `index.md` and `overview.md` as needed, and makes one commit whose message matches the log heading. It never pushes.
- **Query** and **lint** are described in a few lines in `AGENTS.md`.

## Git

- `vault/` is committed to the private GitHub repo `Mathias-D06/Lantern`. `vault/.obsidian/` is ignored.

## Not in Phase 1

The importer, the viewer, PDF and audio sources, and what goes into `graph/`.
