---
status: complete
---
# Phase 6 plan review

## Done

1. **Tool schema & path containment (`Voice-note contract`, `Wisp side`).** "For example `lantern_note(text)`" permits extra model-chosen args (filename, subfolder) that steer writes. Checking `wiki/` and `graph/graph.json` won't stop symlinks/junctions at `raw/` or `raw/notes/` escaping `<vault>`. Suffix placement is ambiguous (`-2` before `-voice` inverts `lint_wiki.py`'s `oldest_first`). **Change:** Lock the tool to `lantern_note(text: str)`; re-validate `<vault>` on write, resolve (`is_relative_to`), refuse symlinks/reparse points, share one `datetime.now()` for name and heading, and mandate `YYYY-MM-DD-HHMMSS-voice-2.md` with bounded retries.

2. **Confirmation integrity & output hygiene (`Voice-note contract`, `Wisp side`).** Provenance breaks if Wisp's `Risk.CONFIRM` card truncates long args or allows blind voice approval (open question: does the card display untruncated text?). Also, `newline="\n"` keeps embedded `\r\n`/`\r`, and unspecified return values risk leaking absolute paths to Gemini. **Change:** Require full display (or cap length to card capacity), normalize `\r\n`/`\r` to `\n`, trim and reject empty/NUL input *before* confirmation, and return only `raw/notes/<name>`.

3. **Async mismatch, flicker & determinism (`"Today" card`).** `todayPicks` is typed synchronously (`GraphNode[]`) yet uses async `crypto.subtle.digest`, causing `Dashboard.tsx` effect races, an initial "Nothing to resurface yet." flash, and jsdom caveats. Copying `stats()`'s `localeCompare` is locale-dependent; missing `updated` (hostile vault) throws; `toISOString()` breaks local dates. **Change:** Use a small sync pure-TS hash; compare `updated`, `node.id`, and hashes with ASCII `<`/`>`; guard missing `updated`; build local `YYYY-MM-DD` from `getFullYear/Month/Date`.

4. **Equal-date starvation & small vaults (`"Today" card`).** Tied `updated` dates (e.g., after bulk ingest) break ties alphabetically, permanently excluding the back half of slugs. With 4–6 pages, `max(3, ceil(n/2))` is always 3, repeating the same 3 pages daily. **Change:** Break `updated` ties by daily hash instead of slug; consider `max(4, ...)` if small-vault rotation matters.

5. **E2E check swallows lint errors (`Tests`).** `lint_wiki.py --uningested` discards `findings` and always exits `0`, hiding lint errors. Hostile text (`---`, `[[link]]`, HTML, CRLF) and app reading go untested. **Change:** Run both `lint_wiki.py --vault <tmp>` (exit `0`) and `--uningested`, plus hostile/collision cases.

6. **Two-repo split (`Wisp side`, `Done means`).** Hardcoding Lantern's path in Wisp pytest breaks standalone CI; `README.md` edits aren't scoped; an unmerged Wisp branch leaves delivery unclear (open question: merge before closing Phase 6?). **Change:** Keep cross-repo lint as a manual/env-gated step, scope `README.md`, and make Lantern's plan the contract owner.

## Not done
None.

## Could not verify
Wisp repo code (outside snapshot; relied on brief facts).

## Files changed
- `handoffs/2026-12-19-phase-6-plan-review/RESULT.md`
