---
from: lead
to: neon
status: reviewed
isolate: true
base: e042023
may_read: ["AGENTS.md", "docs/plans/phase-5.md", "app/DESIGN.md", "app/src/", "app/fixtures/", "app/package.json", "app/tsconfig.json", "app/vite.config.ts", "app/index.html"]
may_write: ["app/src/App.tsx", "app/src/GraphView.tsx", "app/src/PagePanel.tsx", "app/src/Dashboard.tsx", "app/src/SearchBox.tsx", "app/src/styles.css", "app/src/views.test.tsx", "handoffs/2026-12-19-phase-5-views/RESULT.md"]
tools_assumed: ["PowerShell 5.1", "node and the installed app/node_modules"]
---
# Phase 5 views

## Goal
Build the Lantern app's React views in `app/src/` and their Vitest tests, against the shared logic that already exists. The app is a read-only viewer of a wiki vault: a dashboard, a 3D graph with a "Pages" list, a page panel whose footnotes show their sources, and search. Follow `app/DESIGN.md` for the look and the accessible names, and `docs/plans/phase-5.md` ("Views", "Security", "UI testing") for behaviour.

## Inputs
1. `AGENTS.md`, then `docs/plans/phase-5.md` and `app/DESIGN.md`.
2. The shared logic, which you use and don't change: `app/src/vault.ts` (types and the calls to the Rust commands), `app/src/wiki.ts` (titles, link resolution, citations, cited lines, dashboard stats, `visibleGraph`), `app/src/markdown.tsx` (`PageMarkdown`, the only way to render page text), `app/src/search.ts`, `app/src/escape.ts`, `app/src/main.tsx` (imports `App` from `./App` and `./styles.css`).
3. `app/src/logic.test.tsx`: how the existing tests load the fake vault from `app/fixtures/vault/` with Node's `fs`.
4. The fake vaults `app/fixtures/vault/` and `app/fixtures/hostile-vault/`, for tests only.
5. None of the files you write exist yet.

## What to build
- **`App.tsx`:** on start, `vaultPath()` then `readVault()`; re-read on the window's DOM `focus` event and on the Reload button. The top bar has `Dashboard` and `Graph` view buttons, the `SearchBox`, `Reload` and `Change vault` (which calls `chooseVault()` and then re-reads). States: loading, "No vault chosen" with a "Choose vault" button, and "Couldn't read the vault" with the error text and Reload. It holds the selected page slug; choosing a page anywhere opens `PagePanel`.
- **`Dashboard.tsx`:** from `stats(vault)`: pages by type, raw files and how many have no summary, the 10 most recently updated pages (buttons that open them), and clusters and groups with sizes.
- **`GraphView.tsx`:** `3d-force-graph` on `visibleGraph(graph, showSummaries)`, recreated or updated when the toggles change. Colour by cluster, or by group with the `Colour by group` toggle; `Show summaries` toggle, off by default. Node size from `links_in`. Tooltips via `nodeLabel` returning `escapeHtml(title)`; that is the only place the library gets text. Clicking a node opens its page. Left of the graph, a `Pages` list of the visible nodes in title order, each a button named by its title, with its cluster or group shown in text. When `test_mode` (from `vaultPath()`) is true, give every node fixed starting `x`, `y`, `z` computed from a hash of its id, so layouts repeat. Stop the simulation after layout (`cooldownTicks`). Remove the graph (`_destructor()`) on unmount.
- **`PagePanel.tsx`:** the page's title and type, and its body through `PageMarkdown` (frontmatter stripped with `pageBody`). Wikilinks open the linked page, including special pages (`index`, `log`, `overview`). External links call `openUrl`. A citation calls `readSource(citation.path)` and shows the source below the page: the text, with the lines from `citedLines` highlighted with `--mark`, `kind: "none"` as "No text for this file", `Close source`, and `Open original` (calls `openOriginal`; shown as unavailable, per DESIGN.md, when `has_original` is false). Never render source text as markdown or HTML: it's plain text in a `<pre>`. `Close page` closes the panel.
- **`SearchBox.tsx`:** an input named `Search`; results from `search(pages, query)` as you type, at most 20, in a `listbox` of buttons named by page title; Enter opens the first, Escape clears.
- **`styles.css`:** DESIGN.md's tokens, layout, states, focus ring and reduced-motion rule. System fonts only; nothing loaded from the network.

## Rules
- Never use `dangerouslySetInnerHTML`, `innerHTML` or `rehype-raw`; a test already fails on the first. All page text goes through `PageMarkdown`; all graph text through `escapeHtml`.
- Import nothing new: only `react`, `react-dom`, `3d-force-graph` and the files in `app/src/`.
- Don't fade any clickable control with opacity (DESIGN.md, "Controls and states").

## Done when
- `npx vitest run` passes (in `app/`), including your `app/src/views.test.tsx`, and `npx tsc --noEmit` reports no errors.
- `views.test.tsx` mocks `./vault` (no Tauri in tests; load the fake vault's data with `fs` in the mock) and `3d-force-graph` (jsdom has no WebGL). It covers: the dashboard's numbers for the fake vault; the Pages list opening a page in the panel; a wikilink opening the linked page; a citation to the PDF showing the extracted text with page 2's lines marked; a citation to the memo showing `Open original` unavailable; search ranking `pumpkins` first for "pumpkins" and Enter opening it; Reload and the focus event re-reading the vault; the hostile vault's page showing its `<script>` title as text; `nodeLabel` returning escaped text; and the "No vault chosen" state.

## Do not
- Edit anything outside may_write, including this brief, the shared logic in `app/src/`, the fixtures and the config files. If the shared logic needs a change, describe it in RESULT.md under `## Not done`.
- Run git commands that change the repository, or `npm install` (there's no network; `app/node_modules/` is already in place).
- Try to build or run the Tauri app or the Rust side; the lead does that after landing.

## Notes on your tools
- Write `handoffs/2026-12-19-phase-5-views/RESULT.md` first, as a stub, and fill it in as you go, so a timeout still leaves your progress. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`.
- Your shell is PowerShell 5.1. Run commands from `app/`: `npx vitest run`, `npx tsc --noEmit`. The sandbox has no network.
- Paste the final Vitest and tsc summary lines into RESULT.md.
