---
status: done
---
# Phase 3 — /ingest and /lint

Turn raw files into wiki pages that follow `AGENTS.md`, and check the wiki mechanically. Grill decisions are numbered H1–H8 and Neon's plan-review verdicts follow them in `docs/decisions.md`.

## Scope

- `tools/lint_wiki.py`: standard library only. Runs the mechanical lint checks and lists un-ingested raw files (H1).
- `tools/hooks/pre-commit`: also runs the lint script when a commit touches `vault/wiki/`, refusing the commit on errors (H2).
- `.claude/skills/ingest/SKILL.md` and `.claude/skills/lint/SKILL.md` (H5, H6).
- `AGENTS.md`: the new rules from H3, H4 and the review, written so the script can check them.
- Out of scope: the graph (Phase 4), ingesting your real data (`raw/` is still empty), and semantic checks beyond conflict settlement.

## The lint script (H1)

```bash
python tools/lint_wiki.py [--vault vault]                # full report
python tools/lint_wiki.py [--vault vault] --uningested   # un-ingested raw files, oldest first, one per line
```

Output is one line per finding, `error   <page>: <check>: <detail>` or `warning <page>: <check>: <detail>`, then `Lint: N errors, M warnings`. Exit code 1 if there are errors, else 0. Files are read as UTF-8 with any line endings.

**Errors**

| Check | Rule |
|---|---|
| `layout` | `wiki/` holds only `.md` files and no subfolders. Every filename is lowercase kebab-case, which also rules out case-only clashes on Windows. |
| `frontmatter` | Every page except `index.md`, `log.md` and `overview.md` starts with frontmatter holding all five fields: `type` from the table in `AGENTS.md`; `created` and `updated` as valid `YYYY-MM-DD` dates with `updated` not before `created`; `sources` as a one-line JSON list (parsed with `json.loads`) of at least one vault-relative path, none listed twice; and a non-empty `group`. Frontmatter is never scanned as markdown. |
| `footnotes` | Every `[^n]` reference has a definition, every definition is referenced, and no label is defined twice. Each definition is exactly one markdown link. |
| `sources` | Each link target is a relative path (no leading `/`, drive letter, backslash or URL scheme), percent-decoded and resolved against `wiki/`. It must land inside `raw/` (so `../raw/../wiki/x.md` fails) and the file must exist. The page's `sources:` equals the set of raw files its footnotes cite. |
| `links` | Every `[[slug]]`, `[[slug\|text]]`, `[[slug#heading]]` or `[[slug#heading\|text]]` on every page, special pages included, resolves to `wiki/<slug>.md`. Links inside code spans and fenced code are ignored. |
| `slug` | No wiki slug matches, ignoring case, the stem of any file in `raw/` or `outputs/` (dot-folders excluded). |
| `index` | Every typed page is linked from `index.md`, and its `Groups:` line lists exactly the `group` values in use. `Groups: (none yet)` means no groups. |
| `summary` | A `source-summary` lists exactly one raw file, is named per the summary-name rule, and is the only summary for that raw file. Its `## Fed into` section lists exactly the typed pages whose `sources:` include that raw file. |

**Summary-name rule:** `src-` plus the raw file's stem in slug form (lowercase, each run of other characters turned into `-`). If another raw file's summary already has that name, use `src-` plus the file's path under `raw/`, without extension, in slug form instead. Lint accepts either form for a summary's own source.

**Warnings**

| Check | Rule |
|---|---|
| `uningested` | A raw file (dotfiles like `.gitkeep` excluded) that no `source-summary` lists. |
| `orphan` | A typed page, other than a `source-summary`, that no other non-summary typed page links to. Links from `index.md`, `log.md`, `overview.md` and from summaries' `## Fed into` don't count. Approved at Gate 1; replaces H3's orphan rule. |

**Oldest first** for `--uningested`: by the `YYYY-MM-DD` in the file's name, else the date of the file's first commit (`git log --diff-filter=A`), else its modification date for an uncommitted file. Ties sort by path with the extension removed, in natural order, so a chat's file comes before its `-2`, and `-2` before `-10`.

## The hook (H2)

When any staged path is under `vault/wiki/`, the pre-commit hook:

1. Refuses the commit if `vault/wiki/` has unstaged changes or untracked files, since lint reads the working tree and those would make it check something other than what's being committed.
2. Refuses the commit if a raw file the wiki cites is untracked, since the commit would cite a file the repo doesn't have.
3. Finds Python 3.9+ by actually running a version check with `python3`, `python` or `py -3`, in that order. This skips the Windows Store alias that exists but doesn't run. If none works, it refuses wiki commits and says why.
4. Runs `tools/lint_wiki.py` and refuses the commit if it exits 1, printing the errors. Warnings print but never block.

Commits that touch no wiki file skip lint. The raw/ check keeps running first and no longer ends the hook early when raw/ is untouched. `--no-verify` still skips everything.

## AGENTS.md changes

- **Summaries (H3 and review):** the summary-name rule above. Every `source-summary` ends with `## Fed into`, one `- [[slug]]` per typed page whose `sources:` include its raw file (empty only when the file held nothing worth keeping). The orphan definition from the warning table.
- **Speakers (H4):** in a source with more than one speaker, such as an imported chat, the user's own words are facts about the user (what they said, asked, decided, planned or reported); everything another speaker says, Claude included, is attributed: "Claude suggested magnesium for sleep (chat, 2026-11-20)." A decision page records the user's choice and attributes the reasoning.
- **Pages and footnotes:** `sources` is a one-line list of double-quoted paths with at least one entry; every footnote reference has a definition and each definition is one link to a raw file; `wiki/` holds only lowercase kebab-case `.md` files.
- **Ingest step 6:** run `python tools/lint_wiki.py` before committing and fix every error; the hook refuses the commit otherwise.
- **Skills:** a line pointing at `/ingest` and `/lint`.

