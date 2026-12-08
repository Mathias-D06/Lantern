---
from: lead
to: neon
status: reviewed
base: 39372c8
may_read: ["AGENTS.md", "docs/plans/phase-3b.md", "docs/decisions.md", "tools/importer_core.py", "tools/import_claude.py", "tools/extract.py", "tools/lint_wiki.py", "tools/hooks/pre-commit", ".gitignore", "vault/GUIDE.md", "README.md", "tools/tests/e2e.py", "tools/tests/"]
may_write: ["handoffs/2026-12-08-phase-3b-code-review/RESULT.md"]
tools_assumed: ["git (read-only)"]
---
# Phase 3b code review, part A: core, extractors, lint, hook and rules

## Goal
Read AGENTS.md and docs/plans/phase-3b.md, then review `git diff 7cb0e7d..HEAD -- tools/importer_core.py tools/import_claude.py tools/extract.py tools/lint_wiki.py tools/hooks/pre-commit .gitignore vault/GUIDE.md README.md tools/tests/e2e.py`. Write a ranked critique: bugs, risks, missing tests, deviations from the plan. Max 400 words.

Part B, the Notion and Gemini importers, is a separate review; leave `tools/import_notion.py` and `tools/import_gemini.py` out. `7cb0e7d` is the Gate 1 commit, so the diff is exactly the Phase 3b build for these files.

## Inputs
1. `AGENTS.md`, then `docs/plans/phase-3b.md` (the plan; "Done means" lists what the build must meet).
2. `docs/decisions.md`, sections "2026-12-08 — Gate 1 for Phase 3b" and "2026-12-08 — Neon's Phase 3b builds": decisions already made, so don't re-raise them.
3. The diff above, one file at a time (`git diff 7cb0e7d..HEAD -- <file>`), in this order: `tools/importer_core.py`, `tools/import_claude.py`, `tools/extract.py`, `tools/lint_wiki.py`, `tools/hooks/pre-commit`, then the rest.
4. For missing tests, list the test names (`git grep -n "def test_" -- tools/tests/`) and open a test file only to settle a specific doubt.

## Done when
- RESULT.md holds the critique: numbered points, most serious first, each naming the file and line or function, what's wrong, and what you'd change. At most 400 words.

## Do not
- Edit anything outside may_write, including this brief and all code.
- Run git commands that change the repository. Read-only ones (`git diff`, `git grep`, `git log`, `git show`) are fine.
- Run the importers or extractor against the repository's own vault folder.

## Notes on your tools
- Write `handoffs/2026-12-08-phase-3b-code-review/RESULT.md` first, as a stub, and add each point as soon as you have it, so a timeout still leaves your findings. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`; put the critique under `## Done`.
- Keep each step small: read one file's diff, note its points, move on. You have about 10 minutes.
