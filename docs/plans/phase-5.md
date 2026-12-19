---
status: reviewing
---
# Phase 5 — Lantern app

A read-only desktop viewer for the vault, in `app/`: a 3D graph of the wiki, a page panel that shows every claim's source, a dashboard and search. Tauri v2 + React + TypeScript + 3d-force-graph, built and tested on a fake vault only. Grill decisions are numbered V1–V12 and logged in `docs/decisions.md`; the audit's requirements (S05) are in `docs/audits/2026-12-pre-phase-4.md`.

## Scope

- A Tauri v2 window that reads one vault folder and writes nothing in it (V1, V2, V3).
- Views: graph (V6), page panel with footnote sources (V4, V5), dashboard (V7), search (V8).
- Security: no raw HTML, escaped labels and tooltips, a strict CSP, no network permission, every path checked to lie inside the vault (audit S05).
- Tests: Vitest and `cargo test` for the logic, and Cua Driver click-throughs on a fake vault (V10).
- Out of scope: editing anything, a quick-note box (Phase 6), an in-app media player, an installer, auto-update, code signing, and any real material.

## Machine and tools (V1)

Node 26.13 and npm 11.20 are installed, and so is WebView2. Installed during the build, each after the user approves it with its size:

| Tool | Source | Size, roughly |
|---|---|---|
| Rust stable, MSVC target | `rustup-init.exe` from rustup.rs | 1 GB |
| Visual Studio 2022 Build Tools, C++ workload | winget `Microsoft.VisualStudio.2022.BuildTools` | 6–7 GB |
| npm packages (below) | npm registry, into `app/node_modules/` (git-ignored) | 300 MB |

npm packages: `@tauri-apps/cli`, `@tauri-apps/api`, `react`, `react-dom`, `react-markdown`, `remark-gfm`, `3d-force-graph`, and for development `vite`, `@vitejs/plugin-react`, `typescript`, `vitest`, `jsdom`, `@testing-library/react`. The dialog plugin is used from Rust only, so it has no npm package. Rust crates: `tauri`, `tauri-plugin-dialog`, `tauri-plugin-opener`, `serde`, `serde_json`. Versions are pinned by `package-lock.json` and `Cargo.lock`, both committed. Installs follow the global rule: through PowerShell or winget, checked from a separate process.

## Shape of the app

```text
app/
├── package.json, package-lock.json, vite.config.ts, tsconfig.json, index.html
├── src/                      # React + TypeScript (the views: Neon)
│   ├── vault.ts              # typed calls to the Rust commands (Claude)
│   ├── markdown.tsx          # react-markdown + remark-gfm, wikilinks, link filter, footnotes (Claude)
│   ├── search.ts             # the scorer (Claude)
│   ├── escape.ts             # escaping for graph labels and tooltips (Claude)
│   ├── App.tsx, GraphView.tsx, PagePanel.tsx, Dashboard.tsx, SearchBox.tsx   (Neon)
│   └── *.test.ts(x)          # Vitest
├── src-tauri/                # Rust (Claude)
│   ├── Cargo.toml, Cargo.lock, tauri.conf.json, build.rs
│   ├── capabilities/default.json
│   └── src/main.rs, src/lib.rs
├── fixtures/vault/           # the fake vault for tests and click-throughs (generated, lint-clean)
├── fixtures/hostile-vault/   # pages lint forbids, to test the app's own defences (generated)
└── tests/ui-scenarios.md     # the Cua Driver scenarios
```

## Reading the vault (V2, V3, V12)

The frontend never touches the file system. Six Rust commands do. `build.rs` declares them in Tauri's app manifest, so each one is gated by a permission, and `capabilities/default.json` grants exactly these six plus Tauri's core defaults. No plugin's JS commands are exposed: no `dialog:*`, `opener:*` or `fs:*` permission.

