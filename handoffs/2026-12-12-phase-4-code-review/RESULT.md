---
status: complete
---

## Done

1. **`tools/lint_wiki.py` (`strip_inline`) — Escaped backticks, backticks in tags/URLs, and empty deletion break code stripping.**
   `strip_inline` pairs every `` ` `` run blindly. An odd-backslash `` \` `` isn't a CommonMark opener, so `` \` <script>alert(1)</script> [e](javascript:1) ` `` hides live HTML/links/broken wikilinks/footnotes, while ``Use \` then `<b>x</b>` `` mis-pairs and falsely flags `<b>`. Backticks inside tags or URLs (`<img src=x onerror=alert(1) alt="`"> \``; `[a](https://x/?q=\`) [e](javascript:1) \``) pair with a later `` ` `` and erase `>` or the unsafe link. Deleting spans to `""` also glues neighbors (``<`x`a>`` → `<a>`).
   **Fix:** Respect odd-backslash escapes on openers only (not closers); replace spans with `" "`; scan inline code left-to-right with HTML tags/autolinks/link destinations so backticks inside them don't open spans.

2. **`tools/lint_wiki.py` (`HTML_TAG`) — Valid raw HTML slips past.**
   Requiring `\s` before attributes and `[^<>]*` lets `<img alt="<" src=x onerror=alert(1)>` (quoted `<`), `<svg/onload=alert(1)>` (HTML5 `/` separator), and `<!-- … -->` / `<!…>` / `<?…?>` pass with 0 errors.
   **Fix:** Allow `[\s/]` and quoted `<`/`>` (`(?:[\s/](?:[^<>"']|"[^"]*"|'[^']*')*)?`), plus `<!--.*?-->`, `<!\[CDATA\[.*?\]\]>`, `<![A-Za-z][^>]*>`, and `<\?.*?\?>`, keeping `:`/`@` autolinks excluded.

3. **`tools/lint_wiki.py` (`unsafe_links`, `LINK_TARGETS`) — Four unsafe-scheme bypasses.**
   (a) `[x](javascript\:alert(1))` isn't backslash-unescaped; (b) multiline `[r]:\n  javascript:alert(1)` misses `[ \t]*`; (c) literal C0 controls (`[x](\x01javascript:alert(1))`) survive `\s`; (d) indented ` [^1]: javascript:alert(1)` dodges column-0 `FOOTNOTE_DEF` and `(?!\^)` when `[^1]` exists.
   **Fix:** Unescape `\`-punctuation, strip `[\x00-\x20]`, allow `(?:\n[ \t]*)?` after `[ref]:`, and drop `(?!\^)` (`FOOTNOTE_DEF.sub` already removes column-0 footnotes).

4. **`tools/lint_wiki.py` (`TITLE`, `page_title`) — Titles ending in `#` truncate.**
   `^# +(.+?)[ \t]*#*[ \t]*$` turns `# C#` into `"C"` in `graph.json`.
   **Fix:** Require space/tab before closing `#`s: `^# +(.+?)(?:[ \t]+#+)?[ \t]*$`.

5. **`tools/build_graph.py` (`clusters_of`) — Unnecessary float arithmetic and `1e-12` epsilon.**
   Modularity gain ($\Delta Q = w/m - K_a K_b/(2m^2)$), determinism, and termination are sound, but `float` + `1e-12` risks non-transitive ties and drops gains when $2m^2 \ge 10^{12}$.
   **Fix:** Use `defaultdict(int)` and exact integer `2 * total * w - cdeg[ca] * cdeg[cb]` with `> best[0]` and `<= 0`.

6. **Missing tests & minor hook notes (`test_lint_wiki.py`, `test_hook.py`, `pre-commit`).**
   Add tests for 1–5, `guide.md`, and `git rm vault/graph/graph.json` (`pre-commit` catches it via `git ls-files`; line 32 has stray `]    ||` and lines 60/64 run `lint()` twice).

## Not done
None.

## Could not verify
- `tools/tests/test_hook.py` (`sh.exe` cannot start in sandbox; checked `pre-commit` by reading).

## Files changed
- `handoffs/2026-12-12-phase-4-code-review/RESULT.md`
