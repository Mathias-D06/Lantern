---
from: lead
to: neon
status: reviewed
isolate: true
base: deb6c05
may_read: ["AGENTS.md", "docs/plans/phase-6.md", "docs/plans/phase-5.md", "app/src/wiki.ts", "app/src/Dashboard.tsx", "app/src/App.tsx", "tools/lint_wiki.py"]
may_write: ["handoffs/2026-12-19-phase-6-plan-review/RESULT.md"]
tools_assumed: ["PowerShell 5.1"]
---
# Phase 6 plan review

## Goal
Read AGENTS.md and docs/plans/phase-6.md. Write a ranked critique: risks, missing pieces, what you'd do differently, open questions. Max 400 words. Review only: you change no file except RESULT.md.

## Inputs
1. `AGENTS.md`, then `docs/plans/phase-6.md` (the plan under review).
2. To check it against what exists: `app/src/wiki.ts` (`stats`, `visibleGraph`), `app/src/Dashboard.tsx`, `app/src/App.tsx` (the error card), `tools/lint_wiki.py` (how a raw note is linted and listed as un-ingested). Read only what a point needs.
3. The Wisp repo isn't in your snapshot. Facts about it, checked by the lead: Wisp is a Python 3.12 / PySide6 voice assistant on Gemini Live. Tools are `Tool` dataclasses with a `group` (skill group, switched on in the loadout) and a `risk` of `SAFE`, `CONFIRM` (shows a confirmation card; a spoken "yes" counts only from the user's own input transcription, never the model) or `DISABLED`. The model chooses a tool's arguments.

## Focus
- The voice-note contract: can Wisp's side write anything other than a new file in `raw/notes/`, overwrite, or write somewhere else? Does the confirmation actually guarantee the text is the user's? Can a note's text break lint, ingest or the app (for example a `---` first line read as frontmatter, a `[[link]]`, HTML, a name collision in the same second)?
- The pick rule: is it deterministic across machines and time zones, and are its edge cases covered (few pages, equal dates, a missing `updated`)?
- Anything the plan misses for the two-repo split, or for testing it end to end.

## Done when
RESULT.md holds the critique: numbered points, most serious first, each naming the plan section, what's wrong, and what you'd change. At most 400 words.

## Do not
- Edit anything outside may_write, including this brief.
- Run git commands that change the repository.

## Notes on your tools
- Write `handoffs/2026-12-19-phase-6-plan-review/RESULT.md` first, as a stub, and fill it in as you go, so a timeout still leaves your findings. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`; put the critique under `## Done`.
- Your shell is PowerShell 5.1; if you run Python, use `C:\Users\mathi\AppData\Local\Python\bin\python.exe`. The sandbox has no network.
