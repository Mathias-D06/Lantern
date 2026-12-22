---
status: complete
---

## Done

1. **CPU solver (`Physics`, X4).** Extreme runs 24k cord points × 12 sub-steps (288k/step; 1.15M on 4-step catch-up) plus ~150k dynamic vertices/frame on main thread; Vitest only budgets 10k pages (0 cords). **Change:** cap CPU cords at ~100 nearest links (≤2k points, ≤6 sub-steps), GPU-catenary distant cords, cap catch-up at 2, benchmark 1,500-page Extreme.

2. **TAAU/post order (`Camera and image`, `Risks`).** Drawing translucent pages, flames, and cords post-TAAU breaks depth-testing against scaled/jittered depth and aliases them; post-TAAU DoF/motion blur read mismatched depth/velocity (`tsl.js` mismatches when `scale<1`). **Change:** shade pages/cords in main pass with prev-instance velocity (zeroed on births), then GTAO, render-res motion blur/DoF, TAAU (reactive flame mask), bloom, tonemap.

3. **Renderer & fallback (`Renderer`, X2, X3, `Tests`).** `renderer-laptop.json` skips steady 4K, GTAO/motion blur/god rays, and `TAAUNode` on `forceWebGL`; `tsl.js` hardcodes zero velocity; `three webgl2` froze 480ms (23KB still at 131k/1080p). X3 ("plain buffers") breaks WebGL2 transform feedback on random particle–page reads; 4 parallel browsers risk VRAM contention and silent WebGL2 fallback. **Change:** pack pages in data texture, test desktop 4K + WebGL2 passes before X2, run ≤3 browsers, assert backend.

4. **Colour inversion (`Camera and image`, `Styles`).** Inverting AgX holds at one luminance; flames, moonlight, and blackbody Constellation stars push hues >12°. **Change:** carry cluster hue in neutral-lit/emissive shading at mid-exposure, tint Constellation stars directly, define sample pixel.

5. **Moving homes & lensing (`Physics`, `Styles #3`, X6).** Moving `home(i,t)` lags without `v_home` damping; Keplerian orbits shear clusters (unlike X5) and fight a generic solver; Bruneton lensing doubles far images; `grab`/`flyTo` ignore moving/bent targets. **Change:** damp against `v_home`, track `flyTo`, share cluster angular speed, define primary-image inverse grab/pick.

6. **Renderer lifecycle (`Foundation`, `Steps`, X7).** One permanent renderer clashes with `FlatStyle`, `List` (`graph-styles.mjs` expects 0 contexts), and steps 2–5 dual renderers; `readonly animated` breaks when Lantern rests at Low or Topographic moves. **Change:** dispose on List/unmount, swap canvases, make `animated()` a method.

7. **Governor & gaps (`Switching`, `Styles #2`).** Upscaling <24ms stalls at 30fps and oscillates at 60Hz; `"Keep Extreme"` at 50% is undefined. Missing: panel Extreme warning, timer fallback, instant Reduce-motion births, instanced neurons (1,500 unique meshes won't scale). **Change:** recover via GPU time, define `"Keep Extreme"`, add missing items, instance ~12 neuron shapes.

**Open question:** Gate X2 on desktop 4K + WebGL2-pass numbers?

## Not done
None.

## Could not verify
Desktop 4K timings; runtime tests (`node_modules` absent).

## Files changed
- `handoffs/2026-12-22-phase-10-plan-review/RESULT.md`
