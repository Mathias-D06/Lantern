---
status: complete
---
# Phase 10 neuron shape — Result

## Done
- Implemented `app/src/graph/neuron.ts` (pure TypeScript, no DOM, no three.js, no new dependencies, no `any`, internal SplitMix32 seeded PRNG — never `Math.random`):
  - **Skeleton (`buildSkeleton`)**: identical across all details `0 | 1 | 2`. Generates 4–7 primary dendrites (one thickest/longest apical dendrite drawing the soma into a teardrop or pyramid, plus 3–6 basal dendrites from the base and lower sides). Each dendrite forks 2–4 times at 25°–60° into unequal children both thinner than the parent, wanders with correlated curvature, pulls gently away from the soma and neighbouring branches with a skin-clearance guard, and tapers from ~0.45 at the root (apical 0.45–0.51, basal 0.32–0.42) to ~0.03 at the tips with irregular varicosity swellings.
  - **Closed blended surface (`buildCage`, `subdivide`, `projectToLimit`, `finishMesh`)**: builds a closed, oriented 2-manifold quad cage from a 3×3×6 lumpy teardrop/pyramidal soma (centered at 0, normalized to limit mean radius 1), extruded 4-sided dendrite tubes, exact crotch-separated Y-fork junction boxes, and rounded tip caps. `detail 1` and `detail 2` run 1 and 2 typed-array Catmull-Clark subdivision passes respectively, followed by exact Catmull-Clark limit-surface projection across all details so all three LODs share the same smooth surface.
  - **Spines (`growSpines`)**: inhomogeneous Poisson thinning along post-fork branches with smoothly clustered rates in 0.5–3.0 per unit of length, lengths 0.08–0.25, head radii 0.02–0.05, ordered by weighted farthest-point sampling so any prefix gives a fair spatial and visual selection.
  - **`spineShape()`**: closed, outward-facing 112-triangle mushroom spine standing on `y = 0` with height `1`, flared base, narrow stalk, and bulbous round head.
- Implemented `app/src/graph/neuron.test.ts` testing seeds 1..24 across all three details against independent geometric checks (edge-pair manifoldness, single connected component, positive signed volume, triangle areas, outward unit normals, triangle/bounds/reach/soma limits, bit-exact determinism, normalized shape diversity, branch taper ratio, spine foot proximity and outward direction against detail 2, detail 0→2 outline match, `spineShape()`, and median timings).

### Measured numbers (seeds 1..24, details 0, 1, 2)
- **Typecheck**: `npx.cmd tsc --noEmit` from `app/` — printed nothing, exit code `0`.
- **Tests**: `npx.cmd vitest run --configLoader native --silent=false src/graph/neuron.test.ts` — **8 / 8 passed** (1 file).
- **Closed manifold & normals**:
  - `0` bad/unpaired edges across all 72 meshes (24 seeds × 3 details); `1` connected piece each; all signed volumes strictly positive.
  - Minimum triangle area: `1.35e-5` (no zero-area triangles).
  - Unit normal length error: `< 1e-4` everywhere.
  - Outward normal agreement with each triangle's geometric direction:
    - Detail 1 & 2: **100.00%** (all 3 corners of every triangle agree across all 24 seeds).
    - Detail 0: worst triangle-all-3-corners agreement **99.30%**, worst per-corner agreement **99.77%**, triangle average-normal agreement **100.00%**.
- **Triangle counts & bounds**:
  - Detail 0: `1,148` triangles (limit `<= 1,200`).
  - Detail 1: `8,528..8,624` triangles (limit `<= 9,000`).
  - Detail 2: `65,216..65,600` triangles (limit `<= 70,000`).
  - Max vertex reach from origin (detail 2): `8.14..8.79` (within `5..9`, all vertices `< 10`).
  - Soma mean radius (`along === 0`, detail 2): `0.93..0.99`, radius std `0.049..0.102`, `maxR/minR = 1.28..1.68` (lumpy teardrop/pyramid, never spherical).
  - Zero `NaN` or non-finite values in any output array.
