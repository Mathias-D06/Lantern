---
from: lead
to: neon
status: reviewed
isolate: true
base: 7fae3f8
may_read: ["AGENTS.md", "docs/plans/phase-7.md", "docs/decisions.md", "handoffs/2026-12-21-phase-7-code-review/base.diff", "app/", "docs/ui-redesign/README.md", "tools/tests/make_app_fixture.py"]
may_write: ["handoffs/2026-12-21-phase-7-code-review/RESULT.md"]
tools_assumed: ["PowerShell 5.1", "node and the installed app/node_modules"]
---
# Phase 7 code review

## Goal
Read AGENTS.md and docs/plans/phase-7.md, then review handoffs/2026-12-21-phase-7-code-review/base.diff. Write a ranked critique: bugs, risks, missing tests, deviations from the plan. Max 400 words. Review only: you change no file except RESULT.md.

## Inputs
1. `AGENTS.md`, then `docs/plans/phase-7.md`.
2. `docs/decisions.md`, sections "2026-12-19 — Phase 5 grill", "Neon's review of the Phase 5 code" and "2026-12-21 — Phase 7 decisions": decisions already made (T2 accepts Aurora's 4–6 % idle CPU), so don't re-raise them.
3. `handoffs/2026-12-21-phase-7-code-review/base.diff`, from `c47441d` (the parent of the Phase 7 plan commit) to this snapshot. About 3,700 lines over 43 files; the PNG screenshots in `docs/ui-redesign/` are binary and not worth reading.
4. `docs/ui-redesign/README.md` for the measured startup and CPU numbers.

## Focus
- `app/src/theme.ts` and `app/src/main.tsx`: stored-appearance parsing (bad or hostile values), the test-mode key kept apart from the real one, launch flags applied but never saved, no flash before first render.
- `app/src/Appearance.tsx`: the modal dialog's focus trap, Esc, focus return, radio-group and toggle semantics.
- `app/src-tauri/src/lib.rs` and the capability file: the `--theme` / `--mode` parsing and the one added permission (`core:window:allow-set-theme`); nothing else widened, CSP unchanged.
- `app/src/GraphView.tsx`: the idle pause and wake, re-colouring on `themechange` without a remount, listeners removed on unmount.
- `app/src/themes/*.css` and `app/src/styles.css`: reduce transparency, reduce motion, `prefers-contrast`, `@supports not (backdrop-filter)` fallbacks; Aurora's pause when hidden.
- Tests: does the contrast test really check every theme × mode, including glass over its worst-case backdrop? Does the hex scan catch every literal outside `src/themes/`? What's untested?

## Done when
RESULT.md holds the critique: numbered points, most serious first, each naming the file and function, what's wrong, and what you'd change. At most 400 words. If you run `npx vitest run` from `app/`, say whether it passed.

## Do not
- Edit anything outside may_write, including this brief and all code.
- Run git commands that change the repository, or `npm install`.

## Notes on your tools
- Write `handoffs/2026-12-21-phase-7-code-review/RESULT.md` first, as a stub, and add each point as soon as you have it. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`; put the critique under `## Done`.
- Your shell is PowerShell 5.1. You may run `npx vitest run` from `app/`. `python` and `py` fail in the sandbox; you don't need Python here. No network.
