---
from: lead
to: neon
status: reviewed
isolate: true
base: 81bb478
may_read: ["AGENTS.md", "docs/plans/phase-11.md", "docs/research/phase-11-brief.md", "docs/research/graph-shapes/", "docs/decisions.md", "app/src/graph/", "app/src/GraphView.tsx"]
may_write: ["handoffs/2026-12-23-phase-11-plan-review/RESULT.md"]
tools_assumed: ["PowerShell 5.1"]
---
# Phase 11 plan review

## Goal
Read AGENTS.md and docs/plans/phase-11.md. Write a ranked critique: risks, missing pieces, what you'd do differently, open questions. Max 400 words. Review only: you change no file except RESULT.md.

## Inputs
1. `docs/plans/phase-11.md`: the plan under review.
2. `docs/research/phase-11-brief.md`: the user's brief. It is the spec; check the plan against it, point by point.
3. `docs/decisions.md`, from "Phase 11" to the end.
4. The two trial pictures in `docs/research/graph-shapes/`, if you can open images.
5. Where the plan touches code: `app/src/graph/data.ts`, `types.ts`, `layout.ts`, `stage.ts`, `styles/neural.ts`, `styles/constellation.ts`, `app/src/GraphView.tsx`.

## Focus, most important first
- Anything the brief asks for that the plan leaves out or contradicts.
- The two replays (Y4, Y5): a case where they break a rule of the brief, or where the same graph gives two results.
- `data.whole` beside the visible graph: what in the existing code would go wrong.
- Whether the tests listed would fail if the feature were broken.
- What could cost much more time per frame, or at opening, than the plan expects.

## Done when
RESULT.md holds numbered points, most serious first, each with a concrete case and what you'd change. Leave out style preferences. At most 400 words.

## Do not
- Edit anything outside may_write, including this brief.
- Run git commands that change the repository.

## Notes on your tools
- Write `handoffs/2026-12-23-phase-11-plan-review/RESULT.md` first, as a stub, and fill it in as you go. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`; put the critique under `## Done`.
- Your shell is PowerShell 5.1. `python` and `py` fail in the sandbox; name `C:\Users\mathi\AppData\Local\Python\bin\python.exe` if you run Python. No network. `app/node_modules` isn't there, so don't try to run the tests.
