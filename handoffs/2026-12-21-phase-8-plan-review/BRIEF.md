---
from: lead
to: neon
status: reviewed
isolate: true
base: 0283553
may_read: ["AGENTS.md", "docs/plans/phase-8.md", "docs/plans/phase-9.md", "docs/decisions.md", "app/src/GraphView.tsx", "app/src/themes/tokens.css", "tools/build_graph.py"]
may_write: ["handoffs/2026-12-21-phase-8-plan-review/RESULT.md"]
tools_assumed: ["PowerShell 5.1"]
---
# Phase 8 plan review

## Goal
Read AGENTS.md and docs/plans/phase-8.md. Write a ranked critique: risks, missing pieces, what you'd do differently, open questions. Max 400 words. Review only: you change no file except RESULT.md.

## Inputs
1. `AGENTS.md`, then `docs/plans/phase-8.md`, then `docs/plans/phase-9.md` (what is deliberately left for later).
2. `docs/decisions.md`, section "2026-12-21 — Phase 8 grill" (F1–F9): decisions already made with the user, so don't re-raise them unless one is unworkable.
3. For context on what exists: `app/src/GraphView.tsx` (the current 3d-force-graph view), `app/src/themes/tokens.css` (graph tokens), `tools/build_graph.py` (the `graph.json` schema the fixtures copy).

## Focus
- Can the fixture generator give realistic graphs at 10,000 nodes in reasonable time (is `clusters_of` too slow there)?
- Is the style-module interface (step 3) enough for neural pulses, a galaxy, a black-hole lensing pass and a 10,000-node GPU layout, or will Phase 9 have to redesign it?
- Is the benchmark (step 4) sound: fps median and 1 % low, warm-up, layout settling, vsync caps, heap readings in Edge?
- What will your own research hand-off (step 2) need that the plan doesn't give you?

## Done when
RESULT.md holds the critique: numbered points, most serious first, each naming the plan step, what's wrong, and what you'd change. At most 400 words.

## Do not
- Edit anything outside may_write, including this brief.
- Run git commands that change the repository.

## Notes on your tools
- Write `handoffs/2026-12-21-phase-8-plan-review/RESULT.md` first, as a stub, and add each point as soon as you have it. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`; put the critique under `## Done`.
- Your shell is PowerShell 5.1. `python` and `py` fail in the sandbox; name `C:\Users\mathi\AppData\Local\Python\bin\python.exe` if you run Python. No network.
