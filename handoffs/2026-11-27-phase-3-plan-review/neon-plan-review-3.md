# Phase 3 Plan Review

## Risks (ranked)

1. **`src-<raw stem>` breaks on arbitrary raw names and duplicate stems.** `AGENTS.md` allows any folder layout and filename in `vault/raw/` (spaces, uppercase, duplicate stems like `2026/notes.md` and `2027/notes.md`). `src-<raw stem>` either produces illegal non-kebab slugs or collides across folders/extensions.
2. **`--uningested` inverts same-day continuations and relies on `mtime`.** In ASCII `'-' < '.'`, so `...-id-2.md` sorts before `...-id.md`, ingesting a continuation before its parent chat. `mtime` also resets across git clones.
3. **Pre-commit hook traps on Windows and partial staging.** In Git Bash, `python` may be absent or hit the Store alias (probe `python3`/`python`/`py -3` by executing a check). Existing `tools/hooks/pre-commit` exits early when `vault/raw/` is unchanged and must be restructured. Linting the working tree lets broken staged files pass if fixed unstaged.
4. **Provenance gaps in `sources`.** Checking only `[^n]:` link definitions misses unreferenced definitions, dangling `[^n]` refs, linkless footnotes, `sources: []`, path traversal (`../raw/../wiki/x.md`), and encoding beyond `%20` (use `unquote` + resolved `is_relative_to`).

## Missing pieces

1. **Empty-vault `index.md`.** Current `vault/wiki/index.md` has `Groups: (none yet)`; naive comma-splitting fails lint before the first ingest.
2. **Special pages, link syntax, and `wiki/` hygiene.** Clarify that `links` still checks `index.md`/`log.md`/`overview.md` (ignoring code spans/fences), whether `[[slug#heading|text]]` is valid, and flag subfolders, non-`.md` files in `vault/wiki/`, and case-insensitive slug clashes on Windows.
3. **`/ingest` dirty-tree and failure handling.** Refuse `/ingest` if `vault/wiki/` has uncommitted changes; specify rollback or cleanup when file *k* of `/ingest N` fails.
4. **Parsing and `## Fed into` consistency.** Parse `sources:` with `json.loads` (commas in paths), validate dates (`fromisoformat`, `updated >= created`), handle CRLF, and verify `## Fed into` matches pages citing that raw file—not just heading presence.

## What I'd do differently

1. **Don't let `## Fed into` clear `orphan`.** Every page traces to a raw file listed in `## Fed into`, so `orphan` becomes nearly dead for isolated topics/people/decisions. Exclude summaries from inbound orphan links (or warn separately).
2. **Close staged-vs-worktree drift** by refusing wiki commits when `vault/wiki/` has unstaged changes (or linting `git show :path`).
3. **Order `--uningested` by stem/continuation chain**, not raw path, and drop `mtime`.

## Open questions

1. How should `src-<raw stem>` handle spaces, uppercase, or duplicate stems in `vault/raw/`?
2. Should `/ingest` check `sources:` (matching `AGENTS.md`) rather than `src-…` filename to refuse re-ingest?
3. Can `/lint` propose fixes for warnings, or only errors and settleable conflicts?
