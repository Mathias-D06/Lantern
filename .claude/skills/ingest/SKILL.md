---
name: ingest
description: Ingest raw files from vault/raw/ into the Lantern wiki following AGENTS.md, one lint-checked commit per file. Takes a raw path, nothing (the oldest un-ingested file), or a count.
disable-model-invocation: true
---

Each file is ingested exactly as the **Ingest** section of `AGENTS.md` says; this skill covers only what happens around it.

1. **Clean wiki.** If `git status --porcelain -- vault/wiki/` prints anything, show it and stop.
2. **Pick the files** from the argument:
   - a path under `vault/raw/`: that file, unless a summary's `sources:` already lists it, in which case say it's already ingested and stop;
   - nothing: the first line of `python tools/lint_wiki.py --uningested`;
   - a number N: its first N lines, ingested one at a time in that order.

   When nothing is un-ingested, say so and stop.
3. **Ingest the file**, following `AGENTS.md`: Ingest, Pages, Summaries and orphans, Citations, Speakers, Conflicts. For an imported chat (`raw/claude/…`), every claim passes the Speakers rule: the user's words become facts about the user; Claude's are attributed.
4. **Lint, then commit.** Run `python tools/lint_wiki.py` and fix every error, then commit as Ingest step 7 says. Lint is green when it reports `0 errors`.
   - Still red after two rounds of fixes: stop. Files already committed stay committed. Show the errors, leave this file's changes uncommitted, and ask whether to fix them together or discard them.
5. **Report** for each file: its summary page, the pages created and updated, any conflicts recorded, and lint's warnings.