- `vault_path()`: the vault in use, or none yet.
- `choose_vault()`: opens the native folder picker from Rust (V3), so the frontend can trigger the picker but never set a path itself. The folder must hold `wiki/` and `graph/graph.json`. The path is remembered in `settings.json` in the app's own config folder, the only file the app ever writes. In development (`npm run tauri dev`) the default is `app/fixtures/vault/`, never the real vault; the real vault is only ever opened through the picker.
- `read_vault()`: one call returning `graph.json`, the text of every `wiki/*.md` page (special pages included), and every file under `raw/`, recursively, dotfiles and dot-folders skipped, as vault-relative POSIX paths (`raw/notes/a.md`) like `graph.json`'s `sources`.
- `read_source(path)`: for `raw/x.md`, `.txt` or `.csv`, the file's text; for a PDF, image, audio or video file `raw/x`, the text of `extracted/x.md` (the `raw/` prefix replaced, as `lint_wiki.py` does). Returns `{kind: "text" | "extracted" | "none", text, has_original}`. `has_original` is false when the raw file is missing, as git-ignored audio and video are in another clone; the extracted text is still shown.
- `open_original(path)`: opens a raw file in its default app, through `tauri-plugin-opener`'s Rust API, only for the types the vault holds (`md txt csv pdf png jpg jpeg webp tif tiff bmp mp3 m4a wav ogg opus flac mp4 mov mkv webm`). An `.exe`, `.bat`, `.ps1`, `.lnk`, `.html` or any other file is refused, so a raw file can never be run.
- `open_url(url)`: opens an `http`, `https` or `mailto` link in the browser; anything else is refused.

Every path a command receives is relative to the vault. It is refused if it holds `:` (drive letters and NTFS streams) or starts with `/` or `\`. It is joined to the vault, canonicalised, and refused unless the result still lies under the canonicalised vault's `raw/` (or `extracted/`, `wiki/`, `graph/` for reads), compared case-insensitively, so `..`, absolute and UNC paths, and junctions or links pointing out are all refused. The `\\?\` prefix Windows adds when canonicalising is stripped before a path is handed to the opener (`\\?\UNC\` paths are refused). `cargo test` covers each case.

Footnote targets are decoded the way lint does: `../raw/a%20b.pdf#page=4` becomes `raw/a b.pdf` and page 4; `#t=83` becomes 83 seconds. The source view marks the `## Page 4` section, or the transcript line `[HH:MM:SS]` at or just before 83 seconds.

The app re-reads the vault when its window regains focus (the DOM `focus` event) and on a Reload button (V12). It has no file watcher, no network permission, and no command that writes, renames or deletes inside the vault.

## Security (audit S05)

- **No raw HTML:** pages render with `react-markdown` and `remark-gfm` only, without `rehype-raw`. HTML in a page appears as text, and React escapes every string. Nothing uses `dangerouslySetInnerHTML` (a test greps `src/` for it).
- **Links:** `[[wikilinks]]` become in-app links, resolved like lint does (exact slug, then slug form; `docs/decisions.md` K7). Markdown links render as links only for `http`, `https` and `mailto`, which `open_url` opens in the browser; any other target renders as plain text. Footnote links into `raw/` open the source view (V5).
- **Images:** markdown images (`![alt](url)`) render as their alt text, never as `<img>`; the wiki rules don't use images.
- **Graph labels:** 3d-force-graph sets tooltips as HTML, so every label goes through `escape.ts` (`& < > " '`), with a test.
- **CSP** in `tauri.conf.json`: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; connect-src ipc: http://ipc.localhost; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'`. `data:` and `blob:` are added to `img-src` (or `worker-src`) only if the build shows 3d-force-graph needs them, and that is logged. `'unsafe-inline'` for styles is needed by 3d-force-graph's own elements; scripts stay `'self'` only. If the build shows another source is needed, it's logged as a decision rather than widened silently.
- **No remote content:** nothing is fetched from the internet; fonts and assets are bundled.

## Views

