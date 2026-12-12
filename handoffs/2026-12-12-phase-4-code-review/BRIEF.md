---
from: lead
to: neon
status: reviewed
isolate: true
base: d1713bf
may_read: ["AGENTS.md", "docs/plans/phase-4.md", "docs/decisions.md", "handoffs/2026-12-12-phase-4-code-review/base.diff", "tools/"]
may_write: ["handoffs/2026-12-12-phase-4-code-review/RESULT.md"]
tools_assumed: ["PowerShell 5.1", "python (to run the tests)"]
---
# Phase 4 code review

## Goal
Read AGENTS.md and docs/plans/phase-4.md, then review handoffs/2026-12-12-phase-4-code-review/base.diff. Write a ranked critique: bugs, risks, missing tests, deviations from the plan. Max 400 words. Review only: you change no file except RESULT.md.

## Inputs
1. `AGENTS.md`, then `docs/plans/phase-4.md` (the plan; "Done means" lists what the build must meet).
2. `docs/decisions.md`, sections "2026-12-12 — Phase 4 grill" and "2026-12-12 — Neon's review of the Phase 4 plan": decisions already made, so don't re-raise them.
3. `handoffs/2026-12-12-phase-4-code-review/base.diff`: the whole phase's code change (from `011ef97`, the parent of the plan commit). Read it one file at a time, in this order: `tools/lint_wiki.py`, `tools/build_graph.py`, `tools/hooks/pre-commit`, then the tests and docs.
4. The files in `tools/` as they are now, when a point needs more context than the diff.

## Focus
- `strip_code`, `strip_inline`, `unsafe_links` and `HTML_TAG` in `tools/lint_wiki.py`: inputs that slip past them or that they wrongly reject.
- `clusters_of` in `tools/build_graph.py`: is it deterministic, does it terminate, is the modularity gain right?
- Byte-identical output: anything that could make two builds of the same wiki differ (ordering, floats, line endings).
- The hook: can a wiki or graph commit land with a stale `graph.json`, or can a good one be refused?

## Done when
RESULT.md holds the critique: numbered points, most serious first, each naming the file and function, what's wrong, and what you'd change. At most 400 words.

## Do not
- Edit anything outside may_write, including this brief and all code.
- Run git commands that change the repository.

## Notes on your tools
- Write `handoffs/2026-12-12-phase-4-code-review/RESULT.md` first, as a stub, and add each point as soon as you have it, so a timeout still leaves your findings. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`; put the critique under `## Done`.
- Your shell is PowerShell 5.1. Run Python as `C:\Users\mathi\AppData\Local\Python\bin\python.exe` (`python` and `py` fail in the sandbox); e.g. `... -m unittest tools.tests.test_build_graph tools.tests.test_lint_wiki`. `test_hook.py` can't run in the sandbox (its `sh.exe` can't start). The sandbox has no network.
- `base.diff` is created when the hand-off is opened; it isn't in the repository's history.
