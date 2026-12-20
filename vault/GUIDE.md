---
form: pool
inputs: raw/
derived: wiki/
log: wiki/log.md
extra: ["outputs/", "graph/", "extracted/"]
check: ["{python}", "tools/lint_wiki.py"]
pending: ["{python}", "tools/lint_wiki.py", "--uningested"]
---
# Lantern vault

## Vault

- `vault/raw/` holds the user's originals, in any layout and with any names: text files, PDFs, images (`png jpg jpeg webp tif tiff bmp`), audio (`mp3 m4a wav ogg opus flac`) and video (`mp4 mov mkv webm`). You read, cite and `git add` them; their content, names and locations stay exactly as the user left them. Once a file has been ingested, it is permanent for the user too: a change arrives as a new file.
- Audio, video and everything in `vault/raw/large/` (any other file over 50 MB) are git-ignored; the user backs them up. Never `git add` them. Their extracted text is committed instead and records each original's SHA-256. The pre-commit hook refuses any staged file over 50 MB.
- Importers are the one other way files reach `vault/raw/`: `tools/import_claude.py` (`raw/claude/`), `tools/import_notion.py` (`raw/notion/`) and `tools/import_gemini.py` (`raw/gemini/`), all built on `tools/importer_core.py`. Each runs for real only after the user has seen its `--dry-run` report and said yes; what it writes counts as the user's material. Commit an approved import as its own commit (`import | <source> export YYYY-MM-DD (N files)`), staging exactly the files it lists with `--written`. Every other raw file is the user's own work; you write none by hand.
- A voice note Wisp saves to `vault/raw/notes/` (`YYYY-MM-DD-HHMMSS-voice.md`) after you confirm its exact text on Wisp's confirmation card is your own raw material, like a note you typed (`docs/plans/phase-6.md`, voice-note contract). Ingest it like any other note.
- `vault/extracted/` mirrors `raw/` with the text of each PDF, image, audio and video file: `raw/docs/report.pdf` → `extracted/docs/report.pdf.md`. Only `tools/extract.py` writes there, and only after the user has seen its `--dry-run` list for real files and said yes. Commit an approved run as `extract | N files`, staging the files it lists with `--written`. A PDF's text is under `## Page N` (`(OCR)` for a scanned page), an image's under `## Text`, and a recording's one line per segment, `[HH:MM:SS] text`.
- `vault/wiki/` holds your pages, in one flat folder of lowercase kebab-case `.md` files. You are its only writer. When the user wants to correct or add something, they write a raw note and you ingest it.
- `vault/outputs/` holds query answers worth keeping, named `YYYY-MM-DD-slug.md`.
- `vault/graph/graph.json` is the wiki's graph for the viewer: built by `python tools/build_graph.py`, committed with every wiki change, never edited by hand. `app/` is reserved for the viewer; leave it as it is.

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
- `sources` lists every raw file the page's footnotes cite, and only those, on one line as double-quoted paths. Every page has at least one.
- `group` is one label for clustering the graph, in lowercase kebab-case (`health`, `side-projects`). Reuse a label from the `Groups:` line in `index.md`; add a new one only when none fits.

### Slugs

- A page's filename is its slug: lowercase kebab-case, `.md`.
- People use their full name (`jane-doe`); add a qualifier on a clash (`jane-doe-school`).
- A `source-summary` is `src-` plus the raw file's name without extension, in slug form (lowercase, other characters turned into `-`): `raw/notes/Sleep Notes.md` becomes `src-sleep-notes`. If another raw file's summary already has that name, use the file's path under `raw/` instead: `src-notes-sleep-notes`. If that is taken too (`x.pdf` beside `x.md`), keep the extension: `src-x-pdf`, or `src-notes-x-pdf`.
- Every slug is unique across all of `vault/`, including the basenames of files in `raw/` and `outputs/`, so a link can only resolve one way.
- To rename a page, update every `[[link]]` to it in the same edit and log the rename.
- A slug can't be a Windows device name (`con`, `prn`, `aux`, `nul`, `com1`–`com9`, `lpt1`–`lpt9`) or `guide`.

