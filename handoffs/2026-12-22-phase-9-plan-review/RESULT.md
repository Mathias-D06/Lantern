---
status: complete
---
## Done

1. **Governor vs. idle cap & vsync (`Behaviour 3,8`; E6, E10):** Idle 30 fps yields 33.3 ms deltas—past Auto's 22 ms and presets' 33 ms cutoffs—downgrading animated styles (default Neural) and saving Low. Also, 22 ms trips on one missed 90 Hz vsync (22.2 ms) while 60/160 Hz pass a 14 ms render. *Change:* Pause sampling when throttled and during 2 s warm-up; set Auto >25 ms (`max(24,vsync*1.5)`).

2. **`setShown` draw range fails (`Design: data.ts/types.ts`, `Behaviour 4`; E7):** Constellation's MST is length-sorted; `InstancedMesh` (Neural/Lantern/Topographic) hides via `.count`, not `setDrawRange`; Neural's `dendrites` need `shownLinks*segs*2` vertices and `tick()` fires hidden links; `pick`/focus/`hot` include nodes `>=k`. *Change:* Pass `setShown(nodes,links)`, sort Constellation's MST by `max(a,b)`, use `.count`, clamp `pick`/focus/`hot`/pulses to `<nodes`, define Topographic terrain behavior.

3. **0–15 pages break all styles (`Where things stand`, `Weak spots`; E2, E16):** At `n=0` (summaries-only vault, `showSummaries` off, or timeline 0), `InstancedMesh.instanceColor!` crashes and empty `Box3` gives `NaN` (Constellation/Lantern/Topographic). At 1–15 pages, Black Hole's `cameraHome` sits inside its `H*13` disc; Galaxy buries stars in 16k dust (`clusters[id]` breaks if filtered); Topographic's `sigma=G/100` spikes; fixed `focusDistance` zooms *out*. *Change:* Guard `n=0`; scale `focusDistance`, dust/embers, disc radius, `sigma` across all styles.

4. **Lifecycle races & cache (`Design: engine.ts/layout.ts`, `Behaviour 2`; E9):** `App.tsx` reloads on `focus`; blind `setData` resets camera and breaks cut timelines (`k` shifts on edits). `ThreeStyle.mount` opens WebGL before awaiting layout, racing StrictMode double-mount and switches; `dispose()`'s `forceContextLoss()` falsely trips `flat`, while `webglcontextlost` lacks `preventDefault()` to restore. E9 hashes only ids (stale on link/cluster edits); raw `Int16` overflows/loses precision. *Change:* Diff graph before `setData`; key cut by date; await layout before renderer init with disposal guards; detach loss listeners before `dispose()`, `preventDefault()` real loss, catch init errors; hash `(ids,pairs,clusters)` with bounded `Uint16` (separate key in test mode).

5. **Dark tokens in light mode (`Design: tokens.ts`, `Behaviour 1,5`; E5, E11):** `:root[data-theme][data-mode]` forces mutating `<html>` (flash) and gives HTML labels dark `--fg` on dark canvases. *Change:* Drop `:root` so a dark wrapper styles tokens/labels; fall back to `--bg` on translucent `--graph-bg`.

6. **Missing specs (`Data`, `Behaviour 6,7`, `Design: layout.worker.ts`):** Define: `created` source in `build_graph.py` (frontmatter + `lint_wiki.py`, not `git log`); whether Dashboard/Search/List picks open Graph and lift cuts; `Esc` priority and input guards (`F`/`0`/`[`/`]`); emitting `layout.worker.ts` as `'self'` (not `?worker&inline` under CSP).

## Not done
- None.

## Could not verify
- `tools/lint_wiki.py`, non-Classic themes (outside `may_read`).

## Files changed
- `handoffs/2026-12-22-phase-9-plan-review/RESULT.md`