- **Graph (V6):** 3d-force-graph over a copy of `graph.json` (the library mutates the objects it's given). Nodes are coloured by cluster (a toggle switches to group) and sized by `links_in`. Source-summaries are hidden by default, with a toggle; hiding them drops their links too. Hovering shows the escaped title; clicking opens the page panel. Beside the graph, a "Pages" list names every visible node in title order, so the graph can be used from the keyboard and by screen readers, and so click-throughs can select a node without aiming at a moving point.
- **Special pages:** `index`, `log` and `overview` aren't graph nodes, but open in the panel when a `[[link]]` names them and are included in search.
- **Page panel (V4, V5):** the page's title and type, its body (frontmatter hidden), and its footnotes. Clicking a footnote shows the cited source beside the page: a text file's content, a PDF's extracted text with the cited page marked, or a recording's transcript with the cited line marked. "Open original" opens the raw file in its default app.
- **Dashboard (V7):** pages by type; raw files and how many have no summary yet (raw files not listed in any summary's `sources`); the 10 most recently updated pages; clusters and groups with their sizes. All from `read_vault()`; no lint run.
- **Search (V8):** in memory over titles and page text, lowercased words. A page scores 3 per title match and 1 per body match, ranked by score then slug; at most 20 results, each opening its page. Our own scorer, no library.
- **Look:** chosen at the start of the build with the `ui-ux-pro-max` skill. Text and controls keep 4.5:1 contrast, and no clickable control is shown faded with opacity; secondary controls use outline styling.

## Who builds what (V9)

- **Claude:** the scaffold and installs, the Rust side (commands, path checks, capabilities, CSP), `vault.ts`, `markdown.tsx`, `search.ts`, `escape.ts`, the fake vault, all tests outside the views, the Cua Driver runs, and reviews.
- **Neon:** the views (`App.tsx`, `GraphView.tsx`, `PagePanel.tsx`, `Dashboard.tsx`, `SearchBox.tsx`) with their Vitest tests, in at most two isolated hand-offs, against `app/fixtures/vault/` only. Claude reviews every diff, runs the tests and the app, and fixes or returns what's wrong (at most two rounds per part).
- Neon's sandbox has no network, so `npm install` can't run there. After `handoff open`, Claude copies `app/node_modules/` (no personal data, and still git-ignored) into the snapshot so Neon can run Vitest. View tests run in `jsdom`, which has no WebGL, so they mock `3d-force-graph` and `vault.ts`. Neon can't build the Rust side; Claude does that after landing.

## Fake vault

`tools/tests/make_app_fixture.py` writes two fake vaults, both committed, nothing in them real:

- `app/fixtures/vault/`: about 15 synthetic pages in two clusters, with summaries, raw text notes, one PDF's and one recording's extracted text (the recording itself absent, as in another clone), and `graph.json` from `build_graph.py`. It passes lint and `build_graph.py --check`.
- `app/fixtures/hostile-vault/`: pages with every form lint forbids (raw HTML, `<script>` and an `<img onerror>` in a title, `javascript:` and `data:` links, a markdown image, an `.exe` and a `.lnk` in `raw/`, a footnote with `..` in its path). Its `graph.json` comes from `build_graph.build()` directly, skipping the lint gate on purpose, so the hostile titles reach the graph's tooltips. The app must stay safe even if lint were bypassed.

## Tests

- **Vitest:** wikilink resolution matches lint's on a shared list of cases; links with any scheme other than `http`, `https` and `mailto` render as text; raw HTML and markdown images in a page render as text; `escape.ts`; the search scorer and its order; frontmatter stripping; footnote target decoding (`%20`, `#page=N`, `#t=S`) and the marked section or line; dashboard counts on the fake vault; hiding summaries drops their links; no `dangerouslySetInnerHTML` in `src/`; Neon's view tests, with `3d-force-graph` and `vault.ts` mocked.
- **cargo test:** every path check (`..`, absolute, drive letter, UNC, `\\?\`, `:` streams, a junction pointing out, a path in `wiki/` passed to `open_original`); `open_original` refusing `.exe`, `.bat`, `.ps1`, `.lnk` and `.html`; `read_source` mapping `raw/x.pdf` to `extracted/x.pdf.md` and reporting a missing original; `read_vault` listing `raw/` recursively without dotfiles, with POSIX paths; `open_url` refusing non-web schemes; a folder without `wiki/` or `graph.json` refused as a vault.
- **Python:** `make_app_fixture.py` builds a fake vault that `build_graph.py --check` accepts, and a hostile vault whose `graph.json` holds the hostile titles; the existing 141 tests pass unchanged.

## UI testing (Cua Driver)

1. **Test layers.** Vitest and `cargo test` cover the logic above. Cua Driver click-throughs cover what only the running app shows: the window opens on the fake vault, views switch, the graph responds to clicks, footnotes open their sources, and hostile content shows as text.
2. **Click-through scenarios** (saved in `app/tests/ui-scenarios.md`; the app runs as `lantern.exe --test-mode --vault <copy of app/fixtures/vault>`, a fresh temporary copy each run):
   1. **Opens on the vault:** the window titled "Lantern" shows the dashboard with the fixture's page counts by type.
   2. **Graph:** open the graph; two clusters in two colours; summaries hidden; toggling "Show summaries" adds them; "Colour by group" recolours the nodes.
   3. **Node to page:** choose a page in the "Pages" list beside the graph; the page panel shows that page's title and body. (Clicking a moving node is too flaky to check from screenshots; the list is the same action.)
   4. **Wikilink:** click a `[[link]]` in the panel; the linked page opens.
   5. **Footnote to source:** click a footnote to a text note; its text shows beside the page. Click one to the PDF; the extracted text shows with the cited page marked. Click one to the recording (`#t=S`); its transcript shows with the cited line marked and "Open original" unavailable, since the recording is absent.
   6. **Search:** type a fixture word; the expected page is the first result; clicking it opens it.
   7. **Reload:** with the app open, the test adds one synthetic page and rebuilds `graph.json` in the temporary copy (outside the app); press Reload; the dashboard's count goes up by one and the new page is in the "Pages" list.
   8. **Hostile vault** (`--vault <copy of app/fixtures/hostile-vault>`): the `<script>` and `<img onerror>` titles show as literal text in the panel and in the graph's hover tooltip; raw HTML and the markdown image show as text; the `javascript:` and `data:` links aren't links. `lantern.log` shows no script ran and no file was opened.
3. **Never press:** "Open original", any external link, and "Change vault" (in test mode they only log, but they're still not clicked); anything outside the app's window.
4. **Foreground-only steps:** none expected. If a step needs the foreground (the native folder picker, if it appears), it stops and goes to the user.
5. **Test hooks built in from the first version:** the window title is "Lantern"; every control has an `aria-label` (`Graph`, `Dashboard`, `Search`, `Reload`, `Show summaries`, `Colour by group`, `Open original`, `Change vault`); `--test-mode` with `--vault <dir>` uses that folder, skips the remembered setting, turns "Open original", `open_url` and the folder picker into log lines, and fixes the graph layout's random seed so screenshots are comparable; the "Pages" list gives every node an accessible name; the app logs to `lantern.log` in its log folder (vault loads, refused paths, refused links, opener calls), which each run reads afterwards.

## Done means

- `npm run tauri build` makes a release `lantern.exe` (V11), and it opens the fake vault in test mode.
- Vitest, `cargo test` and the Python suite all pass with nothing skipped.
- Every Cua Driver scenario passes, with the screenshots checked; or, if the cua-driver tools aren't available, that is reported and the scenarios are left for the user.
- The CSP and the capability file are as above, or every change is logged in `docs/decisions.md`.
- Both Neon reviews are resolved and logged; this record is `status: done`; `README.md` says how to build and run the app; `vault/` holds no synthetic file.
- The app has only been opened on the fake vault. Opening your real vault is yours to do after Gate 2.

## Roadmap entry

- [ ] **Phase 5 — Lantern app** · `todo`
  `app/`: Tauri v2 + React + TypeScript + 3d-force-graph. Graph view, page panel, dashboard, search. Neon builds the frontend; Claude reviews. From the pre-Phase-4 audit (S05): render no raw HTML from pages, escape every graph label and tooltip, and set a strict Tauri CSP.
