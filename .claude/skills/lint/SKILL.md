---
name: lint
description: Check the Lantern wiki against AGENTS.md. Runs tools/lint_wiki.py, finds conflicts an ingested note now settles, reports, and applies only the fixes the user approves.
---

1. Run `python tools/lint_wiki.py`.
2. For each page with a `## Conflicts` section, check whether an ingested raw note explicitly names one of its claims as settled (`AGENTS.md`, Conflicts).
3. Report three lists, each item with its page and the rule it breaks: **errors**, **warnings**, and **conflicts ready to settle**. If all three are empty, say the wiki is clean and stop.
4. Propose a fix for each error, each settleable conflict and each orphan (a link from a related content page). For un-ingested raw files, suggest `/ingest`. Then stop and wait for the user's approval.
5. Apply only the approved fixes, following the **Edit** section of `AGENTS.md`: append one `edit | lint fixes` log entry, run lint again, then commit the touched files by explicit path with the message `edit | lint fixes`. Show the final lint result.
   - The pre-commit hook refuses any wiki commit while lint reports errors, so the commit needs every error fixed. If approved fixes leave errors behind, say which, and ask whether to fix those too or leave the approved changes uncommitted.
