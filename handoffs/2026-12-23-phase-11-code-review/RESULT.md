---
status: complete
---
## Done

1. **Brain crashes on 1 visible page** (`app/src/graph/styles/neural.ts:398-413`, verified in the code). With ≥200 total pages and 1 non-summary visible, `brain` is active (`extras > 0`), `own = true`, `kinds = 1` (`shapes.length === 1`); line 413 reads `shapes[1].at(-1)!`, throwing `TypeError` and falling back to Flat map. Fix: `shapes[Math.min(1, shapes.length - 1)].at(-1)!`.

2. **Switching away during `brain.worker.ts` computes on disposed renderer** (`app/src/graph/styles/neural.ts:116-147`, verified in the code). Switch Neural (≥200 pages) to Flat/List before `brainOf()` resolves (`Stage` disposed). Unlike `ctx.layout()`, `brainOf()` lacks an abort check and `build()` ignores `this.gone` after `await`, building meshes, spawning cell workers, and calling `renderer.compute(start)` in `adrift` on a disposed renderer. Fix: return if `this.gone` after each `await`.

3. **Forming shot killed on preset upgrade; interruption glitches/wipes input** (`app/src/graph/engine.ts:357,365-367`, `app/src/graph/stage.ts:306-307`, `app/src/graph/styles/neural.ts:768-775`, verified in the code). Open Neural brain at High (`homed = true`), switch to Ultra/Extreme: line 357 captures `view`, `resize()` runs `goHome(0)` (recording `"NeuralStyle brain"` in `StageStyle.opened`, scattering cells), then `setView(view)` cancels `rig.flight`, losing the shot permanently. Since `fill()` precedes `tick()` calling `world.still()`, frame 0 draws scattered cells with `form = 1`, frame 1 smears TAAU/motion blur, and `world.still()` wipes an interrupting grab/push/pulse. Fix: require `!this.homed` at `engine.ts:357`; override `touched()` to snap before `fill()`.

4. **Chinese stand-in locks cluster onto 2-star figure** (`app/src/graph/assign.ts:82-90`, verified in the code). When all 89 real figures are taken, cluster `c` reaches 15 pages (`b = 3`) and takes a Chinese figure (`settled[c] = 3`). If `CMi` (2 stars) frees up, page 16 calls `wear(c, CMi)` leaving `settled[c] === 3`; line 82 skips `c` forever even with Orion free at 23+ pages. Fix: set `settled[c] = b` only for real band-`b` aims.

5. **Plough (`cn39`) survived into `figures-cn.ts`, plus isolated stars** (`tools/make_figures.py:160-174,265`, verified in the code). `_cn_overlaps_real` requires `>= 50%` of the real figure, letting 7-star `cn39` (*Northern Dipper*) pass against 20-star UMa (35%) despite the plan naming it. Single-point polylines leave unconnected stars in `cn252`/`cn309` (omitted from `ghosts`, `constellation.ts:103`). Fix: drop Chinese figures with `>= 60%` of their stars in any real one; skip `< 2`-point polylines.

6. **Single-page clusters render dim** (`app/src/graph/figure-layout.ts:63`, `app/src/graph/styles/constellation.ts:456,465,840,911`, verified in the code). For `!f`, `makeSky` leaves `star[m[0]] = 0` and scattered `radius`, dimming it at night and omitting its sheet wash. Fix: set `star[m[0]] = 1` and figure-star `radius`.

7. **Legend blocks render with full sky layout; `makeSky` can stall** (`app/src/graph/registry.ts:39`, `app/src/GraphView.tsx:155`, `app/src/graph/figure-layout.ts:82-95`, verified in the code). `notes()` runs `skyOf(whole)` (`pack()` + scattering) synchronously in render for `.figures`; a 10,000-page single cluster risks an unbounded `tries` stall since `q.r` never shrinks. Fix: cache `assign(whole)` for `notes()`; cap `tries`.

8. **Per-hover/per-frame work and caption key collisions** (`app/src/graph/styles/constellation.ts:169-185,985`, `app/src/graph/engine.ts:563,599`, `app/src/graph/styles/neural.ts:806`, verified in the code). Light-mode `cut()` runs `tintSheet()` (3×200 KB alloc + upload) on every hover, twice on colour toggle. `engine.ts:599` allocates `captions()` each frame and keys `placed` by `p.text`, colliding on `cn308`/`cn309` (`"Pillars"`) and `cn54`/`cn55` (`"Pestle"`). `neural.ts:806` calls `this.at(i)` in `ripple()` (≤30k allocs/frame). Fix: guard `tintSheet()` on `nodes` changing, key `placed` by id, read `world.pos`.

9. **`--demo` bugs and weak tests** (`app/src/App.tsx:101`, `app/src/graph/invent.ts:55`, `app/tests/graph-cdp.mjs:174`, `app/tests/launch-app.mjs:35`, `app/src/graph/shapes.test.ts:95,123,163,218`, `app/tests/graph-styles.mjs:542`, verified in the code). *Change vault* in `--demo` blanks the view (`!info.path`); `--demo 0` yields 1,500 (`p || 1500`). `launchApp` forces `--test-mode`, so `graph-cdp.mjs` never tests `--demo` alone or with `--vault`. `shapes.test.ts` omits >5,000-page `Regions`, `makeBrain` overlap/determinism, swap gain, Chinese-before-invented; `graph-styles.mjs:542` omits `a.ghosts.length > 0`. Fix: check `info.demo`/`Number.isNaN(p)`; add those tests.

10. **Zero-byte tract buffers** (`app/src/graph/tracts.ts:34`, `app/src/graph/styles/neural.ts:471-473`, suspected). Linkless ≥200-page graphs bind 0-byte `aOut`/`aBack`/`aLong` buffers, unlike `Cords`/`Firing`. Fix: pad to `Math.max(1, n)`.

## Not done
- None.

## Could not verify
- Runtime tests (`app/node_modules` absent).

## Files changed
- `handoffs/2026-12-23-phase-11-code-review/RESULT.md`
