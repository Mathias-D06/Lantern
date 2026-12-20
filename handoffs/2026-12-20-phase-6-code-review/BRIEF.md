---
from: lead
to: neon
status: reviewed
isolate: true
base: b85d386
may_read: ["AGENTS.md", "docs/plans/phase-6.md", "docs/decisions.md", "handoffs/2026-12-20-phase-6-code-review/base.diff", "app/", "tools/", "vault/GUIDE.md", "README.md"]
may_write: ["handoffs/2026-12-20-phase-6-code-review/RESULT.md"]
tools_assumed: ["PowerShell 5.1", "node and the installed app/node_modules"]
---
# Phase 6 code review

## Goal
Read AGENTS.md and docs/plans/phase-6.md, then review handoffs/2026-12-20-phase-6-code-review/base.diff. Write a ranked critique: bugs, risks, missing tests, deviations from the plan. Max 400 words. Review only: you change no file except RESULT.md.

## Inputs
1. `AGENTS.md`, then `docs/plans/phase-6.md`.
2. `docs/decisions.md`, sections "2026-12-19 — Phase 6 grill" and "2026-12-19 — Neon's review of the Phase 6 plan": decisions already made, so don't re-raise them.
3. `handoffs/2026-12-20-phase-6-code-review/base.diff`, from `fdf4206` (Phase 5's completion, the parent of the plan commit). It's about 240 lines: `app/src/wiki.ts` (`localDate`, `fnv1a`, `todayPicks`), `app/src/Dashboard.tsx`, `app/src/App.tsx` (the error card), `app/src/styles.css`, the tests, `tools/tests/test_voice_note.py`, `vault/GUIDE.md`, `README.md`, `app/tests/ui-scenarios.md`.
4. The Wisp side is built in another repository and isn't in your snapshot or this review.

## Focus
- `todayPicks`: does it follow the plan's rule exactly (pool size, tie-breaks, missing `updated`, summaries excluded)? Is it the same on every machine and time zone? Any input that throws?
- `test_voice_note.py`: does its `write_note` match the contract in the plan word for word (name, suffixes, heading, clean-up, refusals)? Wisp's side will be checked against the same contract.
- The error card and the dashboard: accessibility (names, focus), and anything a test misses.

## Done when
RESULT.md holds the critique: numbered points, most serious first, each naming the file and function, what's wrong, and what you'd change. At most 400 words.

## Do not
- Edit anything outside may_write, including this brief and all code.
- Run git commands that change the repository, or `npm install`.

## Notes on your tools
- Write `handoffs/2026-12-20-phase-6-code-review/RESULT.md` first, as a stub, and add each point as soon as you have it. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`; put the critique under `## Done`.
- Your shell is PowerShell 5.1. You may run `npx vitest run` from `app/` and `C:\Users\mathi\AppData\Local\Python\bin\python.exe -m unittest tools.tests.test_voice_note` from the root. No network.
