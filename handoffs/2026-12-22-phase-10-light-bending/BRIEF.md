---
from: lead
to: neon
status: open
isolate: true
base: 586adba
may_read: ["AGENTS.md", "docs/research/graph-realism.md", "app/src/graph/physics.ts", "app/src/graph/physics.test.ts", "app/src/graph/nodes.ts", "app/package.json", "app/tsconfig.json", "app/vite.config.ts"]
may_write: ["app/src/graph/bend.ts", "app/src/graph/bend.test.ts", "handoffs/2026-12-22-phase-10-light-bending/RESULT.md"]
tools_assumed: ["PowerShell 5.1", "node and the copied app/node_modules"]
---
# Phase 10 light bending

## Goal
Lantern's Black hole style must show light bent round a non-rotating black hole, at the same cost for every pixel. Write
the module that works the bending out once, into two small tables, and the same lookups in plain TypeScript, so that
clicks and labels land on what the shader draws. The lead writes the shader from your lookups.

## Inputs
1. `AGENTS.md`, then "Black hole" in `docs/research/graph-realism.md`.
2. `app/src/graph/physics.ts` and its test: the code style to match.

## The physics
Units: the horizon's radius is 1. With `u = 1 / r`, `phi` the angle swept round the hole and `b` the impact parameter, a
light ray obeys `(du/dphi)^2 = e - u^2 + u^3`, with `e = 1 / b^2`. A ray from far away with `e < 4/27` turns round at the
smallest positive root `u` of the right-hand side and leaves again; with `e > 4/27` it falls in. For a camera at `r0`
whose ray makes the angle `delta` with the direction to the hole, `b = r0 * sin(delta) / sqrt(1 - 1 / r0)`. Paths are the
same in both directions.

Let `Phi(e, u)` be the angle swept from infinitely far away to `u` on the way in, `Turn(e)` the angle swept up to the
turning point, and `U(e, phi)` the inverse radius after sweeping `phi` from infinity (going in, round and, for
`e < 4/27`, out again; symmetric about `Turn(e)`). Then a camera ray that starts inwards is at `U(e, Phi(e, u0) + psi)`
after sweeping `psi`, and one that starts outwards is at `U(e, Phi(e, u0) - psi)`, gone once that argument reaches 0.

## What to build
`app/src/graph/bend.ts`, pure TypeScript.

```ts
export interface Bend {
  /** Phi, `eSize` wide and `uSize` high; and U, `eSize` wide and `phiSize` high. Row by row. */
  swept: Float32Array; radius: Float32Array;
  /** Turn(e) for e below 4/27, `eSize` wide, on the same e axis (repeat the last value above it). */
  turn: Float32Array;
  eSize: number; uSize: number; phiSize: number;
}
export function buildBend(): Bend;
/** Where a value sits on a table's axis, 0..1. Only + - * / sqrt log min max abs sign and constants, so it can be
 *  written in a shader as it stands. */
export function eAxis(e: number): number;
export function uAxis(e: number, u: number): number;
export function phiAxis(phi: number): number;      // must reach at least 3 pi
/** Bilinear, clamped at the edges, texel centres at (i + 0.5) / size: exactly what a GPU's linear filter returns. */
export function look(table: Float32Array, w: number, h: number, x: number, y: number): number;

export interface Ray {
  e: number; inward: boolean; phi0: number; falls: boolean;
  /** Angle swept when it's infinitely far away; Infinity if it falls in. */
  end: number;
}
/** The camera ray at r0 (1.5 < r0 < 1000) whose angle with the direction to the hole is delta, 0..pi. */
export function ray(t: Bend, r0: number, delta: number): Ray;
/** 1 / r once the ray has swept psi; 0 when it's gone, 1 when it has fallen in. */
export function along(t: Bend, r: Ray, psi: number): number;
/** The delta at which a camera at r0 sees a point at r1 (1.2 < r1 < 1000), when the angle between them as seen from the
 *  hole is psi, 0..pi: its main image. */
export function aim(t: Bend, r0: number, r1: number, psi: number): number;
```

- **Everything after `buildBend` reads only the tables**, never the equation, so that the CPU and the shader agree.
- **Axes are the hard part.** `Phi` and `Turn` grow like a logarithm at `e = 4/27`, and `dPhi/du` is infinite at the
  turning point. Bend the axes so that linear filtering stays accurate there: many texels near the critical value on
  both sides, and a square root near the turning point. A texture is 32-bit float; keep both tables at most 512 x 512,
  smaller if the tests still pass.
- Integrate with a substitution that removes the singularity at the turning point, not with tiny steps.
- `aim`: a robust search (bisection) on `delta`. Say in a comment how you bracket it, for points in front of the hole,
  beside it and behind it, and for `psi` close to pi (a ring).

## Tests to write
Write an independent reference inside the test: step the second-order equation `u'' = 1.5 u^2 - u` with fourth-order
Runge-Kutta from the camera's own position and direction, step 1e-3 rad or finer.
- `along` against the reference for r0 in 6, 12, 30, 100, 40 values of delta over 0..pi, psi up to where the ray ends or
  2.5 pi: when 1/u is between 1.2 and 60, the relative error in r is under 1 %, except within 0.002 rad of the critical
  delta, where you report it instead.
- Which rays fall in agrees with `b < sqrt(27) / 2` for rays that start inwards.
- Far-off rays: the total bending tends to `2 / b` (b = 200 within 2 %).
- **Round trip:** for r0 in 8, 15, 40, 120, r1 in 2, 4, 9, 30, 100, psi in 12 steps from 0.05 to 3.1:
  `along(ray(aim), psi)` gives r1 within 1 %, and the `delta` from `aim` differs from the reference's own (bisect the
  reference) by less than 0.0018 rad (that's 2 px at 1080 lines and 55 degrees).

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
- `npx vitest run src/graph/bend.test.ts` passes.
- `buildBend` takes under 150 ms; `aim` under 0.02 ms (1,500 pages are aimed every frame). Print both; fail only at
  3 times that.
- RESULT.md lists the axis formulas once, as plain maths.
- RESULT.md gives the measured numbers for each point above, and says what is weakest about the result.

## Do not
- Edit anything outside may_write, including this brief.
- Run git commands that change the repository, or `npm install`.

## Notes on your tools
- Write `handoffs/2026-12-22-phase-10-light-bending/RESULT.md` first, as a stub, and fill it in as you go. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`.
- Your shell is PowerShell 5.1, and the sandbox has no network. `python` and `py` are aliases that fail there; if you
  need Python, name `C:\Users\mathi\AppData\Local\Python\bin\python.exe`.
- `app/node_modules/` is a copy made for you; use it, don't change it. The files you create don't exist yet.
- You can't take screenshots here. The lead judges every picture.
