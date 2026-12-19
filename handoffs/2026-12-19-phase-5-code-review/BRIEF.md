---
from: lead
to: neon
status: reviewed
isolate: true
base: d3139b1
may_read: ["AGENTS.md", "docs/plans/phase-5.md", "docs/decisions.md", "handoffs/2026-12-19-phase-5-code-review/base.diff", "app/", "tools/tests/make_app_fixture.py"]
may_write: ["handoffs/2026-12-19-phase-5-code-review/RESULT.md"]
tools_assumed: ["PowerShell 5.1", "node and the installed app/node_modules"]
---
# Phase 5 code review

## Goal
Read AGENTS.md and docs/plans/phase-5.md, then review handoffs/2026-12-19-phase-5-code-review/base.diff. Write a ranked critique: bugs, risks, missing tests, deviations from the plan. Max 400 words. Review only: you change no file except RESULT.md.

## Inputs
1. `AGENTS.md`, then `docs/plans/phase-5.md`.
2. `docs/decisions.md`, sections "2026-12-19 — Phase 5 grill", "2026-12-19 — Neon's review of the Phase 5 plan" and "2026-12-19 — Neon's Phase 5 build": decisions already made, so don't re-raise them.
3. `handoffs/2026-12-19-phase-5-code-review/base.diff`, from `6cc300e` (Phase 4's completion, the parent of the plan commit). **Skip** `app/package-lock.json`, `app/src-tauri/Cargo.lock`, `app/fixtures/`, `app/src-tauri/icons/` and `app/app-icon.png`: about 10,000 of its lines are those. Read the rest one file at a time, in this order: `app/src-tauri/src/lib.rs`, `app/src-tauri/build.rs`, `app/src-tauri/capabilities/default.json`, `app/src-tauri/tauri.conf.json`, `app/src/markdown.tsx`, `app/src/wiki.ts`, `app/src/vault.ts`, `app/src/PagePanel.tsx`, `app/src/GraphView.tsx`, `app/src/App.tsx`, `app/src/SearchBox.tsx`, `app/src/Dashboard.tsx`, then the tests. `app/src/styles.css` only for opacity on clickable controls and the reduced-motion rule.
4. The files in `app/` as they are now, when a point needs more context than the diff.

## Focus
- `lib.rs`: can a vault-relative path, a link or a race reach a file outside the vault, write anywhere, or make the shell run something? Is the `\\?\` handling right? Does anything panic on odd input (a lock poisoned, a non-UTF-8 name)?
- Capabilities and CSP: is anything granted that the six commands don't need? Does `core:default` allow more than the app uses?
- `markdown.tsx` and the views: any path by which page text, a title, a label or a source reaches the DOM as HTML, or a link other than `http`, `https`, `mailto` becomes clickable.
- Behaviour against the plan: footnote decoding, the marked lines, the dashboard numbers, summaries hidden with their links, re-reading on focus.

## Done when
RESULT.md holds the critique: numbered points, most serious first, each naming the file and function, what's wrong, and what you'd change. At most 400 words.

## Do not
- Edit anything outside may_write, including this brief and all code.
- Run git commands that change the repository, or `npm install`.

## Notes on your tools
- Write `handoffs/2026-12-19-phase-5-code-review/RESULT.md` first, as a stub, and add each point as soon as you have it, so a timeout still leaves your findings. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`; put the critique under `## Done`.
- Your shell is PowerShell 5.1. You may run `npx vitest run` and `npx tsc --noEmit` from `app/` (node_modules is in place); `cargo` isn't available in the sandbox. There's no network.
