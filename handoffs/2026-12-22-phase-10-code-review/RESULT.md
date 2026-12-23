---
status: complete
---
# Phase 10 Code Review

## Done

1. **Mid-mount `dispose()` leaks GPU resources and compiles on a disposed renderer** (`app/src/graph/stage.ts:191-205,740-749`; `engine.ts:264,299,774-777`) — *verified in the code*.
   Switching styles/presets or StrictMode unmounting while `mount()` awaits `ctx.stage()` or `build()` (Neural `cells()`, Topographic `weather()`) calls `building.dispose()`, setting `gone = true` while `scene`/`trash` are empty. When resolved, `mount()` runs `build()`, `compose()`, and `compileAsync()` unchecked (after `closeScreen()` queued `Stage.dispose()`). `engine.ts:299` calls `a.dispose()`, which early-returns on `gone`, leaking all meshes, textures, and targets.
   **Fix:** Bail on `this.gone` after each `await` in `mount()`; always drain `scene`/`trash` in `dispose()`.

2. **`StageStyle.animated` uses `f.field` (`false` at Low/Medium), breaking idling and animation** (`stage.ts:178,662`; `engine.ts:483-495`; `styles/*.ts`) — *verified in the code*.
   No 3D style overrides `animated`. At Low/Medium, Black hole and Galaxy have `feel.home` (`settled = false`, `moving() = true`, `calm = false`): after 20 s idle they never drop to 30 fps. Neural, Topographic, Constellation (dark), and Lantern (Medium) instead stop after 2 s, freezing firing, boats, beams, waves, flames, and twinkling.
   **Fix:** Override `animated` per style for each preset/mode.

3. **10,000-page culling and cord shutoff are unwired; the test fakes both** (`physics.ts:195,201,286`; `stage.ts:299-316`; `physics.test.ts:252-253`) — *verified in the code*.
   Nothing calls `world.look()`, and `World` never zeroes cord slots at 10,000 pages. Lantern/Neural on Extreme still run 12,000 cord points and full collisions; `physics.test.ts:252-253` passes only by forcing `cordPoints: 0` and calling `big.look()`.
   **Fix:** Call `world.look()` in `StageStyle.update()` and zero `slots` at `n >= 10_000`.

4. **`setDay()` while holding a page leaves it stuck held and awake** (`engine.ts:162-167`; `physics.ts:388,434`) — *verified in the code*.
   Scrubbing earlier while dragging hides the held page (`held >= shownNodes`) without `letGo()`; `World.fixed()` skips `held` yet keeps `busy = true`, locking `grabbing` cursor and preventing sleep.
   **Fix:** Call `letGo()` in `setDay()` when hidden; clear `held = -1` if `held >= shown`.

5. **Resolution drops, `raised`, and `Stage.gpuMs` bleed across style switches** (`engine.ts:120-126,136-137`; `stage.ts:28,68`; `bench.tsx:83-102`) — *verified in the code*.
   Stepping down on Topographic (`step_ = 5`, `raised = 2`) then switching to Constellation leaves it stuck at `0.6x0.7`. `Stage.gpuMs` (0.08 EMA) never resets, skewing `roomy()` and `bench.tsx` (~26% prior-preset carryover at 10 fps).
   **Fix:** Reset `step_` (unless pinned) and `raised` in `setStyle()`; clear `stage.gpuMs = null` on mount.

6. **`adrift()` leaks GPU storage buffers/compute nodes and ignores `FEATURES.simulated`** (`parts.ts:193-247`; `styles/lantern.ts:763`; `styles/neural.ts:478`) — *verified in the code*.
   Its three `instancedArray` buffers and two `ComputeNode`s are never disposed, and run at Low/Medium despite `simulated: false`.
   **Fix:** Return and `own()` a `dispose()` callback; gate compute on `f.simulated`.

7. **Per-frame allocations and sorts in hot loops** (`styles/constellation.ts:871`; `blackhole.ts:543`; `galaxy.ts:492`; `physics.ts:131,376`; `topographic.ts:797`) — *verified in the code*.
   `constellation.ts:871` runs `homeView()`/`fit()` over all nodes per frame; `blackhole.ts:543` and `galaxy.ts:492` allocate and sort per frame; `physics.ts:131,376` allocates `[cx,cy,cz]` per page and `Float64Array.from(v)` per step; `topographic.ts:797` allocates 192 kB every 4 frames.
   **Fix:** Cache `homeView()` on resize; reuse scratch buffers.

8. **Tests pass while broken, missing planned checks, early `data-graph-ready`** (`app/tests/graph-styles.mjs:59-81,191,318`; `engine.ts:326`) — *verified in the code*.
   Reduce-motion never diffs frames 1 s apart; pick-while-moving halts motion (`flyTo(0); update(0)`) and checks `what(where())`; 20-switch memory and hue tests are missing; `graphReady` sets before frame 1.
   **Fix:** Add frame-diff, moving-click, 20-switch memory, and hue tests; set `graphReady` after frame 1.

9. **`FlatStyle.project(-1)` crashes; inverted `smoothstep` is shader UB** (`styles/flat.ts:147`; `engine.ts:761`; `styles/lantern.ts:380`; `topographic.ts:366`) — `FlatStyle` *verified in the code*, `smoothstep` *suspected*.
   `engine.where(missing)` passes `-1`, crashing `nodes[-1].links_in`. Shaders pass `edge0 > edge1` to `smoothstep`, undefined in WGSL/GLSL ES 3.00.
   **Fix:** Bounds-check `project()`; use `smoothstep(lo, hi, x).oneMinus()`.

## Not done
None.

## Could not verify
- Test execution and runtime GPU behaviour (`app/node_modules` absent).

## Files changed
- `handoffs/2026-12-22-phase-10-code-review/RESULT.md`
