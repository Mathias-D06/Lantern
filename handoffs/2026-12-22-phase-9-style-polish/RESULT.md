---
status: complete
---
# Phase 9 style polish — Result

## Done
1. **Lantern festival, framing (`app/src/graph/styles/lantern.ts`).**
   - Replaced the `extent`-based guess in `cameraHome()` with exact per-lantern frustum fitting. It computes the bounding box of all lanterns padded by `nodeRadius(i) + 1` (covering sway amplitude) to centre `target`, then along the gentle upward gaze direction `(0, -0.06, 1)` computes the exact camera distance needed so every lantern's radius and camera-space depth `zc` fit inside the frustum at the current `this.camera.aspect` with a `1.14` margin (`~88%` max NDC extent), plus a small minimum room (`25` world units) for 1–3 notes.
   - **Holds across sizes & modes:** Checked against the 2D layout projections at `aspect = 0.7, 1.43, 2.1`: at 3 pages (`maxNdc = 0.72, 0.47`), at 15 pages (`maxNdc = 0.85, 0.22`, down from `1.37` where the left cluster was clipped), and at 1,500 pages (`maxNdc = 0.88, 0.39`). Uses all `this.pos` entries, so timeline `cut()` never shifts the camera scale. Works identically in dark and light mode.

2. **Lantern festival, 1,500 pages (`app/src/graph/styles/lantern.ts`).**
   - Lowered `bloomStrength` from `0.7 - 0.5 * few` to `0.24 - 0.04 * few` (`0.20` at small graphs, `0.24` at 1,500) so dense clusters no longer blow out into white/yellow blobs.
   - Shifted halo colour mix from `50%` cluster / `50%` candle warm to `86%` cluster / `14%` warm, tightened halo sprite size (`(8 + 4 * few) * scale`, `maxSize: 64`, down from `14 * scale`, `maxSize: 90`), and reversed halo opacity scaling so it dims as the graph grows (`haloGain = 0.055 + 0.075 * few` instead of `0.22 - 0.12 * few`), while keeping focused lanterns warmly lit (`>= 0.16`).
   - Raised the large-graph lantern size cap slightly (`big` up to `2.4` instead of `2.0`, reflected in `nodeRadius(i)`) and calmed the lantern fragment shader (`mix(vColour, uCandle, 0.16)`, crown-to-base gradient `0.34 + 0.72 * pow(1 - vH, 1.6)` + `0.35` candle base) so each lantern's silhouette and shading read clearly at the home camera.
   - **Holds across sizes & modes:** At 3 and 15 pages each lantern keeps a warm, hue-faithful glow (`haloGain ~0.13`) without washing out overlapping pairs; at 1,500 pages overlapping additive halos drop by ~10× in peak sum (`p95 ~0.18` vs `0.81` before), keeping every cluster's Okabe–Ito hue distinct and lantern shapes visible (`~4–23 px` tall at home). Light mode hides halos/embers as before and gets cleaner paper colour with the `0.16` candle mix.

