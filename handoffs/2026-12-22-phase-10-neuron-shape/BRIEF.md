---
from: lead
to: neon
status: open
isolate: true
base: 586adba
may_read: ["AGENTS.md", "docs/research/graph-realism.md", "app/src/graph/physics.ts", "app/src/graph/physics.test.ts", "app/src/graph/nodes.ts", "app/package.json", "app/tsconfig.json", "app/vite.config.ts"]
may_write: ["app/src/graph/neuron.ts", "app/src/graph/neuron.test.ts", "handoffs/2026-12-22-phase-10-neuron-shape/RESULT.md"]
tools_assumed: ["PowerShell 5.1", "node and the copied app/node_modules"]
---
# Phase 10 neuron shape

## Goal
Lantern's Neural style draws each wiki page as a nerve cell, seen as if in a scientific film. Today it's a ball. Write the
generator for the cell's shape: a drawn-out body that runs into thick dendrites without a seam, forking and tapering
branches, and the spines along them.

## Inputs
1. `AGENTS.md`, then "Neural" in `docs/research/graph-realism.md`: what real cells look like, and the fakes to avoid.
2. `app/src/graph/physics.ts` and its test: the code style to match.

## What to build
`app/src/graph/neuron.ts`, pure TypeScript: no DOM, no three.js (the lead puts the arrays in a geometry).

```ts
export interface Neuron {
  position: Float32Array;  // xyz; the body's middle at 0, its mean radius 1; branches reach 5 to 9
  normal: Float32Array;    // unit length, pointing out
  /** Three per vertex: how far out along its branch, 0 on the body to 1 at the tip; the branch's thickness there; a
   *  random number per branch, 0..1. */
  branch: Float32Array;
  index: Uint32Array;
  /** Eight per spine: foot xyz, direction xyz (unit), length, head radius. In order of importance, so that a prefix is a
   *  fair selection. */
  spines: Float32Array;
}
/** detail 0: far away, at most 1,200 triangles. 1: at most 9,000. 2: a close-up, at most 70,000. */
export function growNeuron(seed: number, detail: 0 | 1 | 2): Neuron;
/** One spine standing on y = 0: a thin stalk with a small round head, height 1; at most 120 triangles. The lead draws it
 *  once per spine. */
export function spineShape(): { position: Float32Array; normal: Float32Array; index: Uint32Array };
```

1. **Skeleton first,** from the seed alone, the same for every detail: 4 to 7 dendrites. One is the thickest and longest
   and draws the body out into a teardrop or a pyramid; the rest leave mostly from the other side and the base. Each
   forks 2 to 4 times, at 25 to 60 degrees, the two children unequal and both thinner than the parent. Branches wander:
   they bend a little at every step, with a slight pull away from the body and from each other. Radius falls from about
   0.45 at the root to 0.03 at the tips, with small irregular swellings.
2. **One smooth closed surface.** Body, roots and forks blend into each other; there's no visible line where a branch
   starts and no branch poking through another's skin. Suggested: a distance field of rounded cones joined with a smooth
   minimum, turned into triangles by a surface-net pass that only visits cells near the skeleton, with cells small enough
   for the local thickness; or swept tubes welded into a blended body. Your choice, as long as the tests hold. Thin tips
   must not break into beads.
3. The body itself is slightly lumpy, never a ball or an ellipsoid.
4. **Spines** sit on branches past the first fork, uneven in number (0.5 to 3 per unit of length), lengths 0.08 to 0.25,
   heads 0.02 to 0.05. About 60 to 400 per cell.
5. Detail 0 keeps the outline: the same main branches at the same places, only simpler. Tips may be cut shorter than in
   detail 2, by at most 15 %.

## Tests to write
For seeds 1 to 24, at each detail:
- Closed: every edge belongs to exactly two triangles, in opposite directions; one connected piece; no triangle with
  zero area.
- Normals are unit length and point out (compare with each triangle's own direction: at least 99 % agree).
- Within the triangle limits; all vertices within 10 of the middle; no NaN.
- Same seed, same arrays; two seeds differ in shape, not only in size.
- `branch`: the mean thickness of vertices with "along" above 0.8 is under a quarter of that of vertices between 0.02
  and 0.2.
- Each spine's foot is within 0.08 of the detail 2 surface's nearest vertex, and its direction points away from the
  branch.
- Outline: at least 95 % of detail 0's vertices lie within 0.35 of a detail 2 vertex.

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
- `npx vitest run src/graph/neuron.test.ts` passes.
- `growNeuron(seed, 2)` takes under 200 ms, detail 1 under 40 ms, detail 0 under 15 ms (the median over the 24 seeds;
  print them, fail only at 3 times that).
- RESULT.md gives the measured numbers for each point above, and says what is weakest about the result.

## Do not
- Edit anything outside may_write, including this brief.
- Run git commands that change the repository, or `npm install`.

## Notes on your tools
- Write `handoffs/2026-12-22-phase-10-neuron-shape/RESULT.md` first, as a stub, and fill it in as you go. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`.
- Your shell is PowerShell 5.1, and the sandbox has no network. `python` and `py` are aliases that fail there; if you
  need Python, name `C:\Users\mathi\AppData\Local\Python\bin\python.exe`.
- `app/node_modules/` is a copy made for you; use it, don't change it. The files you create don't exist yet.
- You can't take screenshots here. The lead judges every picture.