### Wikilinks

- Link wiki pages with `[[slug]]`, or `[[slug|shown text]]` for different text.
- Wikilinks point only at wiki pages. Raw files are reached through footnotes.
- Before linking, find the existing page or create it in the same pass. Every link resolves.
- A link written in another form, such as `[[Sleep Habits]]`, resolves to the page with that slug form; lint warns, so write the slug itself.

### Markup

- No raw HTML outside code: write `&lt;` for a literal `<`. Links in page text are `http(s):` or `mailto:` only. The viewer shows page text and labels, so these are errors.

### Summaries and orphans

- Every `source-summary` ends with `## Fed into`: one `- [[slug]]` for each page whose `sources:` include its raw file. It is empty only when the file held nothing worth keeping.
- A content page (any type except `source-summary`) is an **orphan** when no other content page links to it. Links from `index.md`, `log.md`, `overview.md` and summaries don't count. Link each new page from at least one related content page.

## Citations

Every claim carries a footnote to the raw file it came from:

```markdown
Short naps cut the afternoon alertness dip.[^1]

[^1]: [raw/2026-11-23-sleep-notes.md](../raw/2026-11-23-sleep-notes.md)
```

- Consecutive sentences from the same raw file may share one footnote. Each paragraph still carries its own.
- Every footnote reference has a definition, every definition is referenced once by label, and each definition is exactly one link to a raw file, written as a relative path (`../raw/…`).
- Only raw files are sources. Pages in `wiki/`, files in `outputs/` and files in `extracted/` are never cited as evidence: cite the raw file the extracted text came from.
- A claim you cannot trace to a raw file stays out of the wiki.

### Pages and times

A footnote to a PDF names the page, and one to audio or video names the time, in seconds, where the cited segment starts:

```markdown
[^1]: [raw/docs/report.pdf, p. 4](../raw/docs/report.pdf#page=4)
[^2]: [raw/audio/memo.m4a, 01:23](../raw/audio/memo.m4a#t=83)
```

- Content pages always give the page or time. A `source-summary` may also cite the whole file without one, for claims about the file itself ("a 40-minute recording of the weekly call"), so a silent recording still gets its summary.
- Images and text files take no locator.
- Each different page or time is its own footnote. `sources:` lists the file without the `#…` part.
- Read the page number or the segment's time from the file's extracted text.

## Speakers

In a source with more than one speaker, such as an imported chat with Claude or Gemini, only the user's own words become facts, and they are facts about the user: what they said, asked, decided, planned or reported. Everything another speaker says, Claude included, is attributed, with the same footnote: "Claude suggested magnesium for sleep (chat, 2026-11-20)." Gemini is attributed the same way. A decision page records the user's choice and attributes the reasoning to whoever gave it.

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

1. Read the raw file, `index.md`, and the last five entries of `log.md`. For a PDF, image, audio or video file, read its text in `vault/extracted/`; if it has none yet, stop and ask the user to approve `tools/extract.py` for it first.
2. Write `src-<name>.md` summarising the file.
3. For every fact worth keeping, update the matching topic, project, person or decision page, or create one. Cite each claim. Record or settle conflicts.
4. Update `index.md` (entries and the `Groups:` line) and, if the big picture changed, `overview.md`.
5. Append the log entry.
6. Run `python tools/lint_wiki.py` and fix every error; the pre-commit hook refuses wiki commits that fail it.
7. Run `python tools/build_graph.py`.
8. Commit: `git add` each wiki file you touched, `vault/graph/graph.json` and the raw file, by explicit path (for a git-ignored audio, video or `raw/large/` file, its extracted file instead), then commit with the log heading as the message (`ingest | raw/path.md`). Leave pushing to the user.

The ingest is done when every page you touched has today's `updated`, lint reports no errors, the graph is rebuilt, and the log entry and commit exist. The pre-commit hook refuses a wiki commit whose `graph.json` doesn't match the wiki.

