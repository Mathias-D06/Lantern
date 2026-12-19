---
status: complete
---
## Done
1. **`open_original` executes arbitrary files (`Reading the vault`, `Security`):** Opening any `raw/` file runs `.exe`/`.bat`/`.ps1`/`.lnk`/`.html` via Windows shell. Allowlist safe text/document/media extensions, reject symlinks and NTFS streams (`:`), check canonicalised containment, then strip `\\?\` (not `\\?\UNC\`) before opener since verbatim paths break some handlers.
2. **Hostile fixture breaks `build_graph.py --check` (`Fake vault`, `Tests`):** `build_graph.py` fails on lint errors, so a hostile page in `app/fixtures/vault/` breaks `--check` (writing it later omits its `<script>` title from `graph.json`). Move hostile pages to `app/fixtures/hostile-vault/` built via `build()`, keeping `app/fixtures/vault/` lint-clean.
3. **Dev default opens real vault (`Reading the vault`, `Done means`):** Defaulting `npm run tauri dev` to repo `vault/` violates "fake vault only". Default dev mode to `app/fixtures/vault/`.
4. **Picker risk & Tauri v2 capabilities (`Reading the vault`):** Exposing `dialog:allow-open` implies a JS vault setter (XSS can redirect vault root); Tauri v2 also doesn't gate custom Rust commands in `capabilities/default.json` (and six commands are listed, not five). Pick folders inside Rust `choose_vault()`, drop `@tauri-apps/plugin-dialog` and `dialog:allow-open`, omit `opener:*`, and use DOM `focus`.
5. **Markdown images & CSP (`Security`):** `react-markdown` renders `![](url)` as `<img>`, and `img-src 'self' data: blob:` allows hostile `data:` payloads. Render `img` as text in `markdown.tsx` and drop `data:`/`blob:` from `img-src` unless `3d-force-graph` needs them.
6. **Extracted-path & missing-media bug (`Reading the vault`, `Views`):** `lint_wiki.py` maps `raw/x` to `extracted/x.md`, not `extracted/raw/x.md`, and git-ignored media may lack `raw/` files (failing `raw/` canonicalisation). Strip `raw/` for `extracted/`, canonicalise the existing target, return `{kind, text, has_original}` (not `"no text"`), and specify `../raw/...#page=N`/`#t=S` decoding and marker matching.
7. **View/data gaps (`Reading the vault`, `Views`):** `read_vault()` must recurse `raw/`, skip dotfiles (`.gitkeep`), and emit POSIX `/` paths to match `graph.json`. Define `index`/`log`/`overview` handling, clone graph data before `3d-force-graph` mutates it, and drop dangling links when hiding summaries.
8. **Sandbox view tests (`Machine and tools`, `Who builds what`):** `jsdom` and `@testing-library/react` are missing, and WebGL fails in jsdom. Add them, mock `3d-force-graph`/`vault.ts`, and keep `app/node_modules/` git-ignored.
9. **UI tests (`UI testing`):** Clicking a moving 3D node (3) is flaky, Reload (8) passes as a no-op, and `#t=S` transcripts, "Colour by group", and hostile graph tooltips aren't tested. Add a `--test-mode` node-focus hook, those scenarios, and `lantern.log` checks.

## Not done
None.

## Could not verify
No network: `3d-force-graph` CSP needs (`worker-src`/`img-src`), Tauri v2 `core` permissions/WebView2 `devCsp`, and `tools/extract.py` PDF page-marker format (outside `may_read`).

## Files changed
- handoffs/2026-12-19-phase-5-plan-review/RESULT.md
