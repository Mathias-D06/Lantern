---
status: complete
---
# Phase 9 code review

## Done

1. **Timeline desync and `N`/`P` crash** (`GraphTimeline.tsx:28,39,41`; `engine.ts:174-184`, verified in the code). Open Timeline on the oldest day, then reload or hide summaries so `day < data.days[0]` (or `days` empties). `GraphTimeline` clamps `at=0`, showing `days[0]` (or passing `undefined` on Play/step) without syncing `day`, while `engine` draws `0` nodes; pressing `N`/`P` hits empty `list`, throwing `TypeError` on `nodes[next].id`. Fix: sync/close `day` when `days` shrinks; guard `!list.length` in `walk()`.

2. **Timeline-hidden selection never flies** (`GraphView.tsx:101-109`; `engine.ts:115-119`, verified in the code). Select page `e` while Timeline hides it: line 103 calls `select("e")` while `day` is set (`selected` stays `null`, skipping `fly()`); line 108 clears `day` next render, calling `setDay(null)` without flying. Fix: clear `day` before `select()`, or fly in `setDay()` when `selectedId` appears.

3. **In-flight `mount()` leaks WebGL contexts** (`three-style.ts:54-66,328-333`; `engine.ts:189-215`, verified in the code). Switching from `neural` (awaiting `layout(3)`) to `galaxy` or List leaves `WebGLRenderer`/`EffectComposer` alive until layout resolves, then runs `appendChild`/`setQuality` before `engine.ts:215` disposes it. If `EffectComposer` throws, `dispose()` crashes on `this.composer.passes`, blocking 2D fallback. Fix: await `layout()` before WebGL init, pass `AbortSignal` into `mount()`, guard `this.composer?.passes`.

4. **Governor misses stalls and bad refresh** (`governor.ts:5,28`; `engine.ts:32-44,99-105`, verified in the code). Frames `>250 ms` (`<4 fps`) never advance `seen`, so extreme stalls never downgrade. `measureRefresh()` caches forever after 400 ms without cancelling `step` (hidden start locks `refresh=0`; jank inflates `refresh*1.4`). `setQuality()` skips `governor.reset()` on `auto`↔`high`. Fix: count `250–1000 ms` gaps as slow, retry refresh when focused and cancel on timeout, reset on `slowLimit` change.

5. **`log_line` enables forgery and flooding** (`src-tauri/src/lib.rs:305-312`, verified in the code). Writes unprefixed `{secs} {text}`—indistinguishable from Rust audit lines (`vault chosen:`, `opening`)—with no rate/size cap (`escape_debug` expands 300 chars to ~3 KB). Fix: closed event enum (or `page:` prefix) plus per-run cap.

6. **Deep-zoom labels vanish, layout read per frame, Black hole links cull** (`engine.ts:16,350-377`; `blackhole.ts:194,301-326`, verified in the code). `drawLabels()` reads `clientWidth/clientHeight` every frame and stops at `byLinks.slice(0,160)` (or only `neighbours` when focused), leaving peripheral 1,500-page clusters unlabelled. `blackhole.ts` mutates `this.hot` without `frustumCulled=false`, so orbiting focus links vanish zoomed in. Fix: cache size in `resize()`, scan past 160/fall back to visible nodes, set `frustumCulled=false`.

7. **Accessibility and fallback UX** (`GraphView.tsx:137-165,287,317`; `GraphTimeline.tsx:73`; `GraphStylePanel.tsx:48`; `engine.ts:293`, verified in the code). `Leave focus`, `Close timeline`, and `Hide pages` drop focus to `body`; `Show summaries` is unreachable in List view or `<1200 px` with a page open; `point(null)` leaves `pointed` set, muting repeat `aria-live`; after 2D fallback the failed style stays checked, blocking `onChange` retry. Fix: restore focus, move `Show summaries` to toolbar, clear `pointed`, add retry button.

8. **Tests pass when broken** (`graph.test.tsx:210,225-237`; `graph-cdp.mjs:126`; `test_build_graph.py:82`, verified in the code). `graph.test.tsx:210` omits `f.flights`; lines 225–237 mock `tooSlow`, skip unfocused/calm frames, and clear `pinned` before testing it; `graph-cdp.mjs:126` exits 0 on `<10` frames; `test_build_graph.py:82` uses equal `created`/`updated`. Fix: assert `flights`, test real `Governor` (unfocused/pinned), fail on `<10` frames, use distinct dates.

## Not done
- None.

## Could not verify
- Test execution (`app/node_modules` absent).

## Files changed
- `handoffs/2026-12-22-phase-9-code-review/RESULT.md`