## /ingest (H5)

`disable-model-invocation: true`, so only the user starts it.

- Refuses to start if `vault/wiki/` has uncommitted changes.
- `/ingest <raw path>`: ingest that file.
- `/ingest`: list un-ingested files (`--uningested`) and ingest the oldest.
- `/ingest N`: ingest the next N oldest, one at a time, each with its own lint check and commit. If file *k* fails lint, files 1 to *k−1* stay committed; ingest stops, shows the errors, leaves file *k*'s changes uncommitted, and asks whether to fix them or discard them.
- A file already listed in some summary's `sources:` is refused as already ingested.

Each ingest follows the Ingest steps in `AGENTS.md`; the skill points at that section rather than restating it, and adds only the argument handling, the speaker-rule reminder for chats, and the lint run before the commit.

## /lint (H6)

May be run by Claude unprompted, since the report changes nothing.

1. Run `tools/lint_wiki.py`, then read each page's `## Conflicts` and check whether an ingested note explicitly settles a claim there.
2. Report errors, warnings and conflicts ready to settle, each with page and rule.
3. Propose a fix for each error, each settleable conflict and each orphan (a link from a page where it belongs); for un-ingested files, suggest `/ingest`. Then stop.
4. Apply only the approved fixes as one `edit | lint fixes` commit with a log entry, then re-run lint and show the result. Since the hook refuses wiki commits with errors, a fix commit has to clear every error; if approved fixes leave some, ask whether to fix those too or leave the changes uncommitted.

## Tests (H7)

**Lint script:** `tools/tests/test_lint_wiki.py`, stdlib `unittest`, fake vaults in temporary folders.

1. The current empty vault (`Groups: (none yet)`) is clean, and so is a vault with one note, its summary and one topic page; both exit 0.
2. Frontmatter faults are errors: a missing field, an unknown type, an invalid date, `updated` before `created`, malformed or empty `sources`, an empty `group`.
3. Footnote faults are errors: a reference with no definition, a definition with no reference, and a definition that isn't one link.
4. Source faults are errors: a cited file missing from `sources:`, a `sources:` entry nothing cites, a missing raw file, a target outside `raw/`, and a `../raw/../` traversal. Percent-encoded targets resolve.
5. A broken `[[link]]` is an error on any page, special pages included. All four link forms resolve, and links inside code are ignored.
6. A slug equal to a raw or output file's stem is an error.
7. A page missing from `index.md`, and a `Groups:` line that differs from the labels in use, are errors.
8. Summary faults are errors: a wrong name, two sources, two summaries for one raw file, and `## Fed into` missing a citing page or listing a non-citing one. The path-form name is accepted when the stem form is taken.
9. Layout faults are errors: a subfolder, a non-`.md` file, an uppercase filename.
10. Un-ingested raw files are warnings, `.gitkeep` is ignored, and `--uningested` orders by name date, first-commit date, then path, with a base file before its `-2` continuation.
11. A page linked only from `index.md` or a summary's `## Fed into` is an orphan warning; a link from another content page clears it; summaries are never orphans.
12. Warnings alone exit 0; any error exits 1; CRLF files lint the same as LF files.

Added after Neon's code review: a footnote before a colon, duplicate footnote labels, footnotes in code; absolute and backslash targets, duplicate `sources:` entries, odd summary sources (`raw/`, `raw/.`) that must not crash; frontmatter holding `[[`, `[^` or backticks; case-insensitive slug clashes and dot-folders in `outputs/`; an empty `## Fed into` at end of file; self-links and special-page links never clearing orphans; a missing `index.md` or `Groups:` line; natural order for `-10` continuations.

**Hook:** `tools/tests/test_hook.py` runs each case in a throwaway git repo: a wiki commit with a lint error is refused; one with only warnings goes through; one with unstaged or untracked wiki changes is refused; one citing an uncommitted raw file is refused; a commit outside the wiki skips lint; the raw/ protection still holds.

**Skills, end to end:** in a throwaway clone, never the real vault: add a plain raw note and a chat made by running the importer on a fake export, `/ingest` each, then `/lint`. Pass when lint is clean, there is one commit per file, every `## Fed into` is filled, and Claude's statements in the chat are attributed rather than stated as fact.

## Neon (H8)

Neon builds nothing. It reviews this plan (step 4) and the finished diff (step 8). As a cross-check, in the throwaway clone it ingests one sample note by following `AGENTS.md` alone, and the lint script must pass on its result.

## Done means

- All lint-script tests and the importer's tests pass.
- The hook cases behave as listed.
- The end-to-end ingest and lint run passes in the throwaway clone, and Neon's cross-check ingest passes lint.
- Neon's code review is done, accepted points are fixed, and the tests pass again.
- `AGENTS.md`, `README.md` and `docs/roadmap.md` are updated; the real vault is untouched apart from rule files.

## Roadmap entry

- [x] **Phase 3 — /ingest and /lint skills** · `done 2026-11-27`
  Skills that turn raw files into wiki pages following `AGENTS.md`, keep `index.md`, `log.md` and `overview.md` up to date, and run the lint checks.
