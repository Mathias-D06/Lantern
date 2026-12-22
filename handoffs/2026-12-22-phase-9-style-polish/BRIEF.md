---
from: lead
to: neon
status: reviewed
isolate: true
base: a1bf723
may_read: ["AGENTS.md", "docs/plans/phase-9.md", "app/src/graph/", "app/src/theme.ts", "app/src/vault.ts", "app/src/themes/tokens.css", "app/fixtures/", "app/tests/graph-styles.mjs", "app/package.json", "app/tsconfig.json", "app/vite.config.ts", "handoffs/2026-12-22-phase-9-style-polish/before.png"]
may_write: ["app/src/graph/styles/lantern.ts", "app/src/graph/styles/topographic.ts", "app/src/graph/styles/galaxy.ts", "app/src/graph/styles/blackhole.ts", "app/src/graph/styles/constellation.ts", "handoffs/2026-12-22-phase-9-style-polish/RESULT.md"]
tools_assumed: ["PowerShell 5.1", "node and the copied app/node_modules"]
---
# Phase 9 style polish

## Goal
Lantern's graph view has seven drawing styles, each one module on the same base class (`app/src/graph/three-style.ts`). Five of them still have weak spots when you look at them. Fix those spots inside the style files, without changing how the styles are driven. The graph can be tiny (the user's real one has 3 pages today) or large (1,500), so every fix has to hold at 3, 15 and 1,500 pages, in dark and in light mode.

## Inputs
1. `AGENTS.md`, then "Behaviour" in `docs/plans/phase-9.md`.
2. `app/src/graph/types.ts` and `app/src/graph/three-style.ts`: the contract and the base class. Read-only for you.
3. `app/src/graph/points.ts`, `app/src/graph/tokens.ts`, `app/src/graph/layout.ts`: helpers. Read-only.
4. The five style files you may write.
5. `handoffs/2026-12-22-phase-9-style-polish/before.png`: a contact sheet of how they look now (invented fixture pages). Each picture is labelled `<style>-<pages>` or `theme-<theme>-<mode>-<style>`. Open it as an image.
6. `app/fixtures/vault/graph/graph.json` (15 pages) and `app/fixtures/graphs/graph-medium.json` (1,500 pages), if you want real numbers for positions and sizes.

## What to fix, most important first
1. **Lantern festival, framing.** At 15 pages the left cluster is cut off by the edge of the window. `cameraHome()` guesses from `extent`. Make it frame every lantern, with its own radius (`nodeRadius(i)`) and depth taken into account, at any window shape (`this.camera.aspect`), with a small margin.
2. **Lantern festival, 1,500 pages.** The halos and bloom add up to white and flat yellow, so clusters can't be told apart. Keep the glow, but let each cluster keep its own hue: fewer or dimmer overlapping halos as the graph grows, less candle colour mixed into the halo, lower bloom. The lantern shapes should be visible at the home camera.
3. **Topographic, the sea.** The blue shelf round the islands ends in straight, square edges (the Gaussian blur stops at 3 sigma, and the fog cuts at the plane's edge; in light mode the whole plane shows as a tinted square). Make the shelf fade smoothly to exactly the background colour, with no visible square at any size or in either mode.
4. **Topographic, 3 and 15 pages.** The islands' tops are flat grey plates. Give small graphs a little more relief so a well-linked page stands higher than a weakly linked one, without the thin spikes an earlier version had.
5. **Black hole, 1,500 pages.** The notes nearest the disc drown in its glare. Tone down the disc and bloom, or the stars' overlap, until single notes can be told apart, and keep the disc, the ring and the black centre recognisable.
6. **Constellation, 1,500 pages.** The chart uses about two thirds of the window, because the outer ring is drawn at a radius based on the box's diagonal. Fit the rings to the farthest note.
7. **Galaxy, 3 and 15 pages.** The dust and the background stars are as bright as the notes. Make the notes clearly the brightest things on screen when there are few of them.

## Rules
- Keep the class names, the `readonly animated` values and every method the base class or `registry.ts` calls. No new files, no new dependencies.
- The number of draw calls and of particles per style must not go up. No allocation per frame in `tick`.
- `cut(nodes, links)` must still show only the first `nodes` nodes and `links` links: nodes run oldest first. The scale of the picture must not jump while the timeline runs.
- Labels and clicks use `this.pos` and `nodeRadius(i)`. If you move or resize what's drawn, those must follow.
- With `state.reducedMotion`, nothing moves by itself.
- Colours come from `ctx.tokens` and the helpers in `tokens.ts`. A test fails on `#hex`, `rgb(` or `hsl(` literals in these files; `new THREE.Color(r, g, b)` with numbers is allowed.
- Write everything yourself. Copy no shader or library code from the web or from memory of a licensed source.
- Comments say why, in plain words. Match the style of the file you're in.

## Done when
Run these from `app/`:
- `npx tsc --noEmit` prints nothing.
- `npx vitest run` passes (81 tests).
- If headless Edge starts in your sandbox: `npx vite build`, then `node tests/graph-styles.mjs --shots shots` passes, and you've looked at your own pictures. If it doesn't start, say so under "Could not verify" and work from the numbers; the lead takes the pictures.
- RESULT.md says, per numbered item, what you changed and why it holds at 3, 15 and 1,500 pages.

## Do not
- Edit anything outside may_write, including this brief.
- Run git commands that change the repository, or `npm install`.

## Notes on your tools
- Write `handoffs/2026-12-22-phase-9-style-polish/RESULT.md` first, as a stub, and fill it in as you go. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`.
- Your shell is PowerShell 5.1, and the sandbox has no network. `python` and `py` are aliases that fail there; if you need Python, name `C:\Users\mathi\AppData\Local\Python\bin\python.exe`.
- `app/node_modules/` is a copy made for you; use it, don't change it.
- `app/node_modules/`, `app/dist/` and `app/shots/` are scratch and don't come back; only the files in may_write do.
