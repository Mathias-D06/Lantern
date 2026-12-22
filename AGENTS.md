# Lantern

Lantern is a personal second brain: the user's original material lives in `vault/raw/`, and you maintain a linked wiki built from it in `vault/wiki/`. The wiki's one non-negotiable property is **provenance**: every claim traces back to the raw file it came from. Design history is in `docs/plans/phase-1.md` and `docs/decisions.md`.

## Start here
1. Read this file.
2. Run `python tools/waymark.py check`. On Windows, if `python` opens the Microsoft Store or
   isn't found, use `py -3` or `python3`. It prints the findings and then the last 5 `LOG.md` entries.
   If you can't run it at all, read the last 5 entries of `LOG.md` yourself.
3. Open the `GUIDE.md` of the area named in **Now**, and follow it. The vault's rules and its
   ingest, edit, query and lint procedures are in `vault/GUIDE.md`; the build phases are in `docs/GUIDE.md`.
4. When you finish a step: append to `LOG.md`, update **Now**, run `check --fix`, commit.

## Now
- focus: `app/`
- next: Phase 8: the user's bench runs (desktop, laptop) and desktop clips, then Gate 2 (style picks). Step 5 review done (N1-N6)
- waiting: user bench JSON from both machines (docs/research/graph-gallery/bench/) and clips; laptop's first runs discarded (bench bug, fixed 2026-12-22), rerun with the new build
- updated: 2026-12-22

## Map
| Path | Form | Holds | Delegate |
|---|---|---|---|
| `docs/` | shelf | One record per roadmap phase in `plans/`, their generated index `roadmap.md`, and `decisions.md` | yes |
| `vault/` | pool | The second brain: the user's originals in `raw/` become cited wiki pages in `wiki/` | yes |
| `vault/raw/` | - | readonly: the user's original material. Read, cite and `git add` it; never change it | no |
| `vault/wiki/` | - | The wiki pages made from `raw/`: personal content, kept out of every hand-off | no |
| `vault/outputs/` | - | Saved query answers: personal content, kept out of every hand-off | no |
| `vault/graph/` | - | The graph built from the wiki (Phase 4): personal content, kept out of every hand-off | no |
| `app/` | - | The viewer (Phase 5 onward) | yes |
| `prototypes/` | - | Phase 8 graph-style prototypes on the fixture graphs only; no personal content. Deleted in Phase 9 (F9) | yes |

## Rules
- Never push.
- Files in `vault/raw/` are permanent: `.claude/settings.json` denies Claude's file tools there, and the
  pre-commit hook (`sh tools/install-hooks.sh`, once per clone) refuses changes to them and wiki commits that fail lint.
- Delegates work through `handoffs/` (`handoffs/GUIDE.md`) and never in a checkout that contains `vault/raw/` files.

## Open questions
- None yet.
