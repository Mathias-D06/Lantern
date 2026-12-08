---
from: lead
to: neon
status: reviewed
base: 0f386e3
may_read: ["AGENTS.md", "docs/plans/phase-3b.md", "docs/decisions.md", "tools/importer_core.py", "tools/import_notion.py", "tools/import_gemini.py", "tools/tests/"]
may_write: ["handoffs/2026-12-08-phase-3b-code-review-importers/RESULT.md"]
tools_assumed: ["git (read-only)", "python 3.9+"]
---
# Phase 3b code review, part B: Notion and Gemini importers

## Goal
Read AGENTS.md and docs/plans/phase-3b.md, then review `git diff 7cb0e7d..HEAD -- tools/import_notion.py tools/import_gemini.py`. Write a ranked critique: bugs, risks, missing tests, deviations from the plan. Max 400 words.

Part A (the core, extractor, lint, hook and rules) is already reviewed; don't repeat it. `7cb0e7d` is the Gate 1 commit.

## Inputs
1. `AGENTS.md`, then `docs/plans/phase-3b.md`, sections "Importer core (J7)", "Notion importer (J8)" and "Gemini importer (J9)".
2. `docs/decisions.md`, sections "2026-12-08 — Neon's Phase 3b builds" (rows B1, B2) and "2026-12-08 — Neon's review of the Phase 3b code": decisions already made, so don't re-raise them.
3. `tools/importer_core.py`, for the contract the importers rely on (read only what you need).
4. `tools/import_notion.py`, then `tools/import_gemini.py`.
5. For missing tests, list the test names (`git grep -n "def test_" -- tools/tests/test_import_notion.py tools/tests/test_import_gemini.py`) and open a test only to settle a doubt.
6. Optional: `python tools/import_notion.py tools/tests/fixtures/notion-export.zip --dry-run --vault <a temp folder>` and the same for `tools/import_gemini.py tools/tests/fixtures/gemini-takeout`.

## Done when
- RESULT.md holds the critique: numbered points, most serious first, each naming the file and function, what's wrong, and what you'd change. At most 400 words.

## Do not
- Edit anything outside may_write, including this brief and all code.
- Run git commands that change the repository. Read-only ones (`git diff`, `git grep`, `git log`, `git show`) are fine.
- Read or write the repository's own vault folder: any trial run uses `--vault` with a temporary folder.

## Notes on your tools
- Write `handoffs/2026-12-08-phase-3b-code-review-importers/RESULT.md` first, as a stub, and add each point as soon as you have it, so a timeout still leaves your findings. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`; put the critique under `## Done`.
- Keep each step small: one file at a time. You have about 10 minutes.
