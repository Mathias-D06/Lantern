# Lantern roadmap

One phase at a time, run with `/lantern-next`. Status is `todo`, `in-progress` or `done YYYY-MM-DD` (the completion date). Plans live in `docs/plans/phase-N.md`; decisions in `docs/decisions.md`.

- [x] **Phase 1 — Vault and rules** · `done 2026-11-23`
  Vault folders, `AGENTS.md` rules, `raw/` protection (deny rules and pre-commit hook). Plan: `docs/plan-phase1.md`.

- [x] **Phase 2 — Claude export importer** · `done 2026-11-23`
  `tools/import_claude.py`, standard library only. One file per conversation in `vault/raw/claude/YYYY/MM/`. Re-runs are append-only: a continued chat gets a new dated file, never an edit. `--dry-run` flag. Tests run against a fake export.

- [x] **Phase 3 — /ingest and /lint skills** · `done 2026-11-27`
  Skills that turn raw files into wiki pages following `AGENTS.md`, keep `index.md`, `log.md` and `overview.md` up to date, and run the lint checks.

- [ ] **Phase 4 — Graph builder** · `todo`
  `tools/build_graph.py` writes `vault/graph/graph.json` with nodes, groups, link counts and clusters.

- [ ] **Phase 5 — Lantern app** · `todo`
  `app/`: Tauri v2 + React + TypeScript + 3d-force-graph. Graph view, page panel, dashboard, search. Neon builds the frontend; Claude reviews.

- [ ] **Phase 6 — Extras** · `todo`
  Notion and Gemini importers, daily resurface, Wisp voice hook. Scoped with you when we get there.
