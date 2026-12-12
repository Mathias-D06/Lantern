---
from: lead
to: neon
status: reviewed
isolate: true
base: b49d60b
may_read: ["AGENTS.md", "docs/plans/phase-4.md", "docs/audits/2026-12-pre-phase-4.md", "tools/lint_wiki.py", "tools/hooks/pre-commit"]
may_write: ["handoffs/2026-12-12-phase-4-plan-review/RESULT.md"]
tools_assumed: ["PowerShell 5.1"]
---
# Phase 4 plan review

## Goal
Read AGENTS.md and docs/plans/phase-4.md. Write a ranked critique: risks, missing pieces, what you'd do differently, open questions. Max 400 words. Review only: you change no file except RESULT.md.

## Inputs
1. `AGENTS.md`, then `docs/plans/phase-4.md` (the plan under review).
2. `docs/audits/2026-12-pre-phase-4.md`, section "Fold into Phase 4": what the plan must cover.
3. To check the plan against today's code: `tools/lint_wiki.py` (the parser and checks the plan changes) and `tools/hooks/pre-commit` (the hook it extends). Read only what a point needs.
4. `tools/build_graph.py` and `tools/tests/test_build_graph.py` don't exist yet; the plan describes them.

## Focus
- Is the label propagation in "Graph (K1–K5)" deterministic as written, and does it converge? Name any oscillation case.
- Can the new parser (`strip_code`) or the new lint errors reject a page the wiki rules allow, or let through one they forbid?
- Anything in "Fold into Phase 4" the plan misses or gets wrong.
- Hook and workflow: can a wiki commit still land with a stale `graph.json`, or can the `--check` step wrongly refuse a good commit?

## Done when
RESULT.md holds the critique: numbered points, most serious first, each naming the plan section, what's wrong, and what you'd change. At most 400 words.

## Do not
- Edit anything outside may_write, including this brief.
- Run git commands that change the repository.

## Notes on your tools
- Write `handoffs/2026-12-12-phase-4-plan-review/RESULT.md` first, as a stub, and fill it in as you go, so a timeout still leaves your findings. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`; put the critique under `## Done`.
- Your shell is PowerShell 5.1. If you run Python, use `C:\Users\mathi\AppData\Local\Python\bin\python.exe` (`python` and `py` fail in the sandbox). The sandbox has no network.
