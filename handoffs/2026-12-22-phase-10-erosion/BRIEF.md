---
from: lead
to: neon
status: open
isolate: true
base: 586adba
may_read: ["AGENTS.md", "docs/research/graph-realism.md", "app/src/graph/physics.ts", "app/src/graph/physics.test.ts", "app/src/graph/nodes.ts", "app/package.json", "app/tsconfig.json", "app/vite.config.ts"]
may_write: ["app/src/graph/erosion.ts", "app/src/graph/erosion.test.ts", "handoffs/2026-12-22-phase-10-erosion/RESULT.md"]
tools_assumed: ["PowerShell 5.1", "node and the copied app/node_modules"]
---
# Phase 10 erosion

## Goal
Lantern's Topographic style draws an archipelago from the air; each page of a wiki stands on the land, and its height
ranks it. The land is a smooth blurred hill map today and looks like it. Write the solver that carves ridges, gullies
and beaches into it, without changing how high any page stands.

## Inputs
1. `AGENTS.md`, then "Topographic" in `docs/research/graph-realism.md`: what real islands look like.
2. `app/src/graph/physics.ts` and its test: the code style to match.

## What to build
`app/src/graph/erosion.ts`, pure TypeScript: no DOM, no three.js. It will run in a web worker.

```ts
export interface Land {
  size: number;            // cells per side, 128 to 768
  height: Float32Array;    // size * size, row by row, 0 = deep sea, 1 = the highest peak
  sea: number;             // sea level in the same units, about 0.14
  /** Where the pages stand, in cells (fractions allowed), 1 to 1,500 of them. */
  pages: { x: number; y: number }[];
  seed: number;
  /** 0 to 1: how much carving. */
  strength: number;
}
export interface Eroded {
  height: Float32Array;    // the carved land
  /** 0 to 1: how much water ran through each cell. Gullies and stream beds are near 1, ridges near 0. */
  flow: Float32Array;
  /** 0 to 1: loose material that settled here. Beaches, fans at the foot of a gully. */
  silt: Float32Array;
}
export function erode(land: Land): Eroded;
export function heightAt(height: Float32Array, size: number, x: number, y: number): number; // bilinear
```

1. **Before carving,** break up the smooth hills with a little seeded ridged noise, stronger on high ground and zero
   in deep water, so that water has something to follow. Coastlines should become ragged, with small coves.
2. **Carve** with droplets that run downhill: each has a direction with some inertia, a speed, a load; it picks up where
   it's fast and steep, and drops its load where it slows. Spread pick-up over a small brush so there are no one-cell
   pits. Below sea level a droplet slows and drops its load within a few cells: that makes the beach and the shelf.
3. **Then a few passes of slumping:** slopes steeper than a limit slide, so nothing is a spike.
4. **Pages are pinned.** After carving, `heightAt` at every page must equal the input's `heightAt` there within 0.002,
   by adding a smooth correction round it, not a pillar or a pit: the correction fades over a radius that depends on
   the distance to the nearest other pages. Pages can be one cell apart, and pages with equal position can exist. A page
   that was above the sea stays above it.
5. The outer 6 % of the map must fade to the input's own values, so the sea stays flat at the edge.

## Tests to write
- Same seed, same bits; another seed, another land.
- All pages keep their height within 0.002, and any two pages whose heights differ by more than 0.004 keep their order.
  Check with 1, 3, 15 and 1,500 pages (make the hills in the test: one Gaussian bump per page with random weights, then
  normalise to 1).
- No NaN, nothing below -0.05 or above 1.02.
- It really carves: on the 15-page map at 384, the mean absolute Laplacian on land is at least 4 times the input's; and
  among land cells, those in the top 5 % by `flow` are lower than the mean of the ring of cells 4 away in at least 70 %
  of cases.
- No spikes: no land cell is higher than all 8 neighbours by more than 0.03.

## Rules
- Write it yourself from the description and the equations. Copy no code from the web or from memory of a published
  implementation, whatever its licence.
- No new dependencies, no other files, no change to existing files.
- TypeScript in the style of `app/src/graph/physics.ts`: short functions, plain names, comments that say why. No `any`.
- Same input, same output, to the last bit: use a small seeded generator inside the module, never `Math.random`.
- Tests check behaviour against an independent calculation where the brief names one, not against your own output.

## Done when
Run these from `app/`:
- `npx tsc --noEmit` prints nothing.
- `npx vitest run src/graph/erosion.test.ts` passes.
- `erode` takes at most 1.5 s for size 512 and 0.35 s for size 256 on this machine (time it in the test and print it;
  fail only at 3 times that).
- RESULT.md gives the measured numbers for each point above, and says what is weakest about the result.

## Do not
- Edit anything outside may_write, including this brief.
- Run git commands that change the repository, or `npm install`.

## Notes on your tools
- Write `handoffs/2026-12-22-phase-10-erosion/RESULT.md` first, as a stub, and fill it in as you go. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`.
- Your shell is PowerShell 5.1, and the sandbox has no network. `python` and `py` are aliases that fail there; if you
  need Python, name `C:\Users\mathi\AppData\Local\Python\bin\python.exe`.
- `app/node_modules/` is a copy made for you; use it, don't change it. The files you create don't exist yet.
- You can't take screenshots here. The lead judges every picture.
