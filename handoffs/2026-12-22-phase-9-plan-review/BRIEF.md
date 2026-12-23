---
from: lead
to: neon
status: reviewed
isolate: true
base: 64f1d63
may_read: ["AGENTS.md", "docs/plans/phase-9.md", "docs/decisions.md", "app/src/GraphView.tsx", "app/src/App.tsx", "app/src/theme.ts", "app/src/themes/tokens.css", "app/src-tauri/tauri.conf.json", "prototypes/graph-styles/src/", "tools/build_graph.py"]
may_write: ["handoffs/2026-12-22-phase-9-plan-review/RESULT.md"]
tools_assumed: ["PowerShell 5.1"]
---
# Phase 9 plan review

## Goal
Read AGENTS.md and docs/plans/phase-9.md. Write a ranked critique: risks, missing pieces, what you'd do differently, open questions. Max 400 words. Review only: you change no file except RESULT.md.

## Inputs
1. `AGENTS.md`, then `docs/plans/phase-9.md`.
2. `docs/decisions.md`, the last section (E0–E16), and F1–F14 before it. The user handed these decisions over, so say if one is wrong, not just unworkable.
3. What exists: `prototypes/graph-styles/src/` (the interface and the styles to port), `app/src/GraphView.tsx`, `app/src/App.tsx`, `app/src/theme.ts`, `app/src/themes/tokens.css`, `app/src-tauri/tauri.conf.json` (the CSP), `tools/build_graph.py`.

## Focus
- `setShown(k)` as a draw range on date-sorted nodes and links: does it work for all six styles as they're written?
- What breaks in each style at 1, 3 and 15 pages (division by zero, camera distance, empty buffers, cluster maths)?
- The quality governor and the 30 fps idle cap: do they fight each other, or misread a 60, 90 or 160 Hz screen?
- Losing the WebGL context, React mounting twice, switching styles during a layout, a vault reload while the timeline is cut.
- Reading a dark token set while the app is in light mode.

## Done when
RESULT.md holds the critique: numbered points, most serious first, each naming the plan section, what's wrong, and what you'd change. At most 400 words.

## Do not
- Edit anything outside may_write, including this brief.
- Run git commands that change the repository.

## Notes on your tools
- Write `handoffs/2026-12-22-phase-9-plan-review/RESULT.md` first, as a stub, and add each point as soon as you have it. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`; put the critique under `## Done`.
- Your shell is PowerShell 5.1. `python` and `py` fail in the sandbox; name `C:\Users\mathi\AppData\Local\Python\bin\python.exe` if you run Python. No network.
