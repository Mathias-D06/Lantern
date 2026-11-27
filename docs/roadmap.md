# Lantern roadmap

One phase at a time, run with `/lantern-next`. Status is `todo`, `in-progress` or `done YYYY-MM-DD` (the completion date). Plans live in `docs/plans/phase-N.md`; decisions in `docs/decisions.md`.

- [x] **Phase 1 — Vault and rules** · `done 2026-11-23`
  Vault folders, `AGENTS.md` rules, `raw/` protection (deny rules and pre-commit hook). Plan: `docs/plan-phase1.md`.

- [x] **Phase 2 — Claude export importer** · `done 2026-11-23`
  `tools/import_claude.py`, standard library only. One file per conversation in `vault/raw/claude/YYYY/MM/`. Re-runs are append-only: a continued chat gets a new dated file, never an edit. `--dry-run` flag. Tests run against a fake export.

- [x] **Phase 3 — /ingest and /lint skills** · `done 2026-11-27`
  Skills that turn raw files into wiki pages following `AGENTS.md`, keep `index.md`, `log.md` and `overview.md` up to date, and run the lint checks.

- [ ] **Phase 3b — Full input support, tested on fake data only** · `todo`
  PDFs, images, audio and video, with a regenerable extracted-text folder beside the untouched originals, page citations for PDFs and timestamp citations for audio and video, and `AGENTS.md`, ingest and lint support for both. All extraction runs locally on this PC (AMD RX 9070 XT, so no CUDA). Notion importer (export ZIP of Markdown and CSV, no API keys; nested pages, databases, ID-suffixed names) and Gemini importer (Google Takeout). A decision on how large media is stored in git. Claude designs the `AGENTS.md` changes and a shared importer interface; Neon builds both importers and at least one extractor against it. Tested only on synthetic fixtures in a throwaway vault; no real material goes in until each real export's dry run is approved.

- [ ] **Phase 4 — Graph builder** · `todo`
  `tools/build_graph.py` writes `vault/graph/graph.json` with nodes, groups, link counts and clusters.

- [ ] **Phase 5 — Lantern app** · `todo`
  `app/`: Tauri v2 + React + TypeScript + 3d-force-graph. Graph view, page panel, dashboard, search. Neon builds the frontend; Claude reviews.

- [ ] **Phase 6 — Extras** · `todo`
  Daily resurface, Wisp voice hook. Scoped with you when we get there. (The Notion and Gemini importers moved to Phase 3b.)
