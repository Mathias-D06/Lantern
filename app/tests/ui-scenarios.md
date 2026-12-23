# Lantern app: UI scenarios (Cua Driver)

The fixed list every click-through run uses (docs/plans/phase-5.md, "UI testing (Cua Driver)"). Run the automated tests first.

## Setup

1. `npm run tauri build -- --no-bundle` in `app/` gives `app/src-tauri/target/release/lantern.exe`.
2. Copy `app/fixtures/vault/` to a new temporary folder (and `app/fixtures/hostile-vault/` for scenario 8). Never point the app at `vault/`.
3. Start `lantern.exe --test-mode --vault <copy>`. Act only inside the window titled "Lantern".
4. After each run, read `lantern.log` in `%LOCALAPPDATA%\local.lantern.viewer\logs\` and attach the lines it wrote.

## Never press

"Open original", any external link, "Change vault", "Choose vault", and anything outside the Lantern window. In test mode they only log, but they're still not pressed.

## Foreground-only

How smooth the graph feels, and its frame rate on the desktop computer. A black screenshot of the map means "needs a foreground check", not a failure. If a native folder picker or any other window appears, stop and ask the user.

## Scenarios

| # | Name | Steps | Expected on screen |
|---|---|---|---|
| 1 | Opens on the vault | Start the app. | Window "Lantern" shows the Dashboard: project 2, topic 6, decision 1, person 1, source-summary 4; 3 raw files, 0 without a summary. |
| 2 | Graph | Press `Graph`. Press `Show summaries`. Press `Colour by group`. | Two clusters in two colours; the Pages list has 11 entries, then 15 with summaries; colours change with the group toggle. |
| 3 | Node to page | In `Pages`, press "Wicks". | The page panel shows "Wicks" and its body. |
| 4 | Wikilink | In the panel, press the "brass-lantern" link. | The panel shows "Brass lantern restoration". |
| 5 | Footnote to source | Press footnote 1 (workshop note), then on "Chimney glass" its footnote (PDF), then on "Pumpkins" its footnote (memo). | The note's text; the PDF's extracted text with page 2 marked; the memo's transcript with the 00:00:10 line marked and "Open original" shown unavailable. |
| 6 | Search | Type "pumpkins" in `Search`. Press the first result. | "Pumpkins" is first; the panel shows it. |
| 7 | Reload | With the app open, add one synthetic page to the temporary copy and rebuild its graph (`python tools/build_graph.py --vault <copy>`). Press `Reload`. | Dashboard topic count 7; the new page is in `Pages`. |
| 8 | Hostile vault | Start with the hostile copy. Open "Plain page", then its link to the hostile page. Hover its node in the graph. | The title `<script>alert(1)</script> & <img …>` shows as literal text in the panel and the tooltip; raw HTML and the image show as text; "click me" and "data link" aren't links. `lantern.log` shows no file opened. |
| 9 | Today (Phase 6) | Start the app on the fake vault. Press the first button in the `Today` card. | The dashboard's first card is "Today" with three page buttons; the panel opens on the pressed page. |
| 10 | Error card (Phase 6) | Start with `--vault <a temporary copy of the fake vault whose graph/graph.json is replaced by the text not json>` (an empty folder fails the vault check at start and shows "No vault chosen" instead). | "Couldn't read the vault" shows the error text with `Reload` and `Choose vault` (not pressed: in test mode it only logs; the picker is foreground-only). |
| 11 | Classic baseline (Phase 7) | Launch in `--test-mode`, screenshot each main screen in Classic (dark and light). | All tokens load; dashboard, page + source, search and graph render cleanly with no unstyled widgets. |
| 12 | Live theme switch (Phase 7) | Open Appearance, switch through Classic, Glassmorphism, Neumorphism, Bauhaus, Material 3 Expressive and Aurora (each supported mode), screenshot each main screen. | Whole UI updates live (`data-theme` / `data-mode`); no element keeps Classic colours after switching; Aurora stays dark with its dark-only note when Light is picked. |
| 13 | Comfort toggles (Phase 7) | Toggle Reduce transparency and Reduce motion in Appearance. | Glass blur swaps to solid (`backdrop-filter: none`); Aurora drift animation stops (`animation-name: none`, idle CPU drops to 0.00 %). |
| 14 | Focus and press states (Phase 7) | Tab through top-bar controls and press buttons/radios. | Visible focus ring and pressed feedback across every theme. |
| 15 | Minimum and large resize (Phase 7) | Resize viewport to `900×600` and `1400×900`. | No horizontal overflow, clipped text, or overlapping panels. |
| 16 | Long page, search, graph + Linked from (Phase 7) | Open `Restoration log`, click a footnote to open the source panel, search `"pumpkins"` / `"lantern"`, open Graph and select `"Wicks"`. | Long prose (headings, table, quote, code, footnotes) is comfortable; top bar stays pinned on citation scroll; search shows type + snippet; graph shows cluster legend + Open page highlight + Linked from. |
| 17 | Restart persistence and flags (Phase 7) | Save a theme (`bauhaus` light), restart without flags, then launch with `--theme aurora --mode dark`, then restart without flags again. | Last saved theme is restored on restart; `--theme`/`--mode` applies for that run only and does not overwrite the saved preference. |
| 18 | Every graph style (Phase 9) | Open `Graph`, then `Graph style`. Choose each style in turn. | Each draws the same 11 pages; one canvas; nothing of the last style stays; the button shows the style's name. |
| 19 | Page on the map (Phase 9) | Click a page on the map (cua-driver: choose it in `Pages`). | The camera flies to it, its neighbours stay lit and the rest dim, and the page opens beside the map. |
| 20 | Search on the map (Phase 9) | With the map open, search "wicks" and press the first result. | The camera flies to Wicks and its page opens. |
| 21 | Quality (Phase 9, 10) | In `Graph style`, choose Low, Medium, High, Ultra, Extreme, Auto. | The map redraws at once; Auto says which level it's using. |
| 22 | Reduce motion (Phase 9) | In `Graph style`, tick `Reduce motion`. Choose another page. | Nothing drifts or pulses; the camera jumps instead of flying. |
| 23 | Flat map and list (Phase 9) | Choose `Flat map`. Press `List`, sort by `Created`, press a title. Press `Map`. | Dots and lines without 3D; the table has the same 11 pages, newest first; the page opens; the map comes back. |
| 24 | Timeline (Phase 9) | Press `Timeline`, `Previous day` a few times, then `Play`. | Pages appear in date order from the first to all 11; the counter follows; it stops at the end. |
| 25 | Focus mode (Phase 9) | Press `Focus mode`, then `Leave focus mode`. | Only the map is left, then everything is back. |
| 26 | Restart (Phase 9) | Choose a style and a quality, close the app, start it again. | The same style and quality. |
| 27 | Graph flags (Phase 9) | Start with `--graph-style topographic --quality low`, then again without flags. | Topographic at Low for that run only; then the saved style and quality. |
| 28 | Extreme in every style (Phase 10) | In `Graph style`, choose Extreme, then each style in turn. | Each loads and draws all 11 pages, and nothing of the last style stays. |
| 29 | A page at Extreme (Phase 10) | At Extreme, choose a page in `Pages`. | The camera arrives, the page is sharp, its label is readable and its links react. |
| 30 | Reduce motion at Extreme (Phase 10) | At Extreme, tick `Reduce motion`. Take two pictures a second apart. | The scene stands still and keeps its full detail. |
| 31 | Timeline at Extreme (Phase 10) | At Extreme, press `Timeline`, go back to the first day, then `Play`. | Pages arrive one by one to all 11. |
| 32 | Film camera (Phase 10) | At Extreme, press `Focus`, wait, then press an arrow key, then leave focus mode. | The camera moves by itself, stops on input, and everything is back afterwards. |
| 33 | Extreme is kept (Phase 10) | With Extreme saved, restart; start once with `--quality low`; start again. | Extreme, then Low for that run only, then Extreme. |
| 34 | A brain (Phase 11) | Start with `--demo 1500 --graph-style neural`. Open `Graph`. | Clearly a brain; each region has its colour from the legend. |
| 35 | A page in the brain (Phase 11) | In `Pages`, press a page. Close it and press `Reset`. | The camera reaches the page and its links show; then the whole brain is back. |
| 36 | Few pages stay cells (Phase 11) | Start with `--demo 150 --graph-style neural`. Open `Graph`. | Loose cells, as in Phase 10; no brain. |
| 37 | Real constellations (Phase 11) | Start with `--demo 1500,19 --graph-style constellation`, once with `--mode dark` and once with `--mode light`. Open `Graph`. | Orion and others are recognisable; the legend says "Orion · linen-pumpkin-0" and so on. |
| 38 | A page in the sky (Phase 11) | In the same demo, press a page in `Pages`. | Its real links show as bright arcs, unlike the figure's thin straight lines. |
| 39 | 120 clusters (Phase 11) | Start with `--demo 1500,120 --graph-style constellation`, then with `--demo 3600,400`. Open `Graph`. | Every cluster has a figure of its own. Invented ones say "invented" in the legend; at 120 the Chinese figures still suffice, so there are none. |
| 40 | Summaries (Phase 11) | In the demos of 34 and 37, press `Show summaries` twice. | More pages, then fewer. The brain stays a brain, and every cluster keeps its constellation. |
| 41 | Timeline (Phase 11) | In the demos of 34 and 37, press `Timeline`, go back some days, then `Play`. | The brain fills in; the figures appear star by star. |

## Notes for running them with cua-driver

- Start the daemon with `cua-driver serve`, and pass the same `"session"` label to every call: element tokens belong to the session that read them.
- WebView2 is Chromium: background typing is refused (`background_unavailable`). Set the search text with `set_value` on the `Search` edit instead, which React receives.
- There is no background hover for a desktop WebView, so scenario 8's tooltip can't be checked without the foreground; `app/src/views.test.tsx` checks that names on the map are plain text.

## Runs

| Date | Result | Notes |
|---|---|---|
| 2026-12-19 | 8 of 8 pass (8: tooltip by unit test only) | First launch showed a blank page: `freezePrototype` in `tauri.conf.json` broke a bundled library (found through WebView2's debug port); removed. The source view showed the extracted file's header; hidden now, with a test. |
| 2026-12-20 | 9 and 10 pass (Phase 6) | Today card first with three picks, the first opened its page; the error card on a vault with an unreadable graph.json showed Reload and Choose vault. |
| 2026-12-20 | 11–17 pass (Phase 7, automated Playwright CDP `tests/themes-cdp.mjs` + 45 gallery screenshots in `docs/ui-redesign/`) | All 6 themes × modes verified live (18/18 CDP checks). Visual inspection and CPU measurements caught two bugs, both fixed and re-verified: (1) `overflow: clip` added to `html, body, #root` and `.app-shell` so footnote `scrollIntoView` no longer scrolls the top bar off-screen; (2) Aurora `backdrop-filter` removed, blobs merged onto one `translate3d` layer at `steps(24, end)` and `--graph-bg` set opaque, cutting Aurora idle CPU from 40.86 % to 4.06 % (0.00 % with Reduce motion). |
| 2026-12-22 | 18-27 pass (Phase 9; 18-25 by Cua Driver in the background, 26 and 27 by `tests/graph-cdp.mjs`) | The first run found the style panel covering the style being chosen; the panel now stands beside the map. The second found Galaxy and Black hole pushing pages off the map beside it; every style is now framed to the window, with a test. The third, on the final build, passed. Smoothness is left to the user. |
| 2026-12-22 | 21 and 28-33 pass (Phase 10; Cua Driver in the background on the packaged app; 32's key press by `tests/graph-cdp.mjs`, because WebView2 refuses background typing) | Pictures of the canvas came through, none black. With `Reduce motion` two pictures a second apart were identical. Smoothness, and how grabbing and throwing feel, are left to the user. |
| 2026-12-23 | 21 and 28-33 pass again (Phase 10, on the build after the code review; Cua Driver in the background) | Same results; every picture looked at, none black. |
| 2026-12-23 | 34-41 pass (Phase 11; Cua Driver in the background on the packaged app) | Every picture looked at, none black. The background can't scroll the legend, so its "invented" rows, far down, are checked by `tests/graph-styles.mjs --only shapes`. How recognisable it is at a glance, the forming shot, and grabbing and throwing are left to the user. |
