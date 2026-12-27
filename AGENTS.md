# Lantern

Lantern is a personal second brain: the user's original material lives in `vault/raw/`, and you maintain a linked wiki built from it in `vault/wiki/`. The wiki's one non-negotiable property is **provenance**: every claim traces back to the raw file it came from.

## Start here
- Working on the wiki (ingest, edit, query, lint): read `vault/GUIDE.md` and follow it.
- Working on the code: read `README.md`. The viewer is in `app/`, the wiki's Python tools are in `tools/`.

## Rules
- Files in `vault/raw/` are permanent. Read, cite and `git add` them; never change, rename or delete them. `.claude/settings.json` denies Claude's file tools there, and the pre-commit hook refuses such commits.
- Everything in `vault/` except `GUIDE.md` is the user's personal content. Never copy it into code, tests or examples; use the invented vaults in `app/fixtures/`.
- Never push. The user does that.

## Tests
- `python -m unittest discover tools/tests`
- In `app/`: `npx vitest run` and `npx tsc --noEmit`; in `app/src-tauri/`: `cargo test`
