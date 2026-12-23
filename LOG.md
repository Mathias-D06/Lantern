# Log

Append-only build history: steps, gates, hand-offs, decisions. Wiki history is `vault/wiki/log.md`.

## 2026-11-23 gate | docs/plans/phase-1 approved approved by user
- Backfilled at the Waymark migration. Evidence: e9d1ef9 "Build Phase 1 vault and rules" followed the reviewed plan (024bce3).
## 2026-11-23 gate | docs/plans/phase-1 done approved by user
- Backfilled. Evidence: d147d93 added the roadmap with Phase 1 `done 2026-11-23`.
## 2026-11-23 gate | docs/plans/phase-2 approved approved by user
- Backfilled. Evidence: f68077c "Start Phase 2: record Gate 1 approvals".
## 2026-11-23 gate | docs/plans/phase-2 done approved by user
- Backfilled. Evidence: 8237c64 "Complete Phase 2: Claude export importer"; Phase 3 started on the user's `/lantern-next` (89bd1ce).
## 2026-11-27 gate | docs/plans/phase-3 approved approved by user
- Backfilled. Evidence: fc74407 "Start Phase 3: record Gate 1 approval of the orphan rule".
## 2026-11-27 gate | docs/plans/phase-3 done approved by user
- Backfilled. Evidence: 4455b81 "Complete Phase 3: /ingest and /lint skills"; Phase 3b added at the user's request (6b8801b).
## 2026-12-08 handoff | 7 Neon runs moved from the git-ignored .handoff/ into handoffs/ (all reviewed; verdicts stay in docs/decisions.md)
## 2026-12-08 migrate | Lantern restructured with Waymark v0.1.0
- Approval: the user approved `Claude Folder Structure/03-plan/lantern-migration/plan.md`, including the six backfilled gates above: "Approve, apply it" (2026-12-08).
- Moved (`git mv`): `AGENTS.md` → `vault/GUIDE.md` (vault rules, verbatim); `.claude/skills/lantern-next/SKILL.md` → `docs/GUIDE.md` (phase steps); `docs/plan-phase1.md` → `docs/plans/phase-1.md`.
- Moved into files: the `/ingest` and `/lint` skill steps → `vault/GUIDE.md` Procedures; each `docs/roadmap.md` entry → its `docs/plans/phase-N.md` record (`## Roadmap entry`); the `neon` skill's steps → `handoffs/GUIDE.md` Delegates; `.handoff/*.md` → `handoffs/<date>-<slug>/`.
- New: `AGENTS.md` (entry: purpose, Now, Map, Rules), `LOG.md`, `docs/plans/phase-{4,5,6}.md`, `handoffs/GUIDE.md`, `tools/waymark.py` (v0.1.0). `docs/roadmap.md` is now generated.
- Skills `ingest`, `lint`, `lantern-next`, `neon` are now one-line launchers into the GUIDEs.
## 2026-12-08 edit | Now names the Phase 3b section for verdicts R1 and D1 (unclear in the fresh-session read test)
## 2026-12-08 gate | docs/plans/phase-3b approved approved by user
- "Approve, yes to both": locator-free whole-file citations in summaries (R1/D1); the plan's AGENTS.md changes go to vault/GUIDE.md. Recorded in docs/decisions.md.
## 2026-12-08 step | Phase 3b step 6 BUILD started: docs/plans/phase-3b status building
## 2026-12-08 step | Phase 3b build: tools installed (FFmpeg, Tesseract, Poppler, whisper.cpp, base and large-v3-turbo-q5_0 models); importer core, extract.py, fixtures, lint, hook and vault/GUIDE.md rules committed
## 2026-12-08 handoff | handoffs/2026-12-08-phase-3b-notion-importer to neon
## 2026-12-08 handoff | handoffs/2026-12-08-phase-3b-notion-importer reviewed: ACCEPT (docs/decisions.md B1)
## 2026-12-08 handoff | handoffs/2026-12-08-phase-3b-gemini-importer to neon
## 2026-12-08 handoff | handoffs/2026-12-08-phase-3b-gemini-importer reviewed: ACCEPT with one fix (docs/decisions.md B2)
## 2026-12-08 handoff | handoffs/2026-12-08-phase-3b-image-extractor to neon
## 2026-12-08 handoff | handoffs/2026-12-08-phase-3b-image-extractor reviewed: ACCEPT (docs/decisions.md B3)
## 2026-12-08 step | Phase 3b step 7 VERIFY: 101 tests pass, none skipped; end-to-end run on fake data passed in a throwaway clone (since deleted)
- tools/tests/e2e.py setup imported the fake Claude, Notion and Gemini exports and extracted 5 media files; one file of each of the 8 types was ingested; lint 0 errors; check confirmed 4 page and time citations against the extracted text and an 8-type summary set.
- Negative check: moving the PDF claim to page 2 and the audio claim to t=10 made the check fail, as it should.
- Fixed in e2e.py: the summary sources regex read past its line.
- No real data was imported or extracted; vault/raw/ still holds only .gitkeep.
## 2026-12-08 step | Phase 3b step 8 NEON CODE REVIEW started: docs/plans/phase-3b status reviewing
## 2026-12-08 handoff | handoffs/2026-12-08-phase-3b-code-review to neon (part A)
## 2026-12-08 handoff | handoffs/2026-12-08-phase-3b-code-review reviewed: 7 ACCEPT, 1 split (A6), fixes and tests committed (docs/decisions.md A1-A8)
## 2026-12-08 handoff | handoffs/2026-12-08-phase-3b-code-review-importers to neon (part B)
## 2026-12-08 handoff | handoffs/2026-12-08-phase-3b-code-review-importers reviewed: 4 ACCEPT, 3 split (B-1, B-3, B-6), fixes and tests committed (docs/decisions.md)
## 2026-12-08 step | Phase 3b step 8 NEON CODE REVIEW done: both parts resolved and logged; 114 tests pass, none skipped; end-to-end run re-passed on the final code (clone deleted)
- Report given to the user for Gate 2; status stays `reviewing` until they approve.
## 2026-12-08 gate | docs/plans/phase-3b done approved by user
- "Approve Gate 2", after the step 9 report: 114 tests pass with none skipped, the fake-data end-to-end run passed, both Neon code reviews resolved (docs/decisions.md).
## 2026-12-08 edit | tools/waymark.py updated to the unreleased v0.2 build (waymark 4048a82): isolated hand-offs; handoffs/GUIDE.md says to isolate every hand-off while vault/raw/ holds files
- Adds `handoff new --isolate`, `handoff open`, `handoff land` and E304. The script still reports VERSION 0.1.0 until v0.2 is released, so `upgrade` will replace it then.
## 2026-12-08 edit | tools/waymark.py upgraded to Waymark v0.2.0 (release of the isolate build plus fixes F1-F8)
- New in Lantern's use: a failing vault lint is now error E208 (was warning W408), and closed shelf statuses no longer skip gates. check 0/0, 114 tests OK.
## 2026-12-09 edit | docs/GUIDE.md sets closed: ["done"], so the generated roadmap opens with a Next: line; /lantern-next reads N from it
- Approved by the user ("Yes, apply both"). Gates are unchanged: since Waymark v0.2, closed statuses skip no gate.
## 2026-12-09 handoff | handoffs/2026-12-09-lantern-audit to neon (isolated): pre-Phase-4 audit of code and config, no fixes
## 2026-12-09 handoff | handoffs/2026-12-09-lantern-audit reviewed (all accepted except B13; S03 and S07 in part); audit in docs/audits/2026-12-pre-phase-4.md, nothing fixed
- Critical L1: agy commands can bypass the sandbox and its deny rules under --dangerously-skip-permissions. No leak in this run (canary absent).
## 2026-12-09 edit | pre-Phase-4 fix L1: tools/waymark.py upgraded to Waymark v0.2.1; neon launch line uses --sandbox --mode accept-edits and a settings file (handoffs/agy-settings.json or the one handoff open writes), never --dangerously-skip-permissions
- Verified with canary probes outside this repo: the old flags let a command leave the sandbox past every deny rule; the new ones deny it and list it in denied_actions.
## 2026-12-09 edit | pre-Phase-4 fix S01: Map marks vault/wiki/, vault/outputs/ and vault/graph/ Delegate: no, so snapshots never hold them
- Tested on a scratch clone: the snapshot's vault holds only GUIDE.md, and check reports 0 errors there. Add a vault/extracted/ row when extraction first creates it (an empty Map path is E102).
## 2026-12-09 edit | pre-Phase-4 fixes B12, S02, S03: /lantern-next steps 4, 6 and 8 use isolated hand-offs (step 8 reviews the snapshot's base.diff); .claude/settings.json allows only the sandboxed agy launch line and denies git push
- S03's launch-line part was fixed with L1 (the line now carries --settings).
## 2026-12-09 edit | pre-Phase-4 fix S06: redaction catches prefixed and hyphenated keys, quoted values with spaces and PGP private keys; UTF-16 text attachments are scanned; an undecodable one is reported as unscanned
- 4 tests added; 118 pass.
## 2026-12-09 edit | pre-Phase-4 fix B02: attachment names are capped at 80 characters (extension kept); every imported file is written through a .part file; a stored attachment of the wrong size stops the import instead of being skipped; a failed write lists what was completed
- 3 tests added; 121 pass.
## 2026-12-09 step | pre-Phase-4 fix list done (L1, S01, B12, S02, S03, S06, B02); audit file updated; Now points at Phase 4
## 2026-12-10 edit | handoffs/GUIDE.md neon section: never --mode plan; check num_turns; resume a print_timeout with --conversation; name missing files in the brief; research briefs fetch with curl.exe into a cache; read_url claim marked unverified
- From the 2026-12-10 skill review (task-observer observations 0004, 0005, 0006, 0009), second opinion by Neon.
## 2026-12-12 handoff | handoffs/2026-12-12-colab-plan-review to neon (isolated): review of the draft plan for an opt-in Colab transcription backend, no fixes
## 2026-12-12 handoff | handoffs/2026-12-12-colab-plan-review reviewed (N1–N5 and Q3–Q5 accepted, N4 in part, Q2 rejected); revised plan v2 in docs/decisions.md, pending the user; nothing built
## 2026-12-12 step | Phase 4 steps 1-3: oriented, grilled (K1-K8 in docs/decisions.md), plan written; docs/plans/phase-4 status planned
## 2026-12-12 handoff | handoffs/2026-12-12-phase-4-plan-review to neon (isolated)
## 2026-12-12 handoff | handoffs/2026-12-12-phase-4-plan-review reviewed: P1-P5 accepted (P3 in part); P1 changes K3 to greedy modularity (docs/decisions.md)
## 2026-12-12 gate | docs/plans/phase-4 approved approved by user
- "Approve Gate 1", including K3 changed to greedy modularity after the plan review (P1, docs/decisions.md).
## 2026-12-12 step | Phase 4 step 6 BUILD started: docs/plans/phase-4 status building
## 2026-12-12 step | Phase 4 step 6 BUILD done: shared parser and lint checks, tools/build_graph.py, hook and GUIDE changes; 138 tests pass
## 2026-12-12 step | Phase 4 step 7 VERIFY: 138 tests pass, none skipped; fake-data end-to-end run with the graph build passed in a throwaway clone (since deleted)
- e2e.py check: lint 0 errors; 4 page and time claims confirmed; graph 10 nodes, 10 links, 2 clusters (workshop, reading); byte-identical across two builds; --check clean; nodes = typed pages.
- In the clone, through the real hook: the ingest commit passed; a title change without a rebuild was refused ("graph.json doesn't match the wiki"); after build_graph.py it passed.
- No real data imported; vault/raw/ still holds only .gitkeep.
## 2026-12-12 step | Phase 4 step 8 NEON CODE REVIEW started: docs/plans/phase-4 status reviewing
## 2026-12-12 handoff | handoffs/2026-12-12-phase-4-code-review to neon (isolated, --diff-base 011ef97)
## 2026-12-12 handoff | handoffs/2026-12-12-phase-4-code-review reviewed: C1-C6 accepted (C1 and C6 in part), fixes and tests committed; 141 tests pass (docs/decisions.md)
## 2026-12-12 step | Phase 4 step 8 NEON CODE REVIEW done: C1-C6 resolved; 141 tests pass, none skipped; end-to-end run re-passed on the final code (clone deleted)
- Report given to the user for Gate 2; status stays `reviewing` until they approve.
## 2026-12-12 gate | docs/plans/phase-4 done approved by user
- "Approve Gate 2", after the step 9 report: 141 tests pass with none skipped, the fake-data end-to-end run with the graph passed, both Neon reviews resolved (docs/decisions.md).
## 2026-12-19 step | Phase 5 steps 1-3: oriented, grilled (V1-V12 in docs/decisions.md), plan written; docs/plans/phase-5 status planned
## 2026-12-19 handoff | handoffs/2026-12-19-phase-5-plan-review to neon (isolated)
## 2026-12-19 handoff | handoffs/2026-12-19-phase-5-plan-review reviewed: P1-P9 accepted; P3 changes V3 (development opens the fake vault) (docs/decisions.md)
## 2026-12-19 gate | docs/plans/phase-5 approved approved by user
- "Approve Gate 1", including V3 changed after the plan review (P3: development opens the fake vault; docs/decisions.md).
## 2026-12-19 step | Phase 5 step 6 BUILD started: docs/plans/phase-5 status building
## 2026-12-19 step | Phase 5 build: Rust, MSVC build tools and npm packages installed; scaffold, fake vaults, Tauri shell (6 cargo tests), shared frontend logic (9 Vitest tests) and app/DESIGN.md committed
## 2026-12-19 handoff | handoffs/2026-12-19-phase-5-views to neon (isolated; app/node_modules copied into the snapshot)
## 2026-12-19 handoff | handoffs/2026-12-19-phase-5-views reviewed: ACCEPT; config fixed by Claude; tsc clean, 20 Vitest tests pass (docs/decisions.md B1)
## 2026-12-19 step | Phase 5 step 7 VERIFY: Vitest 20, cargo test 6, Python 144, tsc clean, none skipped; Cua Driver click-throughs 8 of 8 on temporary copies of the fake vaults (since deleted); fixes: freezePrototype removed (blank window), extracted header hidden in the source view
## 2026-12-19 step | Phase 5 step 8 NEON CODE REVIEW started: docs/plans/phase-5 status reviewing
## 2026-12-19 handoff | handoffs/2026-12-19-phase-5-code-review to neon (isolated, --diff-base 6cc300e)
## 2026-12-19 handoff | handoffs/2026-12-19-phase-5-code-review reviewed: C1-C9 accepted, fixed with tests (docs/decisions.md)
## 2026-12-19 step | Phase 5 step 8 NEON CODE REVIEW done: Vitest 23, cargo test 8, Python 144, tsc clean, none skipped; release rebuilt; scenarios 5 and 8 re-run and pass; README has the build-and-run section
- Report given to the user for Gate 2; status stays `reviewing` until they approve.
## 2026-12-19 gate | docs/plans/phase-5 done approved by user
- "Approve Gate 2", after the step 9 report: Vitest 23, cargo test 8, Python 144, none skipped; Cua Driver click-throughs 8 of 8 on the fake vaults; both Neon reviews resolved (docs/decisions.md).
## 2026-12-19 step | Phase 6 steps 1-3: oriented, grilled (W1-W6 in docs/decisions.md), plan written; docs/plans/phase-6 status planned
## 2026-12-19 handoff | handoffs/2026-12-19-phase-6-plan-review to neon (isolated)
## 2026-12-19 handoff | handoffs/2026-12-19-phase-6-plan-review reviewed: P1-P6 accepted; P3-P4 refine W6 (docs/decisions.md)
## 2026-12-19 gate | docs/plans/phase-6 approved approved by user
- "Approve Gate 1", including W6 refined after the plan review (P3-P4: FNV-1a, hash tie-breaks, a pool of up to six; docs/decisions.md).
## 2026-12-19 step | Phase 6 step 6 BUILD started: docs/plans/phase-6 status building
## 2026-12-20 step | Phase 6 steps 6-7: Today card, Choose vault on the error card, voice-note rule, README lines, contract test; Vitest 28, cargo test 8, Python 146, tsc clean, none skipped; release rebuilt; Cua scenarios 9 and 10 pass
## 2026-12-20 step | Phase 6 step 8 NEON CODE REVIEW started: docs/plans/phase-6 status reviewing
## 2026-12-20 handoff | handoffs/2026-12-20-phase-6-code-review to neon (isolated, --diff-base fdf4206)
## 2026-12-20 handoff | handoffs/2026-12-20-phase-6-code-review reviewed: C1-C5 accepted (C2, C3, C5 in part), fixed with tests (docs/decisions.md)
## 2026-12-20 step | Phase 6 step 8 done: Vitest 30, cargo test 8, Python 146, tsc clean, none skipped; Wisp branch lantern-voice-note (8f57380, D-062) checked against the contract, 20 of 20 with LANTERN_REPO
- Report given to the user for Gate 2; status stays `reviewing` until they approve.
## 2026-12-20 gate | docs/plans/phase-6 done approved by user
- "Approve Gate 2", after the step 9 report: Vitest 30, cargo test 8, Python 146, none skipped; scenarios 9-10 pass; the Wisp branch lantern-voice-note (8f57380) checked against the contract and left unmerged for the user.
## 2026-12-20 gate | docs/plans/phase-7 approved approved by user
- UI redesign plan approved in plan mode, with "Linked from" added and the graph idle CPU fix; branch ui-redesign.
## 2026-12-20 step | Phase 7 step 1: phase record, 9 before screenshots of the fake vault (docs/ui-redesign/before/), long fake page restoration-log in the fixture vault; baseline startup 762 ms, idle CPU 0.45 % (dashboard) and 42 % (graph) of one core; Vitest 30 pass
## 2026-12-20 step | Phase 7 step 2: graph render loop pauses 2 s after the layout settles and wakes on input; graph idle CPU 42 % -> 0.15 % of one core; Vitest 31 pass, tsc clean
## 2026-12-20 step | Phase 7 step 3: theme system (src/themes/tokens.css, theme.ts, Appearance dialog, --theme/--mode flags, title bar sync), Classic ported to tokens, Linked from, page titles on wikilinks, search snippets, graph legend and open-page node, plain error text; fonts and playwright-core installed; Vitest 50, cargo test 8, tsc clean
## 2026-12-20 step | Phase 7 steps 4-5: all five redesign themes committed one per style on ui-redesign (Glassmorphism 532b719, Neumorphism 09c33a4, Bauhaus 88f2c0d, Material 3 Expressive f95f670, Aurora 4cc7efe); overflow: clip top-bar scroll fix and visibilitychange pause for Aurora; Vitest 61, tsc clean
## 2026-12-20 step | Phase 7 step 6: gallery docs/ui-redesign/ (45 new screenshots + README with startup/CPU measurements and recommendation), Playwright CDP suite (app/tests/themes-cdp.mjs, 18/18 pass), UI scenarios 11-17 (app/tests/ui-scenarios.md); cargo test 8, Python 146, release rebuilt
## 2026-12-21 handoff | app/.handoff NEON-REPORT-20261220-183338 (Phase 7 steps 4-6, 532b719..19d23b2) reviewed by Claude: ACCEPT; fixes: docs/ui-redesign/ listed as a docs/ extra (W409 cleared), Aurora header comment; Vitest 61, tsc clean, waymark 0 errors 0 warnings
- Open: Aurora animated idle CPU 4-6 % is over the +2 % budget (user to choose slower steps, static blobs or keep); foreground checks; theme to polish.
## 2026-12-21 step | Phase 7: ui-redesign merged into main (no push)
## 2026-12-21 step | Phase 7 polish: Glassmorphism chosen by the user; calmer page tiles (hover/focus lift), gap-free dashboard grid, open-page node 4x larger (teal in Glass light); tile contrast added to the AA test; Vitest 61, tsc clean; idle CPU 0.15 % dashboard and graph; gallery glass-* images updated
## 2026-12-21 step | Phase 7: glass-polish merged into main (no push)
## 2026-12-21 handoff | handoffs/2026-12-21-phase-7-code-review/ (Neon, review only) reviewed by Claude: C1-C7 in docs/decisions.md; fixed: launch flags never saved by a later edit, Glass @supports fallback, contrast test over nested fills and every backdrop (Classic light and Glass dark --danger darkened/lightened for AA), solid graph legend, one startSession per run, prefers-reduced-transparency listener, Material card borders under more contrast, hex scan, focus and unmount tests; Vitest 63, tsc clean
## 2026-12-21 gate | docs/plans/phase-7 done approved by user
- "Approve Gate 2", after the step 9 report and the user's foreground checks (title bar sync, edge resize): Vitest 63, tsc clean, Python 146, cargo test 8, CDP 18/18 on the rebuilt release; Neon code review C1-C7 in docs/decisions.md.
## 2026-12-21 handoff | handoffs/2026-12-21-phase-8-plan-review/ (Neon, review only) reviewed by Claude: P1-P5 accepted (renderer-adapter interface, research probe and domains, frame-time bench, planted clusters and a self-contained bench file, idle sleep and light mode); plan updated
## 2026-12-21 gate | docs/plans/phase-8 approved approved by user
- "Approve Gate 1", after Neon's plan review (P1-P5 accepted) and the F1-F9 grill.
## 2026-12-21 step | Phase 8 step 1: fixture graphs app/fixtures/graphs/graph-{small,medium}.json (150/1,500 nodes, committed) and graph-large.json (10,000, git-ignored), from tools/tests/make_graph_fixtures.py (planted communities, clusters_of on small/medium, created dates over 3 years); test_graph_fixtures.py; Python 149
## 2026-12-21 step | Phase 8 step 2: research report docs/research/graph-visuals.md (13 visual styles, 14 interaction styles, rendering approaches, black-hole technique and cost, 17 prior-art projects; every source opened, licences noted); Neon's half re-checked source by source (R1-R4 in decisions); shortlist of 6 for Stop 1
## 2026-12-21 step | Phase 8 Stop 1: user approved all six shortlisted styles and the seven prototype installs (F10, F11)
## 2026-12-21 step | Phase 8 step 3: prototypes/graph-styles/ set up (Vite + TS, 195 MB node_modules git-ignored): shared layer (seeded cluster-aware d3-force-3d layout in a worker, Classic tokens, renderer-adapter base, idle sleep, picking, labels, search, bench, recorder, context counter) and the first style, Constellation; tsc clean, pick round-trip checked in the browser pane
## 2026-12-21 step | Phase 8 step 4 (part 1): one-file bench build (classic inline worker for file://; minified #rrggbbaa tokens parsed), tests/smoke.mjs 36/36 in headless Edge (contexts, non-blank canvas in each mode, pick round-trip, idle sleep, all styles at 10,000 nodes); light-mode bloom bug found and fixed; gallery screenshots and README; fps waits on the user's desktop and laptop runs
## 2026-12-21 step | Phase 8 step 5: Neon's prototype review (via the usage-limit hand-off, main checkout; scope checked) reviewed by Claude: N1-N5 accepted, N6 noted for Phase 9 (docs/decisions.md); rebuild and smoke 36/36; gallery screenshots regenerated
## 2026-12-22 step | Config tidy from the prompt audit: AGENTS.md Map row for app/ no longer says "leave it as it is"; ingest and lint skill descriptions point to vault/GUIDE.md; the Write and NotebookEdit deny rules on vault/raw/ removed (Claude Code never matches them; Edit(/vault/raw/**) covers every file-editing tool)
## 2026-12-22 step | Phase 8 step 4: the laptop's first bench runs discarded (P50 0.0 ms): changing hover inside the frame hook started an extra rAF loop each time; loop fixed, bench stops on duplicate frames, smoke test covers it (37/37); 9 full-length headless bench runs read 11.1 ms at 90 Hz; rebuilt page waits on the user's rerun
## 2026-12-22 step | Phase 8 step 4: laptop bench in (docs/research/graph-gallery/bench/laptop.json): 42 runs, P50 11.1 ms in all (the 90 Hz limit), every style passes the laptop target; one run (Constellation medium Low) paused about 4 s, noted as a one-off; desktop run and clips still to come
## 2026-12-22 step | Phase 8 step 4: desktop bench in (docs/research/graph-gallery/bench/desktop.json): 42 runs, P50 6.2 ms in all (the 160 Hz limit), every style passes the desktop targets; it ran in Firefox 162, not Edge, so Phase 9 confirms speed in the app; no clips recorded; Gate 2 presented
## 2026-12-22 gate | docs/plans/phase-8 done approved by user
## 2026-12-22 step | Phase 8 Gate 2: user picked all six styles for Phase 9 (F12); closed without clips (F13); app speed to be confirmed in Phase 9 (F14)
## 2026-12-22 step | Phase 9 planned (docs/plans/phase-9.md); decisions E0-E16 made by Claude, the user away and having handed over approvals
## 2026-12-22 handoff | phase-9-plan-review to neon (isolated, review only)
## 2026-12-22 handoff | handoffs/2026-12-22-phase-9-plan-review/ (Neon, review only) reviewed by Claude: E17-E22 in docs/decisions.md, five accepted and one in part; plan updated
## 2026-12-22 gate | docs/plans/phase-9 approved approved by user
- In advance, not in person: "im going to be gone so do everything automatically with help from gemini 4 neon" (E0).
## 2026-12-22 step | Phase 9 steps 2-5: the graph view runs on app/src/graph/ (one engine, seven style modules, quality governor, settings), with the style panel, timeline, list view, focus mode and keyboard; Rust flags --graph-style and --quality and the log_line command; 3d-force-graph gone; small graphs framed and lit for 1-15 pages; Vitest 81, cargo test 9, tests/graph-styles.mjs all passed in headless Edge (every style at 1, 3, 15 and 1,500 pages, six theme and mode pairs)
## 2026-12-22 handoff | phase-9-style-polish to neon (isolated): the visual weak spots of five styles
## 2026-12-22 handoff | handoffs/2026-12-22-phase-9-style-polish/ (Neon) landed and reviewed by Claude: all seven fixes kept (E29); the style panel stands beside the map, the timeline under it, log_line allowed in the app's command list; Vitest 81, cargo test 9, Python tests 149, graph-styles.mjs all passed (with 900 x 600 added)
## 2026-12-22 handoff | phase-9-code-review to neon (isolated, review only)
## 2026-12-22 handoff | handoffs/2026-12-22-phase-9-code-review/ (Neon, review only) reviewed by Claude: eight points, six accepted and two in part (E30-E37), each fixed; Vitest 91, cargo test 9, graph-styles.mjs all passed
## 2026-12-22 gate | docs/plans/phase-9 done approved by user
- In advance, not in person: "do everything automatically ... and when you have finished phase 9 write a report" (E0). The user hasn't seen the result yet.
## 2026-12-22 step | Phase 9 closed: report in docs/plans/phase-9.md; prototypes/ removed (F9, last at 4958e04); app pictures and frame times in docs/research/graph-gallery/; Cua Driver scenarios 18-25 and graph-cdp.mjs pass on the final build; no Phase 10 (E38)
## 2026-12-22 step | Phase 10 planned: renderer tested in the packaged app (WebGPU works without flags), reference notes in docs/research/graph-realism.md, plan in docs/plans/phase-10.md, decisions X1-X9
## 2026-12-22 handoff | phase-10-plan-review to neon (isolated, review only)
## 2026-12-22 handoff | handoffs/2026-12-22-phase-10-plan-review/ (Neon, review only) reviewed by Claude: X10-X16 in docs/decisions.md, five accepted and two in part; plan updated; the film chain tested on both backends
## 2026-12-22 gate | docs/plans/phase-10 approved approved by user
- "Approve Gate 1", in the chat, after the renderer test and Neon's plan review. The desktop hasn't run the renderer test yet.
## 2026-12-22 step | Phase 10 step 1: feature table with Extreme, page and cord physics, camera rig, engine actions (grab, throw, breeze, pulse, wave), resolution steps, the old style kept on screen while the next is built, Flat map on the new physics; Vitest 123, browser run green
## 2026-12-22 step | Phase 10 step 2: one WebGPU stage with its WebGL2 fallback, film chain, and Lantern festival rebuilt on it (paper, water, mist, cords, golden hour), look round 1 fixed; cords start at rest instead of being kicked; browser run now covers all five presets on both backends; Vitest 124, browser run green
## 2026-12-22 step | Phase 10 step 3: Lantern festival finished at five presets after two look rounds; laptop GPU times meet every target (Extreme at 2944x1840, 15 and 1,500 pages: 16.4 and 21.2 ms dark, 23.8 and 29.7 ms light); gallery and notes in docs/research/graph-gallery/extreme/; stopped at the look check
## 2026-12-22 gate | Phase 10 look check: "Approve look check", in the chat. Lantern festival sets the bar for the other styles; the desktop is still unmeasured
## 2026-12-22 step | Phase 10 step 4: the speed page, `lantern.exe --test-mode --graph-bench` (about 4 minutes, invented pages, never a vault); checked in the packaged app with Lantern festival at all five presets
## 2026-12-22 handoff | Phase 10 step 5: four bounded pieces to Neon, isolated: erosion, light bending, neuron shape, engraved atlas
## 2026-12-22 handoff | Phase 10 step 5: Neon's four pieces landed and accepted (X17-X20): neuron shapes, light-bending table, erosion, engraved atlas; `handoff verify` clean, all their tests pass here
## 2026-12-22 step | Phase 10 step 5: Neural rebuilt after two look rounds: grown cells with spines and nuclei, axons with synapses, firing cells (firing.ts), Golgi stain in light mode; hue within 6 degrees of the legend; shared parts moved to parts.ts; ambient occlusion built; Vitest 166, browser run green
## 2026-12-22 step | Phase 10 step 5: Black hole rebuilt after two look rounds: real light bending for the picture, names and clicks; disc with Doppler, redshift and shearing streaks; pages are young stars with dust discs; orbits that take a throw; hue within 10 degrees; Extreme 14.5 ms at 1,500 pages; Vitest 167, browser run green
## 2026-12-22 step | Phase 10 step 5: Galaxy rebuilt after two look rounds: a disc of gas, dust lanes and pink clouds with real thickness; pages are stars in hollows of their own cloud; everything turns; hue within 12 degrees; Extreme 25.0 ms at 1,500 pages on the laptop; threads shared with Black hole; Vitest 167, browser run green
## 2026-12-22 step | Phase 10 step 5: Topographic rebuilt after two look rounds: weathered islands, sea with shallows, foam and reflections, clouds with shadows, lighthouses, boats on routes, islands that rise on the timeline; hue within 3 degrees; Extreme 23.7 ms at 1,500 pages on the laptop; ghosts after a throw fixed for every style; Vitest 176, browser run green
## 2026-12-22 step | Phase 10 step 5: Constellation rebuilt after two look rounds: a real night sky over hills and a lake, and an engraved atlas on a desk; figures draw themselves; hue within 12 degrees; Extreme 8.2 ms at 1,500 pages on the laptop; recovery from a lost graphics device now tested on WebGPU; Vitest 184, browser run green
## 2026-12-22 edit | Phase 10: the Extreme times logged above for Black hole, Galaxy, Topographic and Constellation were wrong (measured at 1400x860, not at the laptop's size). At 2944x1840 and 1,500 pages they are 24.3, 36.0, 29.6 and 22.6 ms; corrected in the gallery's README, cause in X36
## 2026-12-22 step | Phase 10 step 6, first part: every style, preset and page count drawn in the browser (140 cases on WebGPU; WebGL2 once per style and preset), packaged app with a real throw, a lost graphics device and a restart at Extreme; official laptop times with 1,500 pages drawn in bench/phase10-laptop-{dark,light}.json (High at most 15.5 ms, Ultra 24.8, Extreme 13.7 to 42.3); old three.js base and the renderer test removed before the review; Vitest 184
## 2026-12-23 handoff | Phase 10 step 7: Neon's code review answered (X37-X45: eight accepted, one in part); switching styles no longer leaves graphics memory behind; missing planned tests added
## 2026-12-23 step | Phase 10 step 8: docs updated, report in docs/plans/phase-10.md; every automated suite green after the review's fixes, laptop times measured again; stopped at Gate 2, the desktop is still unmeasured
## 2026-12-23 gate | docs/plans/phase-10 done approved by user
## 2026-12-23 step | Phase 11 planned: brain shape, regions and constellations tried in throwaway code (pictures in docs/research/graph-shapes/), star data checked with its licences, plan in docs/plans/phase-11.md, decisions Y1-Y7
## 2026-12-23 handoff | phase-11-plan-review to neon (isolated, review only)
## 2026-12-23 handoff | handoffs/2026-12-23-phase-11-plan-review/ (Neon, review only) reviewed by Claude: Y8-Y13 in docs/decisions.md, four accepted and two in part; plan updated; stopped at Gate 1
## 2026-12-23 gate | docs/plans/phase-11 approved approved by user
- "Approve with Chinese", in the chat: the plan, and the Chinese figures under CC BY-SA (Y7).
## 2026-12-23 handoff | phase-11-figures to neon (isolated): the star data converter
## 2026-12-23 handoff | handoffs/2026-12-23-phase-11-figures/ (Neon) reviewed by Claude: the star data converter, accepted unchanged; on the real files 89 constellations and 182 Chinese figures
## 2026-12-23 step | Phase 11 steps 1-5: the whole graph beside the visible one, `--demo`, star data with notices and credits, the brain with its regions in Neural, real constellations in Constellation; decisions Y14-Y18; Vitest 220, Python 158, Rust 9, browser checks for both styles green; pictures in docs/research/graph-shapes/check-*.png; stopped at the shape check
## 2026-12-23 gate | docs/plans/phase-11 shape check approved by user
- "Approve shapes", in the chat: the brain with its firmer surface, and the constellations.
## 2026-12-23 step | Phase 11 step 6: the brain's links as tracts, waves of firing, background cells, region colours, forming shot; cells no longer fly off on opening
## 2026-12-23 step | Phase 11 step 7: constellation names in the legend, the sky and the engraved sheet; real links as arcs; dotted areas, ruled lines
## 2026-12-23 step | Phase 11 step 8: every style's browser tests, --demo in the packaged app, Cua 34-41, speed, gallery, seven figures beside the IAU's charts; re-clustering measured
## 2026-12-23 step | Phase 11 code review by Neon: nine of ten points accepted and fixed with tests (crash with one visible page, forming shot, stuck figures, look-alike Chinese figures); report written, stopped at Gate 2
## 2026-12-23 gate | docs/plans/phase-11 done approved by user
## 2026-12-23 step | Desktop speed run by the user: all 35 runs at 160 Hz, every Phase 10 and 11 target met; docs/research/graph-gallery/bench/phase11-desktop.json
## 2026-12-23 step | README demo: three recordings of invented pages (app/tests/readme-demo.mjs), and the notes for release v0.1.0
## 2026-12-23 decision | Y36: the GitHub repo goes public from the branch `public`, which never held the vault's notes; tools/hooks/pre-push refuses them
## 2026-12-23 step | GitHub repo made public from the branch public (86c492c) and release v0.1.0 published; checked signed out
## 2026-12-23 step | MIT licence (as Wisp) and a GitHub description
