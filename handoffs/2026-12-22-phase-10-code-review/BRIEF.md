---
from: lead
to: neon
status: reviewed
isolate: true
base: eae91b7
may_read: ["AGENTS.md", "docs/plans/phase-10.md", "docs/decisions.md", "app/src/", "app/src-tauri/src/lib.rs", "app/tests/"]
may_write: ["handoffs/2026-12-22-phase-10-code-review/RESULT.md"]
tools_assumed: ["PowerShell 5.1"]
---
# Phase 10 code review

## Goal
Read AGENTS.md and docs/plans/phase-10.md, then review the graph code of Phase 10 as it is now under `app/src/graph/`. Write a ranked critique: bugs, risks, missing tests, deviations from the plan. Max 600 words. Review only: you change no file except RESULT.md.

## Inputs
1. `docs/plans/phase-10.md`, and `docs/decisions.md` from "X1" to the end.
2. The core: `app/src/graph/engine.ts`, `stage.ts`, `physics.ts`, `rig.ts`, `governor.ts`, `features.ts`, `settings.ts`, `bench.tsx`.
3. Shared parts: `parts.ts`, `nodes.ts`, `textures.ts`, `sky.ts`, `cells.ts`, `routes.ts`, `firing.ts`, `layout.ts` and the three `*.worker.ts`.
4. The seven styles in `app/src/graph/styles/`. `erosion.ts`, `bend.ts`, `neuron.ts`, `atlas.ts` were yours; judge them as someone else's work.
5. The tests: `*.test.ts*` beside the code, `app/tests/graph-styles.mjs`, `graph-page.mjs`, `graph-cdp.mjs`.

## Focus, most important first
- Lifecycle: StrictMode's double mount, a style or preset switch while a worker, layout or shader compile is running, dispose order, GPU textures, targets and workers left behind, device loss on WebGPU and on WebGL2.
- Physics and grabbing: a page held while its style, the day or the data changes; pointer cancel; NaN after a long pause; pages that never settle; collisions at 1,500 pages.
- The loop: a style that moves but reports `animated` as false, or the reverse; idling at 30 fps after 20 s; nothing drawn while hidden; reduce motion giving a still, fully detailed picture.
- The governor: resolution steps that flap, false step-downs on a 60, 90 or 165 Hz screen, a preset the user chose being changed silently.
- Safety for the eyes: anything that can flash more than three times a second (firing, pulses, lamps, twinkling).
- Work per frame: allocation in hot loops, typed arrays rebuilt, DOM layout.
- Tests that would pass with the feature broken.

## Done when
RESULT.md holds numbered points, most serious first. Each names the file and line, a concrete way it fails (input or steps, then the wrong result), and what you'd change. Mark each `verified in the code` or `suspected`. Leave out style preferences. At most 600 words.

## Do not
- Edit anything outside may_write, including this brief.
- Run git commands that change the repository.
- Report something the decisions list already settles, unless it is wrong.

## Notes on your tools
- Write `handoffs/2026-12-22-phase-10-code-review/RESULT.md` first, as a stub, and add each point as soon as you have it. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`; put the critique under `## Done`.
- Your shell is PowerShell 5.1. `python` and `py` fail in the sandbox; name `C:\Users\mathi\AppData\Local\Python\bin\python.exe` if you run Python. No network. `app/node_modules` isn't there, so don't try to run the tests.
