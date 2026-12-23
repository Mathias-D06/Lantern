---
status: done
---
# Lantern — Phase 1 plan: the vault and its rules

Lantern is a personal second brain in the style of Karpathy's LLM Wiki: you drop original material into `raw/`, and an AI maintains a linked wiki built from it. Phase 1 sets up the vault and the rules only.

Changes after Neon's review are logged in [decisions.md](../decisions.md).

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
- Enforcement: deny rules for `Edit` and `Write` on `vault/raw/**` in `.claude/settings.json`. These block Claude's file tools only; shell commands and Neon are bound by the written rule. The build verifies the deny rules by attempting a write to `vault/raw/` and confirming it is refused.

## Paths

- Every path in `sources:` is relative to `vault/` and uses forward slashes, e.g. `raw/2026/sleep-notes.md`, on every OS.
- In footnote link targets, spaces are written as `%20`, e.g. `(../raw/my%20notes.md)`.

## wiki/

- Only the AI writes here. Your corrections and additions go into `raw/` as notes and are ingested.
- Flat folder. Slugs are lowercase kebab-case; people use their full name (`jane-doe`), with a qualifier on a clash (`jane-doe-school`). A slug must not match the basename of any other file in `vault/` (including `raw/` and `outputs/`), so `[[slug]]` is never ambiguous in Obsidian.
- `source-summary` slugs are `src-` plus the raw file's name without extension (`src-2026-11-23-sleep-notes`).
- A page is renamed only if every `[[link]]` to it is updated in the same edit and the rename is logged.
- Page types: `topic`, `project`, `person`, `decision`, `source-summary`. Every raw file gets exactly one `source-summary`, however short, including correction notes.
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

## index.md

- Opens with a `Groups:` line listing every `group` label in use; this is where the AI looks before choosing a label.
- Then one section per page type, one line per page: `- [[slug]] — one-line summary`.

## Citations

- Every claim has a footnote linking to its raw file: `Naps cut alertness dips.[^1]` with `[^1]: [raw/2026-11-23-sleep-notes.md](../raw/2026-11-23-sleep-notes.md)`. Consecutive sentences from the same file may share one footnote; a single footnote for a whole page is not enough.
- A page's `sources:` list equals the set of raw files its footnotes cite.
- Only raw files are sources. Files in `outputs/` are never cited; an output worth keeping is folded into wiki pages with the raw citations behind it.

## Conflicts

- When a new source contradicts the wiki, both claims stay, each with its source, under a "Conflicts" section on that page.
- A raw note settles a conflict only if it explicitly names the claim it settles. Any other contradicting source is added to the conflict as one more claim.
- On settlement, the AI keeps the settled claim in the page body (cited to the settling note), removes the conflict entry, and logs the resolution in `log.md` naming every source involved. Git keeps the removed text.

## Workflow

- **Ingest** runs only when you ask. A raw file is un-ingested if no `source-summary` lists it in `sources:`.
- Each raw file is its own ingest: one `log.md` entry and one commit per file, even when you ask for several at once.
- After each ingest or edit the AI appends to `log.md` (`## [YYYY-MM-DD] ingest | raw/file.md` or `## [YYYY-MM-DD] edit | …`, then bullets naming pages created or updated), updates `index.md` and `overview.md` as needed, and commits with a message matching the log heading. It never pushes.
- The commit stages only the files that ingest touched, by explicit path (never `git add -A` or `.`), plus the raw file being ingested if it is not yet committed.
- Routine ingests read `index.md` and only the last few entries of `log.md`, not the whole log.
- **Query** answers from the wiki. An answer worth keeping is saved as `outputs/YYYY-MM-DD-slug.md` and committed; it is not logged in `log.md` unless it changes the wiki.
- **Lint** checks, and reports or fixes:
  - every wiki page except the three special pages has valid frontmatter with all five fields and a known `type`;
  - each page's `sources:` equals the raw files its footnotes cite, and every cited raw file exists;
  - every `[[link]]` resolves to a wiki page, and no slug matches another basename in `vault/`;
  - orphan pages (no inbound links, excluding `index.md`);
  - un-ingested raw files;
  - every page is listed in `index.md`, and its `Groups:` line matches the labels in use;
  - no open conflict whose settling note has already been ingested.

## Neon

- The neon skill's brief tells Neon to read and follow `AGENTS.md` before doing anything in the vault.

## Git

- `vault/` is committed to the private GitHub repo `Mathias-D06/Lantern`. `vault/.obsidian/` is ignored.
- Lantern is for personal use only, so the vault stays in this repo with the app code rather than in a separate repo. The repo must never be made public, since the vault is in its history. (Superseded on 2026-12-23 by Y36: a copy without the notes is public.)

## Not in Phase 1

The importer, the viewer, PDF and audio sources, and what goes into `graph/`.

## Roadmap entry

- [x] **Phase 1 — Vault and rules** · `done 2026-11-23`
  Vault folders, `AGENTS.md` rules, `raw/` protection (deny rules and pre-commit hook). Plan: `docs/plans/phase-1.md`.
