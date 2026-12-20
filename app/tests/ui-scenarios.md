# Lantern app: UI scenarios (Cua Driver)

The fixed list every click-through run uses (docs/plans/phase-5.md, "UI testing (Cua Driver)"). Run the automated tests first.

## Setup

1. `npm run tauri build -- --no-bundle` in `app/` gives `app/src-tauri/target/release/lantern.exe`.
2. Copy `app/fixtures/vault/` to a new temporary folder (and `app/fixtures/hostile-vault/` for scenario 8). Never point the app at `vault/`.
3. Start `lantern.exe --test-mode --vault <copy>`. Act only inside the window titled "Lantern".
4. After each run, read `lantern.log` in `%APPDATA%\local.lantern.viewer\logs\` (or the app's log folder) and attach the lines it wrote.

## Never press

"Open original", any external link, "Change vault", "Choose vault", and anything outside the Lantern window. In test mode they only log, but they're still not pressed.

## Foreground-only

None expected. If a native folder picker or any other window appears, stop and ask the user.

## Scenarios

| # | Name | Steps | Expected on screen |
|---|---|---|---|
| 1 | Opens on the vault | Start the app. | Window "Lantern" shows the Dashboard: project 2, topic 6, decision 1, person 1, source-summary 4; 3 raw files, 0 without a summary. |
| 2 | Graph | Press `Graph`. Press `Show summaries`. Press `Colour by group`. | Two clusters in two colours; the Pages list has 10 entries, then 14 with summaries; colours change with the group toggle. |
| 3 | Node to page | In `Pages`, press "Wicks". | The page panel shows "Wicks" and its body. |
| 4 | Wikilink | In the panel, press the "brass-lantern" link. | The panel shows "Brass lantern restoration". |
| 5 | Footnote to source | Press footnote 1 (workshop note), then on "Chimney glass" its footnote (PDF), then on "Pumpkins" its footnote (memo). | The note's text; the PDF's extracted text with page 2 marked; the memo's transcript with the 00:00:10 line marked and "Open original" shown unavailable. |
| 6 | Search | Type "pumpkins" in `Search`. Press the first result. | "Pumpkins" is first; the panel shows it. |
| 7 | Reload | With the app open, add one synthetic page to the temporary copy and rebuild its graph (`python tools/build_graph.py --vault <copy>`). Press `Reload`. | Dashboard topic count 7; the new page is in `Pages`. |
| 8 | Hostile vault | Start with the hostile copy. Open "Plain page", then its link to the hostile page. Hover its node in the graph. | The title `<script>alert(1)</script> & <img …>` shows as literal text in the panel and the tooltip; raw HTML and the image show as text; "click me" and "data link" aren't links. `lantern.log` shows no file opened. |
| 9 | Today (Phase 6) | Start the app on the fake vault. Press the first button in the `Today` card. | The dashboard's first card is "Today" with three page buttons; the panel opens on the pressed page. |
| 10 | Error card (Phase 6) | Start with `--vault <a temporary copy of the fake vault whose graph/graph.json is replaced by the text not json>` (an empty folder fails the vault check at start and shows "No vault chosen" instead). | "Couldn't read the vault" shows the error text with `Reload` and `Choose vault` (not pressed: in test mode it only logs; the picker is foreground-only). |

## Notes for running them with cua-driver

- Start the daemon with `cua-driver serve`, and pass the same `"session"` label to every call: element tokens belong to the session that read them.
- WebView2 is Chromium: background typing is refused (`background_unavailable`). Set the search text with `set_value` on the `Search` edit instead, which React receives.
- There is no background hover for a desktop WebView, so scenario 8's tooltip can't be checked without the foreground; `app/src/views.test.tsx` checks that `nodeLabel` returns escaped text.

## Runs

| Date | Result | Notes |
|---|---|---|
| 2026-12-19 | 8 of 8 pass (8: tooltip by unit test only) | First launch showed a blank page: `freezePrototype` in `tauri.conf.json` broke a bundled library (found through WebView2's debug port); removed. The source view showed the extracted file's header; hidden now, with a test. |
| 2026-12-20 | 9 and 10 pass (Phase 6) | Today card first with three picks, the first opened its page; the error card on a vault with an unreadable graph.json showed Reload and Choose vault. |
