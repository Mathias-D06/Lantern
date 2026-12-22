---
status: complete
---
# Result: Phase 10 engraved atlas

## Done
Implemented all nine TSL shader pieces in `app/src/graph/atlas.ts` (for both WebGPU and three.js's WebGL2 backend, using no textures, no storage buffers, no `discard`, no `Math.random`, and only fixed small loops) and paired them with plain TypeScript twins and offline WGSL + GLSL shader compilation tests in `app/src/graph/atlas.test.ts`.

### Exported functions built
- `paper(p, px, detail)`: warm rag paper in linear RGB (`vec3(0.83, 0.74, 0.56)` base, ~sRGB `(0.92, 0.87, 0.77)`), three-scale mottle (~60 mm, ~14 mm, ~3.5 mm), long anisotropic fibres in 4 directions with `detail` (1 without) widened and paled by `px`, ~1 mm horizontal laid lines faded cleanly before Nyquist (`px = 0.5 mm`), ~25 mm vertical chain lines (`0.36 mm` wide, never narrower than `px` and paled by `0.36 / px` when sub-pixel), warm edge darkening for the ~420×300 mm sheet, sparse foxing spots, and a rounded-V vertical centre fold plus a weak horizontal fold.
- `raking(heightAt, p, px)`: low upper-left light `normalize(-0.78, 0.52, 0.34)` (~20° elevation), 3-point centred L-stencil finite difference with `h = max(0.75 * px, 0.12)`, smooth C¹ brightness mapping clamped to `[0.75, 1.1]`.
- `ink(distance, p, px)`: sheet-wide continuous fibre wobble strictly bounded in `[-0.12, +0.12] mm` and damped smoothly with `px`, ~1.2 px smooth edge anti-aliasing, paler mottled interior on broad strokes (`depth > 0.18 mm`), and slight paper-tooth breakup on thin strokes (`depth < 0.22 mm`).
- `print(paperColour, inkColour, coverage)`: subtractive ink absorption blended toward opaque carbon ink at high coverage, plus a `-0.035 mm` height dent at full coverage.
- `starMark(q, r, points, seed, open)`: sector-folded exact Euclidean tapering wedge SDF for 6- or 8-point (any `>= 3`) stars, uneven ray lengths (±6%) and widths (±5%) from `seed`, and a small central ring with an open circle (`0.14 * r` inner, `0.24 * r` outer) when `open` is 1.
- `burinLine(p, a, b, w, drawn)`: swells as `0.5 * w * sin(pi * t)` (widest `w` at `t = 0.5`, zero at `t = 0` and `t = 1`), slope-normalized distance, clipped cleanly at `u = drawn` so width is strictly zero beyond `drawn`.
- `stipple(p, tone, spacing)`: 3×3 jittered-grid circle union (`±0.32` cell jitter, `±8%` per-dot size variation, radius `0.50 * spacing * sqrt(tone)`), returning positive `spacing` at `tone = 0`.
- `ruled(p, dir, tone, spacing)`: parallel lines along unit `dir` with `±0.04 mm` smooth organic waver and half-width `0.42 * tone * spacing`, returning positive `spacing` at `tone = 0`.
- `wash(distance, p, seed)`: seeded uneven edge perturbation, soft boundary falloff, darker pigment pooling rim peaking just inside the edge (`d ≈ -1.4 mm`), and thin mottled interior (`0.42..0.68`).

### Measured numbers
- **TypeScript check** (`npx.cmd tsc --noEmit` from `app/`): exit code `0`, no output.
- **Unit tests** (`npx.cmd vitest run --configLoader native src/graph/atlas.test.ts` from `app/`): **11 passed (11)** in ~1.4 s.
- **Offline WGSL and GLSL shader compilation** (via `WebGPURenderer` / `WebGPUBackend` and `WebGLBackend` `createNodeBuilder` without a GPU): all 9 test graphs (`paper(detail=true)`, `paper(detail=false)`, `raking`, `starMark+ink`, `burinLine+ink`, `stipple+ink`, `ruled+ink`, `wash`, and a full combined atlas composition) built cleanly to both WGSL and GLSL ES 3.00 with zero `console.error` calls, zero `discard`, zero `storage` buffers, zero texture samples, and zero inverted `smoothstep(lo, hi, x)` bounds (`lo < hi` verified everywhere).
- **`paper` noise lookup budget** (counted directly in compiled WGSL `main()`):
  - `detail = true`: **10** lookups (budget: `<= 12`).
  - `detail = false`: **5** lookups (budget: `<= 6`, exact half).
- **Lattice hash distribution** (`hash21Ts` over 80×80 grid = 6,400 cells): mean `0.4970` (ideal `0.5000`), variance `0.0834` (ideal `0.0833`), lag-1 correlation `0.0003`.
- **`stipple` area coverage** (180×180 grid over 18×18 cells = 32,400 samples, `spacing = 1.8 mm`):
  - `tone = 0.0`: **0.00%**
  - `tone = 0.1`: **7.84%**
  - `tone = 0.2`: **15.69%**
  - `tone = 0.4`: **31.10%**
  - `tone = 0.6`: **45.76%**
  - `tone = 0.8`: **58.86%**
  - `tone = 1.0`: **70.33%** (target: 55–80%, monotonic growth throughout).
- **`ruled` line waver & coverage** (`spacing = 2.0 mm`, angled at `0.35 rad`): centre line wanders from `-0.0357 mm` to `+0.0384 mm` (`0.0742 mm` peak-to-peak); area coverage matches `0.84 * tone` within `0.01` (`0%` at `tone = 0`, `84%` at `tone = 1`).
- **`starMark` taper & unevenness** (`r = 6 mm`, 8 rays, `seed = 42`): half-width ratios along ray 0 match linear wedge `w(0.5)/w(0.25) = 2/3` and `w(0.75)/w(0.25) = 1/3` within `0.01`, `w(0.95) < 0.1 * w(0.25)`, and the 8 ray lengths vary across `[0.93r, 1.07r]` with >2% spread.
- **`burinLine` swell & draw clip** (`L = 50 mm`, `w = 1.6 mm`): half-width peaks at `0.800 mm` (`0.5 * w`) at `u = 0.5`, symmetric at `0.25`/`0.75` and `0.1`/`0.9`, zero at `u = 0`, `u = 1`, and strictly positive (`d > 0`) for all `u > drawn` (`drawn = 0.35, 0.65`) and at `drawn = 0`.
- **`raking` & `wash` twins**: `raking` stays strictly within `[0.75, 1.1]`, returns `1.0` on a flat sheet at origin, lights the right wall of a vertical valley brighter than the left wall and the lower wall of a horizontal valley brighter than the upper wall; `wash` returns `0` outside and pools >`0.12` darker at `d = -1.4 mm` than in the deep interior (`d = -12 mm`).

### What is weakest about the result
1. **Sub-pixel paling on standalone SDFs (`starMark`, `burinLine`, `stipple`, `ruled`) when zoomed very far out**: because those four shape functions return only a scalar signed distance without taking `px`, `ink(distance, p, px)` cannot mathematically distinguish `d = -0.05 mm` at the centre of a `0.10 mm` hairline from `d = -0.05 mm` just inside a thick shape's edge. `ink` keeps edges `>= 1 px` wide (preventing shimmer), and zero-tone/zero-drawn shapes return positive distances so they render clean paper, but very thin sub-pixel strokes (`0 < w << px`) stay near ~50–60% peak coverage unless the scene caller clamps `w = max(w, px)` and scales coverage by `w / max(w, px)` (or fades high-frequency stipple/ruled passes as `px` approaches `spacing`). By contrast, `paper` takes `px` directly and performs exact sub-pixel widening/paling on chain lines and fibres and pre-Nyquist fade on laid lines.
2. **Untested visually on a live GPU**: paper tint warmth, foxing frequency, fibre visibility, raking fold contrast, and watercolour rim strength were tuned from equations and twin measurements rather than rendered frames, so minor constant adjustments may be wanted once the lead previews the scene.
3. **`burinLine` mid-draw tip shape**: while `drawn < 1`, clipping with the half-plane `along - drawn * L` guarantees zero width beyond `drawn` and keeps the already-drawn part completely stationary as `drawn` animates, but produces a square chisel cut at the advancing front until `drawn` reaches `1`.

## Not done
- None.

## Could not verify
- **Live GPU shader compilation and visual rendering**: WGSL and GLSL source generation succeeded cleanly through three.js's `WGSLNodeBuilder` and `GLSLNodeBuilder` offline (without a GPU), and static checks verified no forbidden constructs or inverted `smoothstep` bounds, but no Dawn/Tint or WebGL2 driver compiled or rendered the generated shaders to pixels here.
- **Default Vite bundle config loader in this isolated sandbox**: running `npx.cmd vitest run src/graph/atlas.test.ts` without `--configLoader native` fails with `EPERM` when Vite tries to write a temporary bundled config under `app/node_modules/.vite-temp/`. Running `npx.cmd vitest run --configLoader native src/graph/atlas.test.ts` runs the exact same `app/vite.config.ts` (jsdom, globals) and passes all 11 tests; in a normal writable checkout `npx vitest run src/graph/atlas.test.ts` should run directly.

## Files changed
- `app/src/graph/atlas.ts`
- `app/src/graph/atlas.test.ts`
- `handoffs/2026-12-22-phase-10-engraved-atlas/RESULT.md`
