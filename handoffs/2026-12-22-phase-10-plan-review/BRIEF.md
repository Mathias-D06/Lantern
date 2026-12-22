---
from: lead
to: neon
status: reviewed
isolate: true
base: f7eadde
may_read: ["AGENTS.md", "docs/plans/phase-10.md", "docs/research/phase-10-brief.md", "docs/research/graph-realism.md", "docs/research/graph-gallery/bench/renderer-laptop.json", "docs/decisions.md", "app/src/graph/", "app/src/GraphView.tsx", "app/renderer-test/", "app/tests/graph-styles.mjs", "app/src-tauri/tauri.conf.json"]
may_write: ["handoffs/2026-12-22-phase-10-plan-review/RESULT.md"]
tools_assumed: ["PowerShell 5.1"]
---
# Phase 10 plan review

## Goal
Read AGENTS.md and docs/plans/phase-10.md. Write a ranked critique: risks, missing pieces, what you'd do differently, open questions. Max 400 words. Review only: you change no file except RESULT.md.

## Inputs
1. `AGENTS.md`, then `docs/research/phase-10-brief.md` (the user's own words: the spec), then `docs/plans/phase-10.md` (how Claude means to build it).
2. `docs/research/graph-realism.md` and `docs/research/graph-gallery/bench/renderer-laptop.json`: the renderer test and the reference notes. `app/renderer-test/` is the test's code.
3. `docs/decisions.md`, the last section (X1-X9). X2 to X7 are Claude's own: say if one is wrong, not just unworkable.
4. What exists: `app/src/graph/` (engine, styles), `app/src/GraphView.tsx`, `app/tests/graph-styles.mjs`, `app/src-tauri/tauri.conf.json` (the CSP).

## Focus
- Is anything the user's brief asks for missing from the plan, or quietly weakened in it?
- The renderer choice: do the numbers support it? Is the comparison fair? What would change your mind?
- One CPU solver for pages and cords (12 sub-steps, 24,000 cord points, 60 times a second in JavaScript): does it fit in the frame at 1,500 pages next to everything else on the main thread?
- Temporal anti-aliasing with instanced pages, see-through paper, flames and thin cords.
- Keeping theme colours matched to the legend after tone mapping, under coloured light.
- Homes that move (orbits, a turning galaxy) together with grabbing, picking, labels and "same page, same place tomorrow".
- Keeping the app working while some styles are on the old renderer and some on the new.

## Done when
RESULT.md holds the critique: numbered points, most serious first, each naming the plan section, what's wrong, and what you'd change. At most 400 words.

## Do not
- Edit anything outside may_write, including this brief.
- Run git commands that change the repository.

## Notes on your tools
- Write `handoffs/2026-12-22-phase-10-plan-review/RESULT.md` first, as a stub, and add each point as soon as you have it. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`; put the critique under `## Done`.
- Your shell is PowerShell 5.1. `python` and `py` fail in the sandbox; name `C:\Users\mathi\AppData\Local\Python\bin\python.exe` if you run Python. No network. `node_modules` isn't in your copy.
