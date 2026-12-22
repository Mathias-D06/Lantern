---
status: complete
---
# Phase 10 erosion — Result

## Done
Implemented the deterministic Topographic erosion solver in `app/src/graph/erosion.ts` (pure TypeScript, no DOM or three.js, zero external dependencies, internal Mulberry32 PRNG) and its independent test suite in `app/src/graph/erosion.test.ts`.

### Solver overview (`app/src/graph/erosion.ts`)
1. **Seeded ridged noise (`applyRidgedNoise`):** 4-octave 2D gradient ridged noise (dropping octaves below 3-cell wavelength), zero in deep water (`h <= 0.5 * sea`), ramping across the shoreline for ragged coves and headlands, and growing stronger on high ground.
2. **Hydraulic droplet carving (`carveDroplets`):** Spawns droplets across land cells, integrates direction with scale-independent normalized-gradient inertia (`0.25`), carves with a two-stage smooth radial brush (broad radius `2.8` for the first 20 % of droplets on grids `> 192`, fine radius `2.2` thereafter) so no one-cell pits form, stops trapped reversing/uphill droplets cleanly, and below `sea` rapidly slows and drops sediment into shallow water to build beaches and shelves. Accumulates `flow` during the second half of droplets (ramped from spawn so ridges stay near 0 and gullies near 1) and `silt` from deposition and scree; both are normalized into `[0, 1]` with a scale-invariant `log1p` curve anchored at the 99th percentile.
3. **Thermal slumping (`slump`):** 6 conservative passes relaxing slopes steeper than `min(0.022, 7.5 / size)` per cell, contributing light scree to `silt`.
4. **Outer 6 % edge fade (`buildEdgeFade`):** Smoothstep mask blending `height` back to `land.height` (and `flow`/`silt` to `0`) over the outer 6 % margin so the sea stays flat at the boundary.
5. **Smooth page pinning (`buildPins`, `pinPages`):** Deduplicates equal page positions, derives each pin's raised-cosine radius from its nearest other page, applies Shepard / partition-of-unity passes (averaging rather than summing overlapping corrections so dense clusters lift smoothly together without double-counting or spikes), smoothly blends any colliding sub-cell cluster toward `land.height`, preserves dry status for pages above `sea`, and softens any residual local spike above `0.025`.

### Measured verification results
- **`npx.cmd tsc --noEmit`** (from `app/`): printed nothing, exit code `0`.
- **`npx.cmd vitest run --configLoader native --silent=false src/graph/erosion.test.ts`** (from `app/`): **11 / 11 tests passed** (6.48 s total).
  - **Determinism & seeds:** exact bit-for-bit equality (`Uint32Array` buffer comparison) for `height`, `flow`, `silt` on same seed; input `land.height` unchanged; different seed produces distinct land.
  - **Page height preservation & rank order** (Gaussian-bump archipelagos, normalised to 1; tolerance `<= 0.002`, rank order kept for all pairs differing by `> 0.004`, dry pages kept `> sea`):
    - 1 page (size 256): `maxErr = 0.000015`, `maxSpike = 0.00183`
    - 3 pages (size 256): `maxErr = 0.000231`, `maxSpike = 0.00393`
    - 15 pages (size 256): `maxErr = 0.000500`, `maxSpike = 0.00409`
    - 1,500 pages (size 384): `maxErr = 0.000798`, `maxSpike = 0.02342`
    - Edge cases verified: exact duplicate positions, 1-cell-apart pages, 0.5-cell-apart pages, barely-dry coastal page, pages inside the 6 % border margin and on the border, `strength = 0`, all-sea map, `size = 128`.
  - **Bounds & edge fade** (15-page map at size 384): no `NaN`; `height` in `[0.0000, 1.0117]` (within `[-0.05, 1.02]`); `flow` and `silt` strictly in `[0, 1]`; outer border matches input within `< 1e-6`, and a flat-plateau edge test confirms smooth fade across the outer 6 %.
  - **Carving & gullies** (15-page map at size 384):
    - Mean absolute 4-neighbour Laplacian on land: `6.21e-3` vs input `2.06e-4` (**30.11×**, requirement `>= 4×`).
    - Top 5 % land cells by `flow` lower than mean of ring 4 cells away: **80.5 %** (Euclidean ring `3.5 <= r <= 4.5`) and **81.2 %** (Chebyshev ring `max(|dx|,|dy|) === 4`), mean cut `-0.0124` (requirement `>= 70 %`).
    - `flow` distribution on land: median `0.090` (ridges/slopes near 0), top 5 % mean `0.824` (gullies near 1).
    - `silt` distribution: beach/shallow-shelf mean `0.292` vs high-ground (`h > 0.65`) mean `0.025`.
  - **No spikes:** max excess over all 8 neighbours on land is `0.00402` at 384 (15 pages) and `0.02342` at 384 (1,500 pages) — all `<= 0.03`.
  - **Timing** (after one 128×128 JIT warm-up):
    - `size = 256`: **108.3 ms** (target `<= 350 ms`, test fail threshold `1050 ms`).
    - `size = 512`: **720.6 ms** (target `<= 1500 ms`, test fail threshold `4500 ms`).

### What is weakest about the result
1. **Dense 1,500-page cores lose local erosion detail:** Where many pages sit within 1–3 cells of each other, Phase 2 of `pinPages` blends those tight patches back toward the smooth input height so all page heights and rank order stay within `0.002` without creating spikes. As a result, densely packed page clusters read smoother than sparse 1–15 page islands, with the sharpest gullies living on the surrounding flanks and coasts outside the dense core.
2. **Fixed cell-space brush radius across resolutions:** Using fixed cell radii (`2.8` / `2.2` cells) keeps `top 5 % flow < ring 4` high (~81 %) and prevents over-smoothing, but means gullies are proportionally narrower at `size = 512`–`768` than at `size = 128`–`256`.
3. **Unseen visually:** Ridge sharpness, coastal cove scale, and beach/shelf transitions have only been checked numerically; visual tuning against the Topographic shader and lighting still requires the lead's render check.

## Not done
- None.

## Could not verify
- **Default vitest config bundling (`--configLoader bundle`):** Running `npx.cmd vitest run src/graph/erosion.test.ts` without `--configLoader native` failed with `EPERM` opening `app/node_modules/.vite-temp/vite.config.ts.timestamp-*.mjs` because `app/node_modules` is read-only in this isolated sandbox, and `npx` (`.ps1`) is blocked by PowerShell execution policy (used `npx.cmd` instead). Passing `--configLoader native` loaded `app/vite.config.ts` cleanly and ran all 11 tests under `jsdom`.
- **Visual appearance / screenshots:** Not available in this environment.

## Files changed
- `app/src/graph/erosion.ts` (created)
- `app/src/graph/erosion.test.ts` (created)
- `handoffs/2026-12-22-phase-10-erosion/RESULT.md` (created and filled in)
