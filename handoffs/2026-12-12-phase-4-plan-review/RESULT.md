---
status: complete
---

## Done

1. **Graph (K1–K5) — Label propagation fails under both update modes.**
   Sync vs. async updates and mutual-edge weights aren't specified. **Synchronous** updates oscillate forever on bipartite graphs: `a—b` swaps `(a,b)↔(b,a)` for 100 passes, splitting into two clusters (stars too). **Asynchronous** updates converge, but fixed slug order + smallest-label tie-break causes Pass-1 collapse: 5-cliques `a1..a5`, `b1..b5` bridged by `a5—b1` merge into `a2` when `b1` hits a weight-1 tie before `b2..b5` cluster.
   **Fix:** Sum mutual weights (`w_ab+w_ba`), exclude links *from* special pages, and use async per-pass hash order (`sha256(f"{pass}:{slug}")`) or deterministic greedy modularity.

2. **Shared page parser (B01, B04) — `strip_code` can swallow pages; `page_title` ignores fences.**
   Inline ```` ```foo``` ```` at line start opens an unclosed fence, hiding later links, footnotes, and HTML. Ignoring 0–3 space indents breaks list fences; matching inline code across blank lines lets two stray backticks erase intervening paragraphs. `page_title` on raw `body` grabs fenced `# comments`; on `strip_code(body)` it drops inline code.
   **Fix:** Use CommonMark fences (0–3 leading spaces, no backticks in backtick info strings, closing fence trailing spaces only), match inline code per paragraph, and strip fences only for `page_title`.

3. **Lint changes (K7, K8) — HTML/scheme bypasses, false positives, unwired `resolve()`.**
   Inline-only checks miss `[r]: javascript:...`, `[x](<javascript:...>)`, uppercase/spaced/entity schemes, `<javascript:...>` autolinks, and multiline `<img\nsrc=x>`. Naive `<[A-Za-z/].*>` rejects `<a@b.com>` and `a<b and c>d`; naive `:` rejects `page.md#sec:1`. In `lint_wiki.py`, `index.md`, `## Fed into`, and `orphan` use raw `WIKILINK` strings, so slug-form warnings still cause false errors/orphan warnings.
   **Fix:** Check inline, reference, and autolink targets; decode entities and strip spaces/`<>` before RFC 3986 scheme checks; allow only `http(s)`/`mailto`/email autolinks; use `re.S` for HTML; wire `resolve()` into `page["links"]` and `## Fed into`.

4. **Workflow and hook (K4) — Stale `graph.json` can land; CRLF breaks `--check`.**
   `pre-commit` line 24 skips checks when committing `graph.json` edits/deletes without touching `vault/wiki/`. Checking `git diff --quiet` alone misses untracked `graph.json`. Windows `core.autocrlf=true` checks out CRLF, breaking `--check` on valid commits.
   **Fix:** Trigger on staged `vault/wiki/` or `vault/graph/`; require `graph.json` tracked and clean; set `vault/graph/graph.json text eol=lf` in `.gitattributes`.

5. **Files, Tests, Done means — Missed S05 edit; stale baseline.**
   Audit S05 requires updating `docs/plans/phase-5.md` (no raw HTML, escaped labels/tooltips, strict CSP), omitted here; tests cite 114, not 121.
   **Fix:** Add `phase-5.md` to `## Files`/`## Done means`; update baseline to 121.

## Not done
None.

## Could not verify
Live `pre-commit` run (review-only).

## Files changed
`handoffs/2026-12-12-phase-4-plan-review/RESULT.md`
