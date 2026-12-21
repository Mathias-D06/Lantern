---
status: complete
---
# Phase 7 code review

## Done
1. **Launch flags saved on later edits (`app/src/theme.ts`: `startSession`, `setAppearance`).** `startSession` merges `--theme`/`--mode` into `current` unsaved, but `setAppearance` writes all of `current` to `localStorage`. Any later edit (e.g. toggling Reduce motion after `--theme aurora`) permanently saves the flag. Keep `saved` and session `overrides` separate; persist only `saved` and clear overridden keys when edited.
2. **Dead `@supports` fallback (`app/src/themes/glass.css`: `@supports not (backdrop-filter: blur(1px))`).** `:root[data-theme="glass"]` (0,2,0) loses to `:root[data-theme="glass"][data-mode="dark"|"light"]` (0,3,0), leaving panels translucent without blur. Use `:root[data-theme="glass"][data-mode]` and set `--surface-filter: none`.
3. **Contrast test gaps hiding an AA failure (`app/src/themes.test.ts`: `WCAG AA contrast…`; `app/src/themes/tokens.css`).** `--surface-2` (`.error-detail code`, inputs, cards), `--surface-hover`, and `--m3-container-high` go unchecked, and `--tile-bg-hover` border and `--mark` check `backdrops[0]` only. Classic light `--danger` (`#DC2626`) on `--surface-2` (`#F1F5F9`) fails AA at 4.41:1; Glass dark tile-hover edge drops to 3.08:1 over amber unchecked. Test all three surfaces, loop every backdrop, and darken Classic light `--danger` to `#B91C1C` (5.91:1).
4. **Blur over WebGL canvas (`app/src/styles.css`: `.graph-legend`).** `.graph-legend` overlays `.graph-canvas` with `backdrop-filter: var(--surface-filter)`, violating the plan ("never over the WebGL canvas"; dashboard also blurs 7+ surfaces vs ≤5). Use `background: var(--surface-solid)` with no `backdrop-filter`.
5. **Error Reload reapplies flags and deviates from plan (`app/src/App.tsx`: `loadVault`, error card).** `startSession(info)` runs whenever `showLoading` is true, so error-card Reload (`loadVault(true)`) reapplies `--theme`/`--mode` over live changes; the plan also removes that duplicate Reload button. Gate `startSession` on a one-shot ref and remove the duplicate button.
6. **System preference gaps (`app/src/theme.ts`: `initAppearance`; `app/src/themes/material.css`: `.dash-card`; `app/src/themes/glass.css`: `.appearance::backdrop`).** `initAppearance` omits `(prefers-reduced-transparency: reduce)` from `matchMedia` listeners. Under `prefers-contrast: more`, Material keeps `border-color: transparent` on `.dash-card` and Glass keeps `blur(6px)` on `.appearance::backdrop` when `reduceTransparency` is `false`. Add the listener, restore borders, and clear backdrop blur under `prefers-contrast: more`.
7. **Hex scan loopholes and missing tests (`app/src/themes.test.ts`, `app/src/appearance.test.tsx`, `app/src/views.test.tsx`).** `path.startsWith(THEME_DIR)` lacks trailing `path.sep`; stripping `//.*$` hides colours after URLs; regex misses uppercase `RGB()`/`oklch()`/`color-mix()`. `appearance.test.tsx` (`gives focus back`) never moves focus into the dialog (jsdom lacks `showModal`), passing vacuously; `GraphView` listener cleanup on unmount and flag+edit persistence are untested. Fix the scan, mock `showModal`/focus inside the dialog, and add those tests.

Rust `--theme`/`--mode` parsing (`app/src-tauri/src/lib.rs`: `word_flag`), capability (`core:window:allow-set-theme`), and CSP are clean.

## Not done
- `npx vitest run`.

## Could not verify
- `npx vitest run` in `app/`: `app/node_modules` is absent here (`npm install` forbidden). Contrast math and colour scan were checked via `node`.

## Files changed
- `handoffs/2026-12-21-phase-7-code-review/RESULT.md`
