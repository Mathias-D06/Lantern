---
from: lead
to: neon
status: reviewed
isolate: true
base: 2ae37d4
may_read: ["AGENTS.md", "docs/plans/phase-5.md", "docs/plans/phase-4.md", "docs/audits/2026-12-pre-phase-4.md", "tools/build_graph.py", "tools/lint_wiki.py"]
may_write: ["handoffs/2026-12-19-phase-5-plan-review/RESULT.md"]
tools_assumed: ["PowerShell 5.1"]
---
# Phase 5 plan review

## Goal
Read AGENTS.md and docs/plans/phase-5.md. Write a ranked critique: risks, missing pieces, what you'd do differently, open questions. Max 400 words. Review only: you change no file except RESULT.md.

## Inputs
1. `AGENTS.md`, then `docs/plans/phase-5.md` (the plan under review).
2. `docs/audits/2026-12-pre-phase-4.md`, item S05 under "Fold into Phase 4": the viewer's security requirements.
3. To check the plan against what exists: `docs/plans/phase-4.md` ("Graph", the `graph.json` format), `tools/build_graph.py` and `tools/lint_wiki.py` (`resolve`, `slugify`). Read only what a point needs.
4. `app/` is empty; nothing the plan describes there exists yet.

## Focus
- Security: can a page, title, label, link or path from the vault run script, load remote content, escape the vault folder, or write anything? Is the CSP right for Tauri v2, React and 3d-force-graph?
- Tauri v2 specifics: capabilities and permissions, the dialog and opener plugins, path canonicalisation on Windows (junctions, UNC, `\\?\` prefixes, case).
- Gaps between the views described and the data the Rust commands return.
- Whether Neon can build and test the views in a sandbox without network access, as the plan describes.
- The UI testing section: are the scenarios checkable from screenshots, and is anything missing?

## Done when
RESULT.md holds the critique: numbered points, most serious first, each naming the plan section, what's wrong, and what you'd change. At most 400 words.

## Do not
- Edit anything outside may_write, including this brief.
- Run git commands that change the repository.

## Notes on your tools
- Write `handoffs/2026-12-19-phase-5-plan-review/RESULT.md` first, as a stub, and fill it in as you go, so a timeout still leaves your findings. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`; put the critique under `## Done`.
- Your shell is PowerShell 5.1. If you run Python, use `C:\Users\mathi\AppData\Local\Python\bin\python.exe`. The sandbox has no network, so check Tauri details from what you know and say where you aren't sure.
