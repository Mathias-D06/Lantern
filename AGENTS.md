# Lantern

Lantern is a personal second brain: the user's original material lives in `vault/raw/`, and you maintain a linked wiki built from it in `vault/wiki/`. The wiki's one non-negotiable property is **provenance**: every claim traces back to the raw file it came from. Design history is in `docs/plan-phase1.md` and `docs/decisions.md`.

## Vault

- `vault/raw/` holds the user's originals, as text files in any layout and with any names. You read, cite and `git add` them; their content, names and locations stay exactly as the user left them. Once a file has been ingested, it is permanent for the user too: a change arrives as a new file.
- Importers are the one other way files reach `vault/raw/`. `tools/import_claude.py` adds conversations under `vault/raw/claude/`, and it runs for real only after the user has seen its `--dry-run` report and said yes; what it writes counts as the user's material. Commit an approved import as its own commit (`import | claude export YYYY-MM-DD (N files)`), staging exactly the files it lists with `--written`. Every other raw file is the user's own work; you write none by hand.
- `vault/wiki/` holds your pages, in one flat folder. You are its only writer. When the user wants to correct or add something, they write a raw note and you ingest it.
- `vault/outputs/` holds query answers worth keeping, named `YYYY-MM-DD-slug.md`.
- `vault/graph/` and `app/` are reserved for the viewer; leave them as they are.

## Paths

- Paths in `sources:` are relative to `vault/` and use `/` on every OS: `raw/2026/sleep-notes.md`.
- In a markdown link target, write spaces as `%20`: `(../raw/my%20notes.md)`.

## Pages

Every page except `index.md`, `log.md` and `overview.md` is one of five types:

| `type` | What the page holds |
|---|---|
| `topic` | A subject or idea that recurs across sources. |
| `project` | Something the user is working on: goal, status, people, decisions. |
| `person` | Someone who appears in the sources, and how they relate to the user. |
| `decision` | A choice that was made: what, when, why, and the alternatives. |
| `source-summary` | A summary of exactly one raw file. Every raw file gets one, however short. |

Each of those pages starts with this frontmatter, all five fields required:

```yaml
---
type: topic
created: 2026-11-23
updated: 2026-11-23
sources: ["raw/2026-11-23-sleep-notes.md"]
group: health
---
```

- `created` and `updated` are ISO dates; set `updated` on every edit.
- `sources` lists every raw file the page's footnotes cite, and only those.
- `group` is one free-text label for clustering the graph. Reuse a label from the `Groups:` line in `index.md`; add a new one only when none fits.

### Slugs

- A page's filename is its slug: lowercase kebab-case, `.md`.
- People use their full name (`jane-doe`); add a qualifier on a clash (`jane-doe-school`).
- A `source-summary` is `src-` plus the raw file's name without extension: `src-2026-11-23-sleep-notes`.
- Every slug is unique across all of `vault/`, including the basenames of files in `raw/` and `outputs/`, so a link can only resolve one way.
- To rename a page, update every `[[link]]` to it in the same edit and log the rename.

### Wikilinks

- Link wiki pages with `[[slug]]`, or `[[slug|shown text]]` for different text.
- Wikilinks point only at wiki pages. Raw files are reached through footnotes.
- Before linking, find the existing page or create it in the same pass. Every link resolves.

## Citations

Every claim carries a footnote to the raw file it came from:

```markdown
Short naps cut the afternoon alertness dip.[^1]

[^1]: [raw/2026-11-23-sleep-notes.md](../raw/2026-11-23-sleep-notes.md)
```

- Consecutive sentences from the same raw file may share one footnote. Each paragraph still carries its own.
- Only raw files are sources. Pages in `wiki/` and files in `outputs/` are never cited as evidence.
- A claim you cannot trace to a raw file stays out of the wiki.

## Conflicts

- When a new source contradicts the wiki, keep both claims, each with its footnote, under a `## Conflicts` section on that page.
- A raw note settles a conflict only when it explicitly names the claim it settles. Any other contradicting source joins the conflict as one more claim.
- On settlement, put the settled claim in the page body, cited to the settling note, remove the conflict entry, and name every source involved in the log entry.

## Special pages

- `index.md` opens with `Groups:` followed by every `group` label in use, comma-separated. Then one section per type, one line per page: `- [[slug]] — one-line summary`.
- `log.md` is append-only, newest entry at the bottom. Each entry is a heading, `## [YYYY-MM-DD] ingest | raw/path.md` or `## [YYYY-MM-DD] edit | what changed`, followed by bullets naming each page created, updated or renamed.
- `overview.md` is a short living summary of everything the wiki knows. Rewrite it when an ingest changes the big picture.

## Ingest

Run an ingest only when the user asks. Un-ingested raw files are the ones no `source-summary` lists in `sources:`. Each raw file is its own ingest, even when the user asks for several: repeat these steps per file.

1. Read the raw file, `index.md`, and the last five entries of `log.md`.
2. Write `src-<name>.md` summarising the file.
3. For every fact worth keeping, update the matching topic, project, person or decision page, or create one. Cite each claim. Record or settle conflicts.
4. Update `index.md` (entries and the `Groups:` line) and, if the big picture changed, `overview.md`.
5. Append the log entry.
6. Commit: `git add` each wiki file you touched and the raw file, by explicit path, then commit with the log heading as the message (`ingest | raw/path.md`). Leave pushing to the user.

The ingest is done when every page you touched has today's `updated`, its `sources:` matches its footnotes, every new page is in `index.md`, and the log entry and commit exist.

## Edit

Restructuring, renames and lint fixes are edits. Make them with the same rules, append an `edit` log entry, and commit the touched files by explicit path with the log heading as the message.

## Query

Answer from the wiki, linking the pages you used. When the wiki doesn't cover the question, say so and suggest a raw note to add. Save an answer worth keeping to `outputs/` and commit it; log it only if the wiki changed.

## Lint

When asked to lint, check every item and report each failure with its page:

- Every typed page has all five frontmatter fields and a `type` from the table.
- Each page's `sources:` equals the raw files its footnotes cite, and each cited raw file exists.
- Every `[[link]]` resolves to a wiki page, and no slug matches another basename in `vault/`.
- Orphans: pages with no inbound links, apart from the special pages.
- Raw files with no `source-summary`.
- Every page appears in `index.md`, and the `Groups:` line matches the labels in use.
- Open conflicts whose settling note has already been ingested.

Fix what the user approves, as an edit.
