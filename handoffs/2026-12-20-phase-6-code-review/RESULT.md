---
status: complete
---
# Phase 6 code review

## Done

1. **Hash reuse biases `todayPicks` toward newer pages (`app/src/wiki.ts`, `todayPicks`).** Reusing ``day(n) = fnv1a(`${date}\n${n.id}`)`` for both the `updated` tie-break and the final pool sort gives boundary-tied recent pages artificially low hashes, so they beat strictly older pages. In `logic.test.tsx`'s 4-old / 8-recent fixture (67% old pool), recent pages average 1.55 picks/day vs 1.45 for old pages. **Change:** Domain-separate the tie-break hash (e.g. ``fnv1a(`pool\n${date}\n${n.id}`)``) from the pool-order hash, and reuse one `TextEncoder` with precomputed hashes.

2. **Control-character gaps in `write_note` (`tools/tests/test_voice_note.py`, `write_note`).** `ord(c) < 32 and c not in "\n\t"` misses DEL (`\x7f`) and C1 controls (`\x80`–`\x9f`), and calling `.strip()` first silently removes leading/trailing `\x0b`, `\x0c`, `\x1c`–`\x1f`, and `\x85` instead of refusing them. If Wisp mirrors this check, control characters bypass the contract. **Change:** Normalize `\r\n`/`\r` to `\n`, refuse any `unicodedata.category(c) == "Cc"` except `\n`/`\t`, then `.strip()`.

3. **Missing `updated` crashes `Dashboard` and leaves a stray separator (`app/src/Dashboard.tsx`, `Dashboard`; `app/src/wiki.ts`, `stats`, `todayPicks`).** `todayPicks` guards missing `updated`, but `Dashboard` calls `stats(vault)` first, where `b.updated.localeCompare(a.updated)` throws on `undefined`. `Dashboard` also renders `{node.type} · {node.updated}` with a dangling `" · "` when `updated` is blank, and `todayPicks` accepts impossible dates like `"2026-99-99"` (sorting newest). **Change:** Guard `updated` in `stats` without `localeCompare`, omit `" · "` when blank, and guard non-string `id`.

4. **Error-card focus loss and `role="alert"` (`app/src/App.tsx`, `App`; `app/src/styles.css`).** Buttons sit inside `role="alert"`, and retrying `Reload` or `Choose vault` transitions through `status === "loading"`, unmounting the card and dropping keyboard focus to `<body>` on repeat failure. `Choose vault` also omits the plan's explicit `aria-label="Choose vault"` attribute, and `.state-actions`'s `justify-content: center` is a no-op under `align-items: flex-start`. **Change:** Put `role="alert"` only on the error text, focus the heading (`tabIndex={-1}`) on error, and add `aria-label="Choose vault"`.

5. **Missing tests (`app/src/logic.test.tsx`, `app/src/views.test.tsx`, `tools/tests/test_voice_note.py`).** `logic.test.tsx` checks `todayPicks` only against itself instead of pinning 3 fixed slugs for `"2026-12-20"`, and never verifies missing `updated` ranks oldest. `views.test.tsx` never tests `"Nothing to resurface yet."`, midnight refresh on Reload/focus, or error-card cancel/failure. `test_voice_note.py` ignores `--uningested` exit code/order and skips `-voice-99.md` exhaustion, `\t` acceptance, and `\x7f`/C1 refusals.

## Not done
None.

## Could not verify
Wisp repo code (outside snapshot).

## Files changed
- `handoffs/2026-12-20-phase-6-code-review/RESULT.md`
