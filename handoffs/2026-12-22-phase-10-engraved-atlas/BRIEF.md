---
from: lead
to: neon
status: open
isolate: true
base: 9423ac4
may_read: ["AGENTS.md", "docs/research/graph-realism.md", "app/src/graph/physics.ts", "app/src/graph/physics.test.ts", "app/src/graph/nodes.ts", "app/package.json", "app/tsconfig.json", "app/vite.config.ts"]
may_write: ["app/src/graph/atlas.ts", "app/src/graph/atlas.test.ts", "handoffs/2026-12-22-phase-10-engraved-atlas/RESULT.md"]
tools_assumed: ["PowerShell 5.1", "node and the copied app/node_modules"]
---
# Phase 10 engraved atlas

## Goal
In light mode, Lantern's Constellation style becomes a page of an engraved star atlas from about 1600: printed in ink on
old paper, lit from the side. Write the shader pieces for paper and ink. The lead builds the scene from them.

## Inputs
1. `AGENTS.md`, then "Constellation" in `docs/research/graph-realism.md`, the bullet "Atlas".
2. `app/src/graph/nodes.ts`: how shader pieces are written here, in TSL (three.js's shader language), with `N` for nodes.
   Your file may import `N` and `TSL` from it, and everything else from `three/tsl`.
3. `app/node_modules/three/src/nodes/` and `app/node_modules/three/src/Three.TSL.js`, version 0.188, for what TSL
   functions exist and what arguments they take.

## What to build
`app/src/graph/atlas.ts`. All functions take and return TSL nodes. Positions `p` are `vec2` in millimetres on the sheet,
which is about 420 by 300 and centred on 0. `px` is a node: how many millimetres one screen pixel covers. **Every line and
dot is anti-aliased by it:** never narrower than one pixel, but paler instead, so nothing shimmers when the camera is far
away.

```ts
/** The sheet: colour (linear RGB) and height in mm. Warm rag paper: a slight mottle at three sizes, long fibres in all
 *  directions, faint chain and laid lines from the mould (about 25 mm and 1 mm apart), a few brown spots, darker towards
 *  the edges, one vertical fold down the middle and one weak horizontal one. */
export function paper(p: N, px: N, detail: boolean): { colour: N; height: N };
/** The light falls low from the upper left. Takes height as a function so that it can take differences: returns
 *  brightness, about 0.75 to 1.1. */
export function raking(heightAt: (p: N) => N, p: N, px: N): N;
/** Ink on paper: a signed distance to the stroke's edge in mm (negative inside) becomes coverage 0..1. Edges wobble
 *  along the fibres by up to 0.12 mm, the middle of a broad stroke is a little paler and mottled, thin strokes break up
 *  slightly. */
export function ink(distance: N, p: N, px: N): N;
/** The printed page's colour; ink also presses a very slight dent into the paper (returned as a height to add). */
export function print(paperColour: N, inkColour: N, coverage: N): { colour: N; dent: N };

/** Signed distance to an engraved star: `points` rays (6 or 8, a node), each a thin wedge that tapers to nothing, uneven
 *  by a few percent from the seed; a small open circle in the middle when `open` is 1. `q` is relative to the star's
 *  middle, `r` its radius in mm. */
export function starMark(q: N, r: N, points: N, seed: N, open: N): N;
/** Signed distance to a line from a to b that swells in the middle and tapers at both ends like a burin's cut; `w` its
 *  greatest width in mm; `drawn` 0..1 how much of it has been drawn so far, from a. */
export function burinLine(p: N, a: N, b: N, w: N, drawn: N): N;
/** Stippling: dots on a jittered grid whose size follows `tone` 0..1. Returns a signed distance. For the Milky Way. */
export function stipple(p: N, tone: N, spacing: N): N;
/** Ruled sky: parallel lines along direction `dir` (unit vec2), `spacing` mm apart, whose width follows `tone` 0..1 and
 *  which waver by a few hundredths of a mm. Signed distance. */
export function ruled(p: N, dir: N, tone: N, spacing: N): N;
/** Thin watercolour laid by hand: a soft, uneven edge that pools darker just inside it. `distance` to the area's outline
 *  in mm (negative inside). Returns 0..1 strength. */
export function wash(distance: N, p: N, seed: N): N;
```

- It must compile for WebGPU **and** for three.js's WebGL2 backend: no storage buffers, no textures of your own, no
  `discard`; loops only with a fixed small count.
- Cost: `paper` at most about 12 noise lookups with `detail`, half of that without.
- The wobble in `ink` must be continuous along a stroke: use the same noise field over the whole sheet.

## Tests to write
Shaders can't run in the test environment, so:
- Write the distance shapes (`starMark`, `burinLine`, `stipple`, `ruled`) so that their maths can be read next to a plain
  TypeScript twin in the **test file**, and test the twin: the distance is negative inside and positive outside at
  hand-picked points, a burin line is widest in the middle and has zero width at its ends and beyond `drawn`, star rays
  taper, stipple dots cover a share of the area that grows steadily with tone (0 at 0, 55 to 80 % at 1).
- Every exported function returns nodes without throwing when called with `vec2(...)`, `float(...)` and `uniform(...)`
  arguments. If you find a way to run three.js's WGSL and GLSL node builders without a GPU, build every function with
  both; if not, say so under "Could not verify".

## Rules
- Write it yourself from the description and the equations. Copy no code from the web or from memory of a published
  implementation, whatever its licence.
- No new dependencies, no other files, no change to existing files.
- TypeScript in the style of `app/src/graph/physics.ts`: short functions, plain names, comments that say why. No `any`, except through the exported `N`.
- Same input, same output, to the last bit: use a small seeded generator inside the module, never `Math.random`.
- Tests check behaviour against an independent calculation where the brief names one, not against your own output.

## Done when
Run these from `app/`:
- `npx tsc --noEmit` prints nothing.
- `npx vitest run src/graph/atlas.test.ts` passes.

- RESULT.md gives the measured numbers for each point above, and says what is weakest about the result.

## Do not
- Edit anything outside may_write, including this brief.
- Run git commands that change the repository, or `npm install`.

## Notes on your tools
- Write `handoffs/2026-12-22-phase-10-engraved-atlas/RESULT.md` first, as a stub, and fill it in as you go. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`.
- Your shell is PowerShell 5.1, and the sandbox has no network. `python` and `py` are aliases that fail there; if you
  need Python, name `C:\Users\mathi\AppData\Local\Python\bin\python.exe`.
- `app/node_modules/` is a copy made for you; use it, don't change it. The files you create don't exist yet.
- You can't take screenshots here. The lead judges every picture.
