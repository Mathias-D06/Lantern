---
status: complete
---

## Done

1. **`app/src-tauri/src/lib.rs` (`open_original`, `resolve`, `source_of`) — Symlink-to-exe & directory open:** `open_original` checks `OPENABLE` on raw `path` before `resolve()` canonicalises it, and `resolve` never checks `is_file()`. Symlink `raw/ok.md -> raw/run.exe` passes both gates and executes `run.exe`; directory `raw/dir.md/` opens Explorer and sets `has_original: true`. Require `target.is_file()` in `resolve` and check `OPENABLE` on canonical `target` (or refuse symlinks).
2. **`app/src-tauri/src/lib.rs` (`load_vault`) — Symlinks escape vault:** Unlike `list_files` and `resolve`, `load_vault` reads `graph/graph.json` and `wiki/*.md` via `is_file()`, following symlinks/junctions outside the vault. Validate both via `resolve` and skip symlinks with `symlink_metadata`.
3. **`app/src-tauri/capabilities/default.json` — `core:default` over-grants:** The frontend only invokes the six custom commands, never core plugins. `core:default` exposes `core:path:default` (host paths) plus `event`, `window`, `webview`, `menu`, `tray`, `app`, `image`, `resources`. Remove `core:default`, verify the six `allow-*` permissions suffice, and log it in `docs/decisions.md`.
4. **`app/src/App.tsx` (`handleChooseVault`, `onFocus`) — Picker/focus race:** Closing the picker fires `window` `focus` → `loadVault(false)`, bumping `loadIdRef` while `chooseVault()` finishes in Rust. `handleChooseVault` then swallows invalid-vault errors and can drop a newly picked vault if `onFocus` read the old one first. Ignore `focus` via `choosingRef` during `handleChooseVault`.
5. **`app/src/GraphView.tsx` (`GraphView`), `app/src/wiki.ts` (`visibleGraph`) — `linkLabel` HTML sink:** `3d-force-graph` defaults `linkLabel` to `'name'` (HTML tooltip in `float-tooltip`), and `visibleGraph` spreads `{ ...l }`. Set `.linkLabel(() => "")` and copy only `{ source, target, weight }`.
6. **`app/src/markdown.tsx` (`renderLink`, `remarkWikilinks`), `app/src/wiki.ts` (`decodeCitation`), `lib.rs` (`open_url`) — Link-gate gaps:** External `<a href={href}>` lets middle-click/context-menu bypass `onClick`/`open_url` (and `--test-mode`), and `SAFE` accepts `http:foo`; render a `<button>` and require `https?://`. Trim `url` in `open_url` and reject ASCII control chars (also preventing `lantern.log` line injection). Reject `\` and `:` in `decodeCitation`, split on first `#`, and skip `link` nodes in `remarkWikilinks`.
7. **`app/src-tauri/src/lib.rs` (`current`, `vault_path`, `choose_vault`, `display`) — Panics & `\\?\`:** Three `vault.lock().unwrap()` calls panic if poisoned; use `unwrap_or_else(|e| e.into_inner())`. Require `to_str()` and a drive prefix in `display` to reject `\\?\Volume{...}\` and non-UTF-8 paths.
8. **`app/src/PagePanel.tsx` (`sourceLines`) — Strips raw headers:** `pageBody()` runs on `kind === "text"`, hiding `--- ... ---` blocks in raw notes. Apply it only when `source.kind === "extracted"`.
9. **Missing tests (`lib.rs`, `logic.test.tsx`, `views.test.tsx`):** `lib.rs` never tests `open_original` end-to-end (extract `validate_open_original`; test symlink-to-`.exe`, directory, `wiki/`, and `load_vault` symlinks). Frontend tests miss `unsummarised > 0`, `mailto:`/`file:`/`http:x`, and the picker/focus race.

## Not done
None.

## Could not verify
Rust build/`cargo test` (`cargo` unavailable). `tsc --noEmit` and `vitest run` passed (20/20).

## Files changed
- `handoffs/2026-12-19-phase-5-code-review/RESULT.md`
