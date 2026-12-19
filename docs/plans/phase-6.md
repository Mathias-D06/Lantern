---
status: planned
---
# Phase 6 — Extras

Two extras on top of the finished app: a **daily resurface** card on the dashboard, and a **Wisp voice hook** that saves spoken notes into the vault. Plus one small app fix the first real launch showed. Grill decisions are numbered W1–W6 and logged in `docs/decisions.md`.

## Scope

- Lantern: the "Today" card (W2, W6), the Choose vault button on the app's error card (W5), the voice-note rule in `vault/GUIDE.md`, and the voice-note contract below.
- Wisp (`C:\Users\mathi\Documents\Wisp`, its own repo): a capture-only Lantern tool that writes a confirmed voice note into the vault (W1, W3), built in its own session (W4).
- Out of scope: Wisp asking the wiki questions (it would send wiki text to Gemini, W1), notifications, any saved state in the app, any real material.

## Voice-note contract (W1, W3, W4)

This is what both sides build to, and the end-to-end check tests.

- **Where:** `<vault>/raw/notes/`, created if missing. `<vault>` is a folder that holds `wiki/` and `graph/graph.json`, the same check the app makes; Wisp refuses any other folder.
- **Name:** `YYYY-MM-DD-HHMMSS-voice.md`, local time when the note is saved. The file is created new (`open(..., "x")`) and never overwritten; if the name is taken, `-2`, `-3`… is added.
- **Content:** UTF-8, LF line endings:

  ```markdown
  # Voice note, 2026-12-19 21:04

  <the note's text, exactly as shown on the confirmation card>
  ```

  No frontmatter, so it's an ordinary raw note to lint and ingest. Text is kept as confirmed, apart from trimming leading and trailing whitespace; an empty note is refused.
- **Confirmation:** nothing is written until the user approves the exact text on Wisp's confirmation card (Wisp's `Risk.CONFIRM`, whose spoken "yes" comes from the user's own transcribed words, never the model's). Cancel writes nothing.
- **Never:** read anything from the vault besides the two existence checks, send any vault content to Gemini, change or delete an existing file, or run git.

## Lantern side

### `vault/GUIDE.md`

The Vault section gains one line: "A voice note Wisp saves to `vault/raw/notes/` after you confirm its exact text on Wisp's confirmation card is your own raw material, like a note you typed (`docs/plans/phase-6.md`, voice-note contract)." Ingest needs no change: a voice note is a text file in `raw/` like any other.

### "Today" card (W2, W6)

- `app/src/wiki.ts` gains `todayPicks(graph, date: string): GraphNode[]`, where `date` is `YYYY-MM-DD` (local). Rule:
  1. take the content pages (every node whose type isn't `source-summary`);
  2. sort them by `updated`, oldest first, ties by slug;
  3. keep the oldest half, rounded up, and at least 3 (or all, if there are fewer);
  4. order that half by the hex of `SHA-256(date + "\n" + slug)`, then show the first three.
- The hash comes from the Web Crypto API (`crypto.subtle.digest`), which is async, so the card renders after it resolves; no new package.
- `Dashboard.tsx` shows a "Today" card first: up to three page buttons (title, type, `updated`), each opening its page. With no content pages it says "Nothing to resurface yet."
- The date is the local date when the dashboard renders; it changes after midnight on the next re-read (focus or Reload).

### Error-card fix (W5)

The "Couldn't read the vault" card gets a **Choose vault** button beside Reload, calling `chooseVault()` as the top bar's Change vault does. The error text stays.

## Wisp side (W4)

Built in a separate session in the Wisp repo, on a local branch, never pushed, following Wisp's own rules (`DECISIONS.md`, tests, Ruff, its CI conventions), with a decision entry there. What it must do:

- A tool, for example `lantern_note(text)`, in a new skill group `lantern`, off by default in the loadout, with `Risk.CONFIRM` so the card shows the exact text first.
- A Settings field "Lantern vault folder" with a folder picker and the vault check from the contract; the tool refuses when it's unset or invalid.
- The file written exactly as the contract says.
- Tests in Wisp's suite: the file name, content and no-overwrite rule; refusal without a valid vault; nothing written on Cancel; nothing read from the vault beyond the existence checks.

## Tests

- **Vitest:** `todayPicks` on a fixed date gives three fixed slugs from the fake vault, and the same slugs on a second call; a different date gives a different order; summaries are never picked; with fewer than 3 content pages it shows them all; with none, the empty message. The dashboard renders the card first. The error card's Choose vault button calls `chooseVault`.
- **End to end (contract):** `tools/tests/test_voice_note.py` writes a note in the contract's format into a temporary copy of `app/fixtures/vault/` (by the contract, not by Wisp's code) and checks that lint passes and reports it as un-ingested. The Wisp session runs its own tool against a temporary fake vault and then Lantern's `lint_wiki.py --uningested`, which must list the new note.
- All existing suites pass, with nothing skipped: Vitest, `cargo test`, Python.

## UI testing (Cua Driver)

1. **Test layers.** Vitest covers the pick rule and the error card. The click-throughs check the running app.
2. **Scenarios**, added to `app/tests/ui-scenarios.md`:
   9. **Today:** start on the fake vault; the dashboard's first card is "Today" with three page buttons; pressing one opens that page.
   10. **Error card:** start on a temporary folder without `wiki/`; the error card shows Reload and Choose vault (Choose vault isn't pressed: in test mode it only logs, and the folder picker is foreground-only).
3. **Never press:** as before ("Open original", external links, Change vault), plus Choose vault.
4. **Foreground-only:** the folder picker.
5. **Test hooks:** `aria-label`s `Today` (the card) and `Choose vault`.
6. **Wisp:** its UI test is the Wisp session's to plan, under Wisp's own rules; Lantern's run doesn't drive Wisp.

## Neon (W5)

Neon builds nothing. It reviews this plan (step 4) and the Lantern diff (step 8) as isolated hand-offs. The Wisp diff is reviewed in its own session.

## Done means

- The Today card and the error-card button are built and tested; every suite passes with nothing skipped.
- Scenarios 9 and 10 pass in a Cua Driver run, or are reported as not runnable.
- The Wisp side is committed on a local branch in the Wisp repo with its tests passing, and its end-to-end check lists the new note as un-ingested.
- Both Neon reviews are resolved and logged; `vault/GUIDE.md` and `README.md` are updated; this record is `status: done`.
- No real material was written to `vault/raw/`.

## Roadmap entry

- [ ] **Phase 6 — Extras** · `todo`
  Daily resurface, Wisp voice hook. Scoped with you when we get there. (The Notion and Gemini importers moved to Phase 3b.)
