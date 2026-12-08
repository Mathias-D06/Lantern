# Phase 1 Plan Critique

## Risks (ranked)
1. **Personal vault + app in one repo:** Storing `vault/` alongside `app/` interleaves note and code histories and risks leaking private personal data if `app/` is ever shared or open-sourced.
2. **Unsafe auto-commit staging:** Making a commit after each ingest can sweep in uncommitted `app/` work or other un-ingested `raw/` files unless `AGENTS.md` mandates explicit file staging.
3. **Obsidian link collisions & broken raw URLs:** Obsidian resolves `[[slug]]` across all of `vault/`; any `raw/` or `outputs/` file sharing a basename with a `wiki/` page creates ambiguous links. User-chosen `raw/` filenames with spaces/special characters will also break `(../raw/...)` footnote links unless URL-encoded.
4. **Unverified deny rules:** Path-pattern mismatches in `.claude/settings.json` (`Edit`/`Write` on `vault/raw/**`) fail silently; verify they actually block writes before trusting them.

## Missing Pieces (ranked)
1. **Conflict-resolution rules:** Define how the AI distinguishes a raw note that *settles* a conflict from a third contradicting source, and whether settled claims are removed or archived.
2. **Ingest & path specifics:** Mandate vault-relative POSIX paths (`/`) in `sources:` (important on Windows), clarify batch-ingest commits (one commit per raw file vs. one combined commit), and define `outputs/` git/logging rules.
3. **Concrete `lint` checklist:** Specify exact invariants (`sources:` equals footnote set, broken `[[links]]`, orphan pages, un-ingested `raw/` files, valid frontmatter) so linting isn't vague.
4. **Context-scaling rules:** Fix a one-line format for `index.md` and tell the AI not to read full `log.md` on routine ingests.

## What I'd Do Differently (ranked)
1. **Split `vault/` into a separate private repo:** Isolates sensitive notes from app code and keeps both commit histories clean.
2. **Prefix `source-summary` slugs with `src-`:** Prevents slug collisions with topics in a flat `wiki/` folder and makes summaries easy to filter in Obsidian.
3. **Make `index.md` the canonical `group` registry:** Including each page's `group` in `index.md` lets the AI reuse labels consistently without scanning every page's frontmatter.

## Open Questions
1. Should short correction/conflict-resolution notes in `raw/` still create a `source-summary` page (given un-ingested detection relies on `source-summary` pages)?
2. Who commits new `raw/` files—you before ingest, or the AI in the ingest commit?
3. Does Neon auto-load `AGENTS.md`, or should `.claude/skills/neon/SKILL.md` instruct it to read `AGENTS.md`?