- **Determinism & variety**: identical bit-for-bit arrays for repeated calls with the same seed; normalized vertex-cloud distance between consecutive seeds exceeds `0.08`.
- **Branch taper (`branch` attribute)**: worst ratio of mean thickness at `along > 0.8` to mean thickness at `0.02 < along < 0.2` is **`0.136`** (requirement `< 0.25`).
- **Spines**:
  - Count: `82..157` per cell across seeds 1..24 (`62..190` in a 0..100 stress check; target `60..400`).
  - Worst spine foot distance to nearest detail 2 vertex: **`0.0586`** (requirement `<= 0.08`).
  - Worst dot product of spine direction with nearest detail 2 outward normal: **`0.887`** (all point cleanly outward away from the branch).
  - First 25% prefix covers `>= 4` spatial octants on every seed.
- **Detail 0 outline**:
  - Worst fraction of detail 0 vertices within `0.35` of a detail 2 vertex: **`100.00%`** (requirement `>= 95%`).
  - Minimum detail 0 / detail 2 reach ratio: **`0.970`** (<= 3.0% tip shortening; requirement `<= 15%`).
- **`spineShape()`**: `112` triangles (`<= 120`), closed single-piece manifold, positive volume, `100%` corner normal agreement, `y` strictly `0..1`, stalk radius `0.075` vs head radius `0.275`.
- **Speed (median over 24 seeds)**:
  - Detail 0: **`1.36 ms`** (target `< 15 ms`, fail `>= 45 ms`).
  - Detail 1: **`1.87 ms`** (target `< 40 ms`, fail `>= 120 ms`).
  - Detail 2: **`6.96 ms`** (target `< 200 ms`, fail `>= 600 ms`).

### What is weakest about the result
1. **Unseen visuals**: No screenshots could be rendered in this environment; soma teardrop/pyramid silhouette, fork webbing, and varicosity subtlety have only been verified numerically and should be judged visually by the lead.
2. **Coarse 4-sided cross-sections at `detail 0`**: To keep all main branches under 1,200 triangles without breaking thin tips into beads, `detail 0` uses the un-subdivided 4-sided cage (projected onto the limit surface). Up close it would read as diamond-sectioned tubes, and ~0.2–0.7% of sharp fork/root triangles have one corner normal slightly past 90° from a neighbouring face (though triangle-average normals agree 100% and detail 1/2 are 100% smooth).
3. **Quantized soma root slots**: Primary dendrite roots attach to mutually vertex-disjoint quads on a 3×3×6 cube (apical on `+Y`, basals on `-Y` and side faces) before root tilting, flaring, and 3D cell rotation. The organic flares disguise the underlying cube topology, but basal root spacing is still subtly guided by those 8 candidate slots rather than completely arbitrary continuous directions.
4. **Spine count sits in the lower-middle of `60..400`**: Seeds 1..24 produce `82..157` spines (seeds 0..100 produce `62..190`). None reach 250–400 because post-fork arbor length is ~50–85 units and local density is capped at `3.0`/unit. Also, spine feet sit on the analytical centerline radius `r(s)` rather than ray-cast onto the subdivided limit mesh, leaving a small radial offset (up to ~0.015 on the thickest post-fork trunks, well inside the 0.08 tolerance).

## Not done
- None.

## Could not verify
- **Visual appearance / screenshots**: No browser or renderer is available in this isolated handoff.
- **Plain `npx vitest run` without `--configLoader native`**: In this isolated PowerShell sandbox, `npx.ps1` is blocked by execution policy (used `npx.cmd`), and Vite's default bundled config loader fails with `EPERM` trying to write to `app/node_modules/.vite-temp/`. Running `npx.cmd vitest run --configLoader native src/graph/neuron.test.ts` loads `app/vite.config.ts` directly and passes all tests without modifying `node_modules`.

## Files changed
- `app/src/graph/neuron.ts`
- `app/src/graph/neuron.test.ts`
- `handoffs/2026-12-22-phase-10-neuron-shape/RESULT.md`