3. **Topographic, the sea (`app/src/graph/styles/topographic.ts`).**
   - Removed the separate `uDeep` sea colour that differed from `uBg` (darker in dark mode, pale blue square in light mode) so the sea fades directly into exact `uBg` (`mix(uBg, uShallow, shelf * shelf)`).
   - Extended the separable Gaussian blur radius from `3 * sigma` to `4.5 * sigma` (truncation `< 1e-4`), padded the terrain plane half-size `this.extent` to `max(this.span, baseHalf + sigmaWorld * 4.2)` (while keeping `this.span` for `cameraHome()` and `nodeRadius()` so the view doesn't zoom out), and started the coastal shelf at `smoothstep(0.02, uSea, h)`. Because `h` at the `4.5 * sigma` truncation is `< 0.002` (far below `0.02`), every visible sea shelf contour is strictly inside the isotropic Gaussian interior—completely circular and fading smoothly to exact `uBg` with zero square edges at any size or mode.
   - **Holds across sizes & modes:** Verified `edgeMax <= 0.0001` along all four plane borders at 3, 15, and 1,500 pages. In both dark (bathymetric) and light (paper atlas, including Neumorph Light) modes, deep water equals exact `uBg`, so the plane boundary never appears as a tinted square.

4. **Topographic, 3 and 15 pages (`app/src/graph/styles/topographic.ts`).**
   - On small graphs (`few = exp(-n / 120) > 0.02`), blended a medium-width secondary Gaussian (`0.45 * sigma`) weighted more strongly by `links_in` (`0.4 + 0.85 * sqrt(links_in)`) onto the broad island base, relaxed the top-flattening exponent (`gamma = 0.6 + 0.35 * few`), raised peak relief slightly (`this.span * (0.16 + 0.06 * few)`), and strengthened hill-shading (`0.72 + 0.28 * dot(...)`).
   - Recorded `maxBase`, `maxDetail`, and `max` on the full-graph pass in `makeGrid()` so `cut(nodes)` scales monotonically without jumping during timeline playback.
   - **Holds across sizes & modes:** At 3 pages, the linked page (`links_in = 1`) rises to `h = 1.000` while unlinked pages sit at `0.536` and `0.503` (clearly differentiated rounded hills, no thin spikes); at 15 pages, hubs (`brass-lantern`, `garden-plan`, `links_in = 7`) top their islands (`0.992`, `0.941`) while `restoration-log` (`links_in = 2`) sits lower on the flank (`0.752`, vs the old `0.787..0.902` flat plate); at 1,500 pages `few < 0.0001`, leaving the existing large-graph archipelago relief untouched.

5. **Black hole, 1,500 pages (`app/src/graph/styles/blackhole.ts`).**
   - Lowered `bloomStrength` from `0.8 - 0.35 * few` to `0.34 + 0.06 * few` (`0.34` at 1,500, `0.40` at 3–15).
   - Tightened the accretion disc (`rim = H * (9.5 - 3 * few)`, steeper radial falloff `pow(1 - t, 3.0)`, calmer `uGain = 0.55 + 0.25 * few`, slightly warmer `uHot = (1, 0.88, 0.72)`) and nudged the innermost star orbits out to `inner = H * (6.2 + 1.8 * few)` so even the closest stars sit over the faint outer skirt of the disc (`discGlow@inner = 0.076` vs `0.606` before) while keeping the disc, photon ring, and black horizon crisp and recognisable.
   - Scaled star sprite size (`0.45 + 0.55 * few`, `maxSize = round(26 + 14 * few)`) and unfocused star level (`0.72 + 0.28 * few`, keeping focus `> 1.5` bright) down for dense graphs, dimmed the orbital dust (`vAlpha = 0.26`, `muted * 0.42`), and hoisted the two `THREE.Vector3` temporaries out of `tick()` so `tick` allocates nothing per frame.
   - **Holds across sizes & modes:** At 3 and 15 pages (`few ~ 1`), star sizes (`1.0×`), inner orbit (`8 * H`), and warm disc glow (`uGain ~0.8`) stay bright and clear; at 1,500 pages, inner-star additive overlap drops from `max 3.06` (`22.7 px` blobs) to `max 1.29` (`10.7 px` points) over a calm disc skirt so individual notes read cleanly around the black centre and ring.

6. **Constellation, 1,500 pages (`app/src/graph/styles/constellation.ts`).**
   - Computed `this.extent` from the farthest note's radial distance to the chart centre `c` (`Math.max(50, farthest * 1.04)`) instead of half the bounding box's diagonal, and cached `this.centre` for `cameraHome()`.
   - **Holds across sizes & modes:** At 1 and 3 pages, `Math.max(50, ...)` preserves the `50`-unit minimum radius; at 15 pages, `extent` tightens slightly (`66.6` vs `67.4`); at 1,500 pages, `extent` drops from `1363.9` (box half-diagonal) to `1054.0` (`farthest = 1013.5 * 1.04`), enlarging the chart by `1.29×` in diameter so the outer ring fills `~93%` of the window's short axis with the farthest star just inside it. Works in dark and light mode.

7. **Galaxy, 3 and 15 pages (`app/src/graph/styles/galaxy.ts`).**
   - Added `this.few = 1 - Math.min(1, n / 200)` to scale backdrop vs notes smoothly on small graphs: fewer and dimmer dust particles (`count * (1 - 0.65 * few)`, `armLevel * (1 - 0.65 * few)`, `bulgeLevel * (1 - 0.55 * few)`, `dustCol * (1 - 0.35 * few)`), smaller and dimmer background sky stars (`aColour = 0.55`, `aSize = (1.5 + 3 * u^3) * (1 - 0.3 * few)`, `skyLevel = 0.38 - 0.2 * few`), and larger, brighter note stars (`starBoost = 1 + 0.75 * few`, colour luminance `lift = 1 + 0.35 * few`).
   - Also hoisted the per-frame `THREE.Vector3` allocation out of `tick()` to `this.tmpV`.
   - **Holds across sizes & modes:** At 3 and 15 pages, background sky stars (`~0.10` linear peak, `1–3 px`) and dust (`~0.04` per particle) sit below the `0.12` bloom threshold while the note stars (`>1.0` linear peak, `25–45 px` soft sprites + bloom) are unmistakably the brightest objects on screen; at 1,500 pages `few = 0`, preserving the full dust arms and note scale while keeping the distant sky stars crisp pinpricks.

### Verification run
- `npx.cmd tsc --noEmit` (from `app/`): passed with no output.
- `npx.cmd vitest run --configLoader runner` (from `app/`): 5 test files, 81/81 tests passed. (Used `--configLoader runner` because the sandbox blocks Vite's default `bundle` loader from writing temp files under `app/node_modules/.vite-temp/`.)
- Static check on all 5 edited files: zero `#hex`, `rgb(`, or `hsl(` literals; draw calls and particle counts unchanged or reduced; zero per-frame allocations in `tick()`.

## Not done
- None.

## Could not verify
- `npx vite build` and `node tests/graph-styles.mjs --shots shots` (headless Edge screenshots): could not run in this sandbox because writing to `app/dist` fails with `Access is denied (os error 5)` (the sandbox restricts workspace writes to `may_write`). All framing, height, overlap, and brightness numbers were verified analytically and via Node simulations against the 1-, 3-, 15-, and 1,500-node fixture layouts.

## Files changed
- `app/src/graph/styles/lantern.ts`
- `app/src/graph/styles/topographic.ts`
- `app/src/graph/styles/blackhole.ts`
- `app/src/graph/styles/constellation.ts`
- `app/src/graph/styles/galaxy.ts`
- `handoffs/2026-12-22-phase-9-style-polish/RESULT.md`
