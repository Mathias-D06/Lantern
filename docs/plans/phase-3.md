# Phase 3 — /ingest and /lint

Turn raw files into wiki pages that follow `AGENTS.md`, and check the wiki mechanically. Grill decisions are numbered H1–H8 and logged in `docs/decisions.md`.

## Scope

- `tools/lint_wiki.py`: standard library only. Runs the six mechanical lint checks and lists un-ingested raw files (H1).
- `tools/hooks/pre-commit`: also runs the lint script when a commit touches `vault/wiki/`, refusing the commit on errors (H2).
- `.claude/skills/ingest/SKILL.md` and `.claude/skills/lint/SKILL.md` (H5, H6).
- `AGENTS.md`: the new rules from H3 and H4, and the frontmatter format the script can parse.
- Out of scope: the graph (Phase 4), ingesting your real data (`raw/` is still empty), and semantic checks beyond conflict settlement.

## The lint script (H1)

```bash
python tools/lint_wiki.py [--vault vault]          # full report
python tools/lint_wiki.py [--vault vault] --uningested   # un-ingested raw files, oldest first, one per line
```

Output is one line per finding, `error   <page>: <check>: <detail>` or `warning <page>: <check>: <detail>`, then `Lint: N errors, M warnings`. Exit code 1 if there are errors, else 0.

**Errors**

| Check | Rule |
|---|---|
| `frontmatter` | Every page in `wiki/` except `index.md`, `log.md` and `overview.md` starts with frontmatter holding all five fields: `type` from the table in `AGENTS.md`, `created` and `updated` as `YYYY-MM-DD`, `sources` as a one-line list of double-quoted vault-relative paths, and a non-empty `group`. |
| `sources` | The page's `sources:` equals the set of raw files its footnote definitions link to (`[^n]: [..](../raw/…)`, `%20` decoded), every cited file exists, and every footnote target is inside `raw/`. |
| `links` | Every `[[slug]]`, `[[slug|text]]` or `[[slug#heading]]` resolves to `wiki/<slug>.md`. |
| `slug` | No wiki slug matches the stem of any file in `raw/` or `outputs/`. |
| `index` | Every typed page is linked from `index.md`, and its `Groups:` line lists exactly the `group` values in use. |
| `summary` | A `source-summary` is named `src-<raw stem>`, lists exactly one raw file in `sources:`, has a `## Fed into` section, and is the only summary for that raw file. |

**Warnings**

| Check | Rule |
|---|---|
| `uningested` | A raw file (dotfiles like `.gitkeep` excluded) that no `source-summary` lists. |
| `orphan` | A typed page, other than a `source-summary`, that no other typed page links to. Links from `index.md`, `log.md` and `overview.md` don't count; `## Fed into` links do (H3). |

"Oldest first" for `--uningested`: the `YYYY-MM-DD` in the file's name when it has one, otherwise the file's modification date; ties by path.

## The hook (H2)

When any staged path is under `vault/wiki/`, the pre-commit hook runs `python tools/lint_wiki.py` and refuses the commit if it exits 1, printing the errors. Warnings print but never block. Commits that touch no wiki file skip lint. If Python can't be found, the hook refuses wiki commits with a message saying so. The raw/ protection is unchanged. `--no-verify` skips the hook.

Lint reads the working tree, not the staged snapshot; that's exact when the whole change is staged, as ingest and edit commits do.

## AGENTS.md changes

- **Fed into (H3):** every `source-summary` ends with `## Fed into`, one `- [[slug]]` per page that ingest created or updated (empty only when the file held nothing worth keeping). Orphan definition as in the warning table.
- **Speakers (H4):** in a source with more than one speaker, such as an imported chat, the user's own words are facts about the user (what they said, asked, decided, planned or reported); everything another speaker says, Claude included, is attributed: "Claude suggested magnesium for sleep (chat, 2026-11-20)." A decision page records the user's choice and attributes the reasoning.
- **Frontmatter format:** `sources` is written on one line as a list of double-quoted paths, as in the existing example.
- **Ingest step 6:** run `python tools/lint_wiki.py` before committing and fix every error; the hook refuses the commit otherwise.
- **Skills:** a line pointing at `/ingest` and `/lint`.

## /ingest (H5)

`disable-model-invocation: true`, so only the user starts it.

- `/ingest <raw path>`: ingest that file.
- `/ingest`: list un-ingested files (`--uningested`) and ingest the oldest.
- `/ingest N`: ingest the next N oldest, one at a time, each with its own lint check and commit; stop at the first one that fails and report why.
- A file that already has a `src-…` page is refused.

Each ingest follows the Ingest steps in `AGENTS.md`; the skill points at that section rather than restating it, and adds only the argument handling, the speaker rule reminder for chats, and the lint run before the commit.

## /lint (H6)

May be run by Claude unprompted, since the report changes nothing.

1. Run `tools/lint_wiki.py`, then read each page's `## Conflicts` and check whether an ingested note explicitly settles a claim there.
2. Report errors, warnings and conflicts ready to settle, each with page and rule.
3. Propose a fix for each error and settleable conflict, then stop.
4. Apply only the approved fixes as one `edit | lint fixes` commit with a log entry, then re-run lint and show the result.

## Tests (H7)

**Lint script:** `tools/tests/test_lint_wiki.py`, stdlib `unittest`, fake vaults in temporary folders.

1. A clean vault with one note, its summary and one topic page reports nothing and exits 0.
2. Each frontmatter fault (missing field, unknown type, bad date, malformed `sources`, empty `group`) is an error.
3. A footnote citing a raw file not in `sources:`, a `sources:` entry no footnote cites, a missing raw file, and a footnote target outside `raw/` are each errors; `%20` targets resolve.
4. A broken `[[link]]` is an error; `[[slug|text]]` and `[[slug#heading]]` resolve.
5. A slug equal to a raw or output file's stem is an error.
6. A page missing from `index.md`, and a `Groups:` line that differs from the labels in use, are errors.
7. A badly named summary, one with two sources, one without `## Fed into`, and two summaries for one raw file are errors.
8. Un-ingested raw files are warnings, `.gitkeep` is ignored, and `--uningested` lists them oldest first.
9. A page linked only from `index.md` is an orphan warning; a `## Fed into` link clears it; summaries are never orphans.
10. Warnings alone exit 0; any error exits 1.
11. The special pages are never checked as typed pages.

**Hook:** in a throwaway clone with the hook installed: a wiki commit with a lint error is refused; a wiki commit with only warnings goes through; a commit outside the wiki skips lint; the raw/ protection still holds.

**Skills, end to end:** in a throwaway clone, never the real vault: add a plain raw note and a chat made by running the importer on a fake export, `/ingest` each, then `/lint`. Pass when lint is clean, there is one commit per file, every `## Fed into` is filled, and Claude's statements in the chat are attributed rather than stated as fact.

## Neon (H8)

Neon builds nothing. It reviews this plan (step 4) and the finished diff (step 8). As a cross-check, in the throwaway clone it ingests one sample note by following `AGENTS.md` alone, and the lint script must pass on its result.

## Done means

- All lint-script tests and the importer's tests pass.
- The hook cases behave as listed.
- The end-to-end ingest and lint run passes in the throwaway clone, and Neon's cross-check ingest passes lint.
- Neon's code review is done, accepted points are fixed, and the tests pass again.
- `AGENTS.md`, `README.md` and `docs/roadmap.md` are updated; the real vault is untouched apart from rule files.