In Claude Code, the user runs this with `/ingest` (`.claude/skills/ingest/`).

## Edit

Restructuring, renames and lint fixes are edits. Make them with the same rules, append an `edit` log entry, run `python tools/build_graph.py`, and commit the touched files and `vault/graph/graph.json` by explicit path with the log heading as the message.

## Query

Answer from the wiki, linking the pages you used. When the wiki doesn't cover the question, say so and suggest a raw note to add. Save an answer worth keeping to `outputs/` and commit it; log it only if the wiki changed.

## Lint

`python tools/lint_wiki.py` checks the rules above mechanically. **Errors** (layout, frontmatter, footnotes, sources, links, slug clashes, index, summaries, locators: a missing or out-of-range page or time, a locator on a file that takes none, a cited media file with no extracted text; markup: raw HTML, unsafe link schemes, a non-kebab-case `group`, a reserved slug, a page that isn't UTF-8) must be fixed. **Warnings** (raw files not yet ingested, orphans, media not yet extracted or changed since, a cited git-ignored file missing from this disk, a time that doesn't start a transcript segment, a link written in slug form) are work still to do. `--uningested` lists un-ingested raw files, oldest first.

One check needs reading: open `## Conflicts` entries whose settling note has already been ingested.

When asked to lint, run the script, make that check, report each finding with its page, propose fixes, and apply only what the user approves, as an edit. In Claude Code this is `/lint` (`.claude/skills/lint/`).

## Procedures

In Claude Code, `/ingest` and `/lint` launch these; any other agent follows them directly.

### /ingest

Each file is ingested exactly as the **Ingest** section above says; this procedure covers only what happens around it.

1. **Clean wiki.** If `git status --porcelain -- vault/wiki/` prints anything, show it and stop.
2. **Pick the files** from the argument:
   - a path under `vault/raw/`: that file, unless a summary's `sources:` already lists it, in which case say it's already ingested and stop;
   - nothing: the first line of `python tools/lint_wiki.py --uningested`;
   - a number N: its first N lines, ingested one at a time in that order.

   When nothing is un-ingested, say so and stop.
3. **Ingest the file**, following this guide: Ingest, Pages, Summaries and orphans, Citations, Speakers, Conflicts. For an imported chat (`raw/claude/…`, `raw/gemini/…`), every claim passes the Speakers rule: the user's words become facts about the user; Claude's and Gemini's are attributed.
4. **Lint, then commit.** Run `python tools/lint_wiki.py` and fix every error, then build the graph and commit as Ingest steps 7 and 8 say. Lint is green when it reports `0 errors`.
   - Still red after two rounds of fixes: stop. Files already committed stay committed. Show the errors, leave this file's changes uncommitted, and ask whether to fix them together or discard them.
5. **Report** for each file: its summary page, the pages created and updated, any conflicts recorded, and lint's warnings.

### /lint

1. Run `python tools/lint_wiki.py`.
2. For each page with a `## Conflicts` section, check whether an ingested raw note explicitly names one of its claims as settled (this guide, Conflicts).
3. Report three lists, each item with its page and the rule it breaks: **errors**, **warnings**, and **conflicts ready to settle**. If all three are empty, say the wiki is clean and stop.
4. Propose a fix for each error, each settleable conflict and each orphan (a link from a related content page). For un-ingested raw files, suggest `/ingest`. Then stop and wait for the user's approval.
5. Apply only the approved fixes, following the **Edit** section above: append one `edit | lint fixes` log entry, run lint again, run `python tools/build_graph.py`, then commit the touched files and `vault/graph/graph.json` by explicit path with the message `edit | lint fixes`. Show the final lint result.
   - The pre-commit hook refuses any wiki commit while lint reports errors, so the commit needs every error fixed. If approved fixes leave errors behind, say which, and ask whether to fix those too or leave the approved changes uncommitted.
