# Phase 3 Code Review (Neon)

Reviewed `git diff 8237c64..HEAD` against `AGENTS.md` and `docs/plans/phase-3.md`. Implementation tracks the plan closely and is concise. Ranked findings:

## Bugs

1. **[High] Footnotes before `:` fail lint (`tools/lint_wiki.py:26,153`).**
   `FOOTNOTE_REF` uses `(?!:)`, skipping valid prose like `Three reasons[^1]:` even though `FOOTNOTE_DEF.sub` already stripped start-of-line definitions. Lint falsely reports `defined but never referenced`. Drop `(?!:)`.

2. **[High] Duplicate footnote definitions silently overwrite (`tools/lint_wiki.py:152`).**
   `defs = {m[1]: ...}` drops earlier definitions sharing a label, letting malformed links, outside-`raw/` targets, or uncited sources pass unchecked. Reject duplicate labels.

3. **[High] Absolute paths and backslashes pass `sources` (`tools/lint_wiki.py:164-170`).**
   `wiki / unquote(link[1])` discards `wiki` for absolute paths (`/…/vault/raw/a.md`, `C:/…`), and `..\raw\a.md` resolves on Windows—passing lint while breaking portable links. Require relative POSIX paths (`../raw/…`).

4. **[Medium] `summary_names()` crashes on `raw/` or `raw/.` (`tools/lint_wiki.py:113,216`).**
   `Path(raw_path).relative_to("raw").with_suffix("")` raises unhandled `ValueError` for `sources: ["raw/"]`, `"raw/."`, or `"raw/a/.."`. Guard `under_raw.name` before `with_suffix`.

5. **[Medium] Frontmatter is scanned as Markdown (`tools/lint_wiki.py:139-141,151`).**
   `body` is computed but unused; `plain` runs `CODE.sub` over full `text`. Raw paths in `sources:` (or footnote labels) with `[[…]]`, `[^…]`, or ```` ``` ```` cause false errors or eat body text. Scan `body` and strip footnote definitions before `WIKILINK`.

6. **[Medium] Case-sensitive slug check misses clashes (`tools/lint_wiki.py:183-188`).**
   `raw/Naps.md` doesn't flag `wiki/naps.md` on Windows/wikilinks because stems aren't lowercased. Line 186 also skips dotfiles in `outputs/` but not dot-folders (unlike `raw_files()`).

7. **[Low] Empty `## Fed into` at EOF without `\n` fails (`tools/lint_wiki.py:28`).**
   `^## Fed into[ \t]*\n` rejects a summary ending right after the heading.

## Risks & Deviations from Plan

8. **[High] Hook allows commits citing uncommitted raw files (`tools/hooks/pre-commit:14`).**
   Only `vault/wiki/` is checked for unstaged/untracked changes. Forgetting `git add vault/raw/<file>` still passes working-tree lint, committing broken provenance. Line 20 also checks `--version`, not Python >= 3.9 (`is_relative_to`).

9. **[Low] Minor deviations / edge cases.**
   - Duplicate `sources:` entries on content pages pass via `set()` (`lint_wiki.py:173`).
   - `oldest_first` uses OS-dependent `str(Path(...))` instead of `.as_posix()`, and sorts `-10` before `-2` (`lint_wiki.py:263`).
   - `.claude/skills/lint/SKILL.md:10` ("run lint again until 0 errors") conflicts with partial user approval when other errors remain.

## Missing Tests (`tools/tests/test_lint_wiki.py`)

- Footnote ref before `:`, duplicate footnote defs, footnotes in code blocks.
- Absolute/backslash footnote targets, duplicate `sources:`, `sources: ["raw/"]`.
- Raw paths with `[[…]]`/`[^…]`, case-insensitive slug clashes, empty `## Fed into` at EOF.
- Self-links and `log.md`/`overview.md` links not clearing orphans; missing `index.md`/`Groups:`; automated `pre-commit` hook tests.
