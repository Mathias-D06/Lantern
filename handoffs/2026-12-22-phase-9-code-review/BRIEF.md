---
from: lead
to: neon
status: reviewed
isolate: true
base: f53f0e4
may_read: ["AGENTS.md", "docs/plans/phase-9.md", "docs/decisions.md", "app/src/", "app/src-tauri/src/lib.rs", "app/src-tauri/build.rs", "app/src-tauri/capabilities/default.json", "app/src-tauri/tauri.conf.json", "app/tests/", "app/DESIGN.md", "tools/build_graph.py", "tools/tests/test_build_graph.py"]
may_write: ["handoffs/2026-12-22-phase-9-code-review/RESULT.md"]
tools_assumed: ["PowerShell 5.1"]
---
# Phase 9 code review

## Goal
Read AGENTS.md and docs/plans/phase-9.md, then review the Phase 9 diff (`base.diff`, which the snapshot holds beside this brief or in `.runs/`, or the files under `app/src/` as they are now). Write a ranked critique: bugs, risks, missing tests, deviations from the plan. Max 500 words. Review only: you change no file except RESULT.md.

## Inputs
1. `AGENTS.md`, `docs/plans/phase-9.md`, and `docs/decisions.md` from "E0" to the end (what was decided, and why).
2. The core: `app/src/graph/engine.ts`, `three-style.ts`, `governor.ts`, `settings.ts`, `data.ts`, `layout.ts`, `layout.worker.ts`, `tokens.ts`, `registry.ts`, `points.ts`.
3. The UI: `app/src/GraphView.tsx`, `GraphStylePanel.tsx`, `GraphTimeline.tsx`, `GraphList.tsx`, `App.tsx`, the graph rules in `styles.css`.
4. The Rust side: `lib.rs` (`Looks`, `log_text`, `log_line`), `build.rs`, `capabilities/default.json`.
5. The seven styles in `app/src/graph/styles/`. You polished five of them; judge them as someone else's work.

## Focus, most important first
- Lifecycle: React StrictMode's double mount, a style switch or a vault reload while a layout or a mount is still running, dispose order, listeners and WebGL contexts left behind, context loss.
- State that can disagree: selection, hover, timeline day, focus mode, list view, hidden summaries, a page that disappears on reload.
- The governor: false step-downs (background window, throttled frames, a 60/90/160 Hz screen), steps that never happen, what it saves.
- Work per frame: allocation or DOM layout in the loop, labels at 1,500 pages, the loop running when nothing moves.
- `log_line`: can page content reach the log, or can the log be flooded or forged?
- Accessibility: keyboard paths, focus after a panel closes or focus mode ends, live regions that talk too much, names on controls.
- Tests that would pass with the feature broken.

## Done when
RESULT.md holds numbered points, most serious first. Each names the file and line, a concrete way it fails (input or steps, then the wrong result), and what you'd change. Mark each `verified in the code` or `suspected`. Leave out style preferences. At most 500 words.

## Do not
- Edit anything outside may_write, including this brief.
- Run git commands that change the repository.
- Report something the decisions list already settles, unless it is wrong.

## Notes on your tools
- Write `handoffs/2026-12-22-phase-9-code-review/RESULT.md` first, as a stub, and add each point as soon as you have it. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`; put the critique under `## Done`.
- Your shell is PowerShell 5.1. `python` and `py` fail in the sandbox; name `C:\Users\mathi\AppData\Local\Python\bin\python.exe` if you run Python. No network. `app/node_modules` isn't there, so don't try to run the tests.
