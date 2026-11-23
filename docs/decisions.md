# Decisions

## 2026-11-23 — Neon's review of the Phase 1 plan

Neon (Gemini 4 Neon via `agy`) reviewed [plan-phase1.md](plan-phase1.md) in review-only mode. Each point, Claude's verdict and the reason:

| # | Neon's point | Verdict | Reason |
|---|---|---|---|
| R1 | Personal vault and app code in one repo mixes histories and could leak notes if the repo is ever shared | REJECT | You chose to commit the vault to this private repo; splitting now adds a second repo before any code exists. **You decided: keep it in this repo; Lantern is for your use only.** |
| R2 | Committing after each ingest can sweep in unrelated app or raw work | ACCEPT | Commits now stage only the paths the ingest touched, never `git add -A`. |
| R3 | `[[slug]]` can be ambiguous if a raw or output file shares the basename; spaces in raw names break footnote links | ACCEPT | Slugs must be unique across all of `vault/`; spaces in link targets are written as `%20`. |
| R4 | Deny rules on `vault/raw/**` can fail silently if the pattern is wrong | ACCEPT | The build tests the rule with a write attempt that must be refused. |
| M1 | No rule for telling a settling note from a third contradicting source, or what happens to settled claims | ACCEPT | A note settles only if it names the claim; the conflict entry is then removed and the resolution logged. |
| M2 | Paths, batch-ingest commits and `outputs/` handling are unspecified | ACCEPT | `sources:` paths are vault-relative with `/`; one commit per raw file; outputs are committed but not logged unless they change the wiki. |
| M3 | Lint has no concrete checklist | ACCEPT | Added seven checks to the plan so lint is testable. |
| M4 | `index.md` format unfixed; reading all of `log.md` won't scale | ACCEPT | Fixed the index line format; routine ingests read only recent log entries. |
| D1 | Put `vault/` in a separate private repo | REJECT | Same point as R1. **You decided: keep it in this repo.** |
| D2 | Prefix `source-summary` slugs with `src-` | ACCEPT | Stops summaries colliding with topic slugs and makes them easy to filter. |
| D3 | Make `index.md` the registry of `group` labels | ACCEPT | A `Groups:` line at the top of the index, checked by lint, avoids scanning every page. |
| Q1 | Do short correction notes still get a `source-summary`? | ACCEPT | Yes: every raw file gets one, which keeps un-ingested detection working. |
| Q2 | Who commits new raw files? | ACCEPT | The ingest commit includes the raw file being ingested if it isn't committed yet. |
| Q3 | Does Neon read `AGENTS.md` automatically? | ACCEPT | The neon skill's brief will tell Neon to read and follow `AGENTS.md`, which works whether or not it loads automatically. |

## 2026-11-23 — Where phase completion is recorded

- `vault/wiki/log.md` is wiki history only (`ingest` and `edit` entries). Phase completion is recorded in `docs/roadmap.md` as `done YYYY-MM-DD` and in the commit message `Complete Phase N: <name>`. Changes step 9 of the `lantern-next` skill, which originally added a `log.md` entry.
