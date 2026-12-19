---
status: planned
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

npm packages: `@tauri-apps/cli`, `@tauri-apps/api`, `@tauri-apps/plugin-dialog`, `react`, `react-dom`, `react-markdown`, `remark-gfm`, `3d-force-graph`, and for development `vite`, `@vitejs/plugin-react`, `typescript`, `vitest`. Rust crates: `tauri`, `tauri-plugin-dialog`, `tauri-plugin-opener`, `serde`, `serde_json`. Versions are pinned by `package-lock.json` and `Cargo.lock`, both committed. Installs follow the global rule: through PowerShell or winget, checked from a separate process.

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
├── fixtures/vault/           # the fake vault for tests and click-throughs (generated)
└── tests/ui-scenarios.md     # the Cua Driver scenarios
```

## Reading the vault (V2, V3, V12)

The frontend never touches the file system. Five Rust commands do, and the capability file allows only these, plus `dialog:allow-open`:

- `vault_path()` / `choose_vault()`: on first launch a native folder picker asks for the vault (V3). The folder must hold `wiki/` and `graph/graph.json`. The path is remembered in `settings.json` in the app's own config folder, the only file the app ever writes. In development (`npm run tauri dev`) the default is this repo's `vault/`.
- `read_vault()`: returns `graph.json`, every `wiki/*.md` page's text, and the list of files in `raw/` (for the dashboard), in one call.
- `read_source(path)`: returns a raw file's text (`.md`, `.txt`, `.csv`), or for a PDF, image, audio or video file its `extracted/<path>.md`. Anything else returns "no text".
- `open_original(path)`: opens a raw file in the default app, through `tauri-plugin-opener`'s Rust API (its JS commands aren't exposed).
- `open_url(url)`: opens an `http`, `https` or `mailto` link in the browser; anything else is refused.

Every path a command receives is relative to the vault. It is joined, canonicalised and refused unless it still lies under the vault's `raw/` (or `extracted/`, `wiki/`, `graph/` for reads), so `..`, absolute paths, drive letters, UNC paths and links pointing out are all refused. `cargo test` covers each case.

The app re-reads the vault when its window regains focus, and on a Reload button (V12). It has no file watcher, no network permission, and no command that writes, renames or deletes inside the vault.

## Security (audit S05)

- **No raw HTML:** pages render with `react-markdown` and `remark-gfm` only, without `rehype-raw`. HTML in a page appears as text, and React escapes every string. Nothing uses `dangerouslySetInnerHTML` (a test greps `src/` for it).
- **Links:** `[[wikilinks]]` become in-app links, resolved like lint does (exact slug, then slug form; `docs/decisions.md` K7). Markdown links render as links only for `http`, `https` and `mailto`, which `open_url` opens in the browser; any other target renders as plain text. Footnote links into `raw/` open the source view (V5).
- **Graph labels:** 3d-force-graph sets tooltips as HTML, so every label goes through `escape.ts` (`& < > " '`), with a test.
- **CSP** in `tauri.conf.json`: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src ipc: http://ipc.localhost; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'`. `'unsafe-inline'` for styles is needed by 3d-force-graph's own elements; scripts stay `'self'` only. If the build shows another source is needed, it's logged as a decision rather than widened silently.
- **No remote content:** nothing is fetched from the internet; fonts and assets are bundled.

## Views

- **Graph (V6):** 3d-force-graph over `graph.json`. Nodes are coloured by cluster (a toggle switches to group) and sized by `links_in`. Source-summaries are hidden by default, with a toggle. Hovering shows the escaped title; clicking opens the page panel.
- **Page panel (V4, V5):** the page's title and type, its body (frontmatter hidden), and its footnotes. Clicking a footnote shows the cited source beside the page: a text file's content, a PDF's extracted text with the cited page marked, or a recording's transcript with the cited line marked. "Open original" opens the raw file in its default app.
- **Dashboard (V7):** pages by type; raw files and how many have no summary yet (raw files not listed in any summary's `sources`); the 10 most recently updated pages; clusters and groups with their sizes. All from `read_vault()`; no lint run.
- **Search (V8):** in memory over titles and page text, lowercased words. A page scores 3 per title match and 1 per body match, ranked by score then slug; at most 20 results, each opening its page. Our own scorer, no library.
- **Look:** chosen at the start of the build with the `ui-ux-pro-max` skill. Text and controls keep 4.5:1 contrast, and no clickable control is shown faded with opacity; secondary controls use outline styling.

## Who builds what (V9)

- **Claude:** the scaffold and installs, the Rust side (commands, path checks, capabilities, CSP), `vault.ts`, `markdown.tsx`, `search.ts`, `escape.ts`, the fake vault, all tests outside the views, the Cua Driver runs, and reviews.
- **Neon:** the views (`App.tsx`, `GraphView.tsx`, `PagePanel.tsx`, `Dashboard.tsx`, `SearchBox.tsx`) with their Vitest tests, in at most two isolated hand-offs, against `app/fixtures/vault/` only. Claude reviews every diff, runs the tests and the app, and fixes or returns what's wrong (at most two rounds per part).
- Neon's sandbox has no network, so `npm install` can't run there. After `handoff open`, Claude copies `app/node_modules/` (no personal data) into the snapshot so Neon can run Vitest; Neon can't build the Rust side, which Claude does after landing.

## Fake vault

`tools/tests/make_app_fixture.py` writes `app/fixtures/vault/`: about 15 synthetic pages in two clusters, with summaries, raw text notes, one PDF's and one recording's extracted text, a page with every hostile form lint forbids (raw HTML, `javascript:` links, a `<script>` title) written on purpose to check the app's own defences, and `graph.json` from `tools/build_graph.py`. The hostile page is written straight to the fixture and never passes lint, since the app must stay safe even if lint were bypassed. The fixture is committed; nothing in it is real.

## Tests

- **Vitest:** wikilink resolution matches lint's on a shared list of cases; links with any scheme other than `http`, `https` and `mailto` render as text; raw HTML in a page renders as text; `escape.ts`; the search scorer and its order; frontmatter stripping; dashboard counts on the fake vault; no `dangerouslySetInnerHTML` in `src/`; Neon's view tests.
- **cargo test:** every path check (`..`, absolute, drive letter, UNC, a junction pointing out, a path in `wiki/` passed to `open_original`); `open_url` refusing non-web schemes; a folder without `wiki/` or `graph.json` refused as a vault.
- **Python:** `make_app_fixture.py` builds a fixture that `build_graph.py --check` accepts; the existing 141 tests pass unchanged.

## UI testing (Cua Driver)

1. **Test layers.** Vitest and `cargo test` cover the logic above. Cua Driver click-throughs cover what only the running app shows: the window opens on the fake vault, views switch, the graph responds to clicks, footnotes open their sources, and hostile content shows as text.
2. **Click-through scenarios** (saved in `app/tests/ui-scenarios.md`; the app runs as `lantern.exe --test-mode --vault app/fixtures/vault`):
   1. **Opens on the vault:** the window titled "Lantern" shows the dashboard with the fixture's page counts by type.
   2. **Graph:** open the graph; two clusters in two colours; summaries hidden; toggling "Show summaries" adds them.
   3. **Node to page:** click a node; the page panel shows that page's title and body.
   4. **Wikilink:** click a `[[link]]` in the panel; the linked page opens.
   5. **Footnote to source:** click a footnote to a text note; its text shows beside the page. Click one to the PDF; the extracted text shows with the cited page marked.
   6. **Search:** type a fixture word; the expected page is the first result; clicking it opens it.
   7. **Hostile page:** open it; the `<script>` title and raw HTML appear as literal text, and the `javascript:` link isn't a link.
   8. **Reload:** press Reload; the dashboard still shows the same counts.
3. **Never press:** "Open original", any external link, and "Change vault" (in test mode they only log, but they're still not clicked); anything outside the app's window.
4. **Foreground-only steps:** none expected. If a step needs the foreground (the native folder picker, if it appears), it stops and goes to the user.
5. **Test hooks built in from the first version:** the window title is "Lantern"; every control has an `aria-label` (`Graph`, `Dashboard`, `Search`, `Reload`, `Show summaries`, `Colour by group`, `Open original`, `Change vault`); `--test-mode` with `--vault <dir>` uses that folder, skips the remembered setting, and turns "Open original", `open_url` and the folder picker into log lines; the app logs to `lantern.log` in its log folder, which each run reads afterwards.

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
