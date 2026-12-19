---
status: partial
---
# Phase 5 views — Result

## Done
- **`app/src/App.tsx`**: loads `vaultPath()` then `readVault()` on start; re-reads on window `focus` and `Reload`; switches between `Dashboard` and `Graph`; hosts `SearchBox`, `Reload`, and `Change vault` (`chooseVault()` then re-read); renders loading, `"No vault chosen"` (with `"Choose vault"`), and `"Couldn't read the vault"` (with error message and `Reload`) states; opens `PagePanel` for any selected page slug (including special pages `index`, `log`, `overview`).
- **`app/src/Dashboard.tsx`**: renders `stats(vault)`: pages by type, raw files and count without summary, clusters and groups with sizes (plus Okabe–Ito swatches via CSS custom properties), and the 10 most recently updated pages as buttons that open each page.
- **`app/src/GraphView.tsx`**: mounts `new ForceGraph3D(el)` (`3d-force-graph` v1.81.0 constructor API) over fresh `visibleGraph(graph, showSummaries)` copies; defaults `Show summaries` to off and supports `Colour by group` with the Okabe–Ito palette; sizes nodes from `links_in`; escapes tooltips via `nodeLabel` using `escapeHtml(title)` (the only vault text passed to the library); opens pages on `onNodeClick`; assigns repeatable hash-based starting `x`, `y`, `z` when `test_mode` is true; stops simulation via `cooldownTicks(100)`; cleans up via `_destructor()` on unmount; renders the `Pages` sidebar (260px, sorted by title, each row a button named by title with cluster or group text cue).
- **`app/src/PagePanel.tsx`**: displays page title, type, and cluster/group text; renders frontmatter-stripped body (`pageBody`) via `PageMarkdown`; opens wikilinks (including special pages) in-panel and external links via `openUrl`; opens citations via `readSource(citation.path)` below the page body as plain text inside `<pre>` (never markdown/HTML), highlighting `citedLines` with `<mark>` (`--mark`), rendering `kind: "none"` as `"No text for this file"`, providing `Close source`, `Open original` (`aria-disabled="true"` with tooltip and dashed `--border` when `has_original` is false), and `Close page`.
- **`app/src/SearchBox.tsx`**: input labelled `Search`, live `search(pages, query, 20)` results in a `role="listbox"` of buttons named by page title, `Enter` opening the first result, `Escape` clearing the query.
- **`app/src/styles.css`**: `app/DESIGN.md` colour tokens (`:root` dark default + `@media (prefers-color-scheme: light)`), Okabe–Ito palette tokens, system fonts only, Swiss grid/layout, 32px+ hit targets, 2px `--accent` focus ring, no `opacity` fading on clickable controls, and `prefers-reduced-motion: reduce`.
- **`app/src/views.test.tsx`**: Vitest suite mocking `./vault` (backed by `app/fixtures/vault/` and `app/fixtures/hostile-vault/` via `node:fs`) and `3d-force-graph`. Covers dashboard counts, Pages list opening a page, wikilink navigation, PDF page 2 citation highlighting, memo citation with `Open original` unavailable, `kind: "none"` source text, search ranking `"Pumpkins"` first and `Enter`/`Escape`, special page (`Index`) navigation, `Reload` and `focus` re-reads, `"No vault chosen"` and `"Couldn't read the vault"` states, `Show summaries` and `Colour by group` toggles, repeatable `test_mode` coordinates, `_destructor()` on unmount, hostile `<script>` title rendered as literal text, and `nodeLabel` escaping.

### Verification summaries
Vitest (`Set-Location app; npx.cmd vitest run`, exit code 0):
```text
 Test Files  2 passed (2)
      Tests  20 passed (20)
   Start at  20:39:55
   Duration  3.75s (environment 52%, import 30%, tests 16%, transform 2%, worker 1%)
```

TypeScript (`Set-Location app; npx.cmd tsc --noEmit`, exit code 1 — zero errors in `App.tsx`, `Dashboard.tsx`, `GraphView.tsx`, `PagePanel.tsx`, `SearchBox.tsx`; remaining errors are config/types outside `may_write`, detailed below):
```text
src/logic.test.tsx(2,53): error TS2591: Cannot find name 'node:fs'. Do you need to install type definitions for node? Try `npm i --save-dev @types/node` and then add 'node' to the types field in your tsconfig.
src/logic.test.tsx(3,32): error TS2591: Cannot find name 'node:path'. Do you need to install type definitions for node? Try `npm i --save-dev @types/node` and then add 'node' to the types field in your tsconfig.
src/logic.test.tsx(12,18): error TS2304: Cannot find name '__dirname'.
src/logic.test.tsx(16,36): error TS7006: Parameter 'name' implicitly has an 'any' type.
src/logic.test.tsx(26,14): error TS7006: Parameter 'f' implicitly has an 'any' type.
src/logic.test.tsx(28,11): error TS7006: Parameter 'f' implicitly has an 'any' type.
src/logic.test.tsx(31,40): error TS7006: Parameter 'part' implicitly has an 'any' type.
src/main.tsx(4,8): error TS2882: Cannot find module or type declarations for side-effect import of './styles.css'.
src/views.test.tsx(2,65): error TS2591: Cannot find name 'node:fs'. Do you need to install type definitions for node? Try `npm i --save-dev @types/node` and then add 'node' to the types field in your tsconfig.
src/views.test.tsx(3,32): error TS2591: Cannot find name 'node:path'. Do you need to install type definitions for node? Try `npm i --save-dev @types/node` and then add 'node' to the types field in your tsconfig.
src/views.test.tsx(10,18): error TS2304: Cannot find name '__dirname'.
vite.config.ts(10,3): error TS2769: No overload matches this call.
```

## Not done
- `npx tsc --noEmit` does not exit 0 yet because of three config/dependency issues outside `may_write`:
  1. `@types/node` is not installed in `app/package.json` / `app/node_modules/` (and `"node"` is not in `app/tsconfig.json`'s `types`), causing `TS2591`/`TS2304` on `node:fs`, `node:path`, and `__dirname` in both `app/src/logic.test.tsx` and `app/src/views.test.tsx`.
  2. `app/tsconfig.json` has `"types": ["vitest/globals"]` without `"vite/client"`, causing `TS2882` on `import "./styles.css"` in `app/src/main.tsx`.
  3. `app/vite.config.ts` imports `defineConfig` from `"vite"` instead of `"vitest/config"`, causing `TS2769` on the `test:` block.
  All five view source files (`App.tsx`, `Dashboard.tsx`, `GraphView.tsx`, `PagePanel.tsx`, `SearchBox.tsx`) report zero TypeScript errors.

## Could not verify
- Live WebGL rendering of `3d-force-graph` and Tauri desktop window behaviour (out of scope for this hand-off; jsdom has no WebGL and the Rust/Tauri build is run by the lead after landing).

## Files changed
- `app/src/App.tsx`
- `app/src/Dashboard.tsx`
- `app/src/GraphView.tsx`
- `app/src/PagePanel.tsx`
- `app/src/SearchBox.tsx`
- `app/src/styles.css`
- `app/src/views.test.tsx`
- `handoffs/2026-12-19-phase-5-views/RESULT.md`
