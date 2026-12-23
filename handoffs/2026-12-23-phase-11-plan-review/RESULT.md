---
status: complete
---
## Done

1. **Y5 replay breaks three brief rules.** Crux (4 stars) tops band 2–4: the first 2-page cluster books it, staying bare at 2–3 pages. A 16-page cluster keeps its 9–14 figure while booking Orion (23 stars), starving a 50-page cluster and holding two figures. Rule 3 swaps stand-ins mid-band, breaking "only change on band move". *Change:* Never lock unworn figures; pick `stars<=pages` on band entry (allow unlocked 23-star upgrades); drop Rule 3.

2. **`data.whole` breaks `Show summaries`, bounds, and hidden stars.** `GraphView.tsx` hashes `visible` in `signature`, so toggling summaries runs `setData()`→`rebuild(false)`→`drop()`, resetting camera, missing `layout.ts`'s cache, and rerunning `brain.worker.ts`. `fit()`, `mm`/`D`, and `extent` measure `data.nodes`, rescaling the plate. Hidden stars lack `PageData`/`World` slots for `makeLines()`. *Change:* Size `World`/`PageData`/bounds to `data.whole` with a visibility mask; toggle via `setState`.

3. **Y4 replay fails at 2,500 pages, overflow, and backdated ingests.** Switching from 5,000 places at 2,500 pages moves >20% of pages. Adding 50 pages to one cluster in a 1,500-page graph (<12% growth) overflows before borders shift. Backdated imports shift replay, reshuffling brain and sky. *Change:* Fix the 5,000-place grid (subdivide locally), shift on overflow, document backdated reshuffles.

4. **Omissions and `StageStyle`/`GraphEngine` clashes.** Chinese deduplication (*Beidou*/Ursa Major) is omitted. `goHome()` only flies the camera, burns `opened` below `BRAIN_FROM`, and `touched()` ignores `world.rising`; `NeuralStyle.birthplace()` flies timeline pages in instead of placing at homes. `GraphEngine`'s 18-label DOM pool can't engrave spaced capitals along figures. `cordPoints` runs sagging ropes (`solveCords`), not bundle detail. `pick()`'s 14 px fallback and `chooseLabels()` hit far-side cells. *Change:* Deduplicate Chinese shapes; key forming-shot on `"neural-brain"`, cancel drift in `touched()`, set `birthplace=at`; bake atlas names/boundaries; disable `cord` physics on bundles; filter back-facing cells.

5. **Opening and frame-time costs.** Replay takes 1.8 s (+0.5 s budget) before SDF meshing; synchronous `notes(whole)` blocks React at 400 clusters; cortex mesh, extras, and 64-segment bundles threaten Neural's 2.7 ms Low / 22.6 ms Extreme limits. *Change:* Cache `brain.worker` by `whole`, shade folds on a coarser mesh, isolate curved focus links (200 max), cache `notes(whole)`.

6. **Weak tests.** Brain Vitests pass on a sphere; constellation tests omit brightest-star matching, swap gain, unique/non-crossing invented shapes, wrapped lengths, unclickable hidden stars; `--demo` clamping (`10,50`) and Scenario 35 page stubs are missing. *Change:* Assert SDF fissure/lobes, link matching, invented uniqueness/non-crossing, wrapped lengths, unclickable hidden stars, `--demo` clamping/stubs.

## Not done
None.

## Could not verify
Tests (`app/node_modules` absent).

## Files changed
- `handoffs/2026-12-23-phase-11-plan-review/RESULT.md`
