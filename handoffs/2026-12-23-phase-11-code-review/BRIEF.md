---
from: lead
to: neon
status: reviewed
isolate: true
base: d8f3e4c
may_read: ["AGENTS.md", "docs/plans/phase-11.md", "docs/decisions.md", "docs/research/phase-11-brief.md", "app/src/", "app/src-tauri/src/lib.rs", "app/tests/", "tools/make_figures.py", "tools/tests/"]
may_write: ["handoffs/2026-12-23-phase-11-code-review/RESULT.md"]
tools_assumed: ["PowerShell 5.1"]
---
# Phase 11 code review

## Goal
Read AGENTS.md and docs/plans/phase-11.md, then review Phase 11 as it is now: a brain in the Neural style from 200 pages on, a real constellation for every cluster in Constellation, and `--demo`. Write a ranked critique: bugs, risks, missing tests, deviations from the plan. Max 600 words. Review only: you change no file except RESULT.md.

## Inputs
1. `docs/plans/phase-11.md`, and `docs/decisions.md` from "| Y1 |" to the end. The user's own brief is `docs/research/phase-11-brief.md`.
2. The brain: `app/src/graph/brain.ts`, `regions.ts`, `tracts.ts`, `brain.worker.ts`, `physics.ts`, `styles/neural.ts`.
3. The sky: `assign.ts`, `figure-layout.ts`, `lettering.ts`, `styles/constellation.ts`. Skim `figures.ts` and `figures-cn.ts`, which are data. `tools/make_figures.py` was yours; judge it as someone else's work.
4. What joins them: `types.ts`, `data.ts`, `registry.ts`, `engine.ts`, `stage.ts`, `invent.ts`, `app/src/GraphView.tsx`, `app/src/App.tsx`, `app/src-tauri/src/lib.rs`.
5. The tests: `shapes.test.ts`, `graph.test.tsx`, `physics.test.ts`, `app/tests/graph-styles.mjs` (job `shapes`), `graph-cdp.mjs` (`--demo`).

## Focus, most important first
- `--demo` and `--test-mode`: any way they read or write the real vault, its path, or the saved settings.
- Stability: a page that moves, or a cluster that changes its constellation, when it shouldn't: summaries on and off, the timeline, a day chosen, a vault reloaded, the 200-page threshold.
- Edge cases: 1 page, 1 cluster, 400 clusters, all pages in one cluster, no links, two pages on one date, a cluster id that isn't in `clusters`, 10,000 pages.
- Lifecycle: a style or preset switch while the brain's worker runs, the forming shot interrupted, textures, targets and workers left behind.
- Neural below 200 pages: anything that no longer behaves as in Phase 10. The other styles, which share `physics.ts`, `engine.ts` and `stage.ts`.
- Safety for the eyes: anything that can flash more than three times a second. Reduce motion giving a still picture.
- Work per frame: allocation in hot loops, DOM layout in the label code.
- Tests that would pass with the feature broken.

## Done when
RESULT.md holds numbered points, most serious first. Each names the file and line, a concrete way it fails (input or steps, then the wrong result), and what you'd change. Mark each `verified in the code` or `suspected`. Leave out style preferences. At most 600 words.

## Do not
- Edit anything outside may_write, including this brief.
- Run git commands that change the repository.
- Report something the decisions list already settles, unless it is wrong.
- Report that a re-clustering can change several constellations, or that Neural is slower than Phase 10: both are measured in the report already.

## Notes on your tools
- Write `handoffs/2026-12-23-phase-11-code-review/RESULT.md` first, as a stub, and add each point as soon as you have it. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`; put the critique under `## Done`.
- Your shell is PowerShell 5.1. `python` and `py` fail in the sandbox; name `C:\Users\mathi\AppData\Local\Python\bin\python.exe` if you run Python. No network. `app/node_modules` isn't there, so don't try to run the tests.
