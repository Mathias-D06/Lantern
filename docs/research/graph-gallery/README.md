# Graph styles gallery (Phase 8, step 4)

The six shortlisted styles (`docs/decisions.md` F10) plus **Baseline**, today's 3d-force-graph look, built in
`prototypes/graph-styles/` on the fixture graphs only (`app/fixtures/graphs/`, fake data). Screenshots: the
medium fixture (1,500 nodes), headless Edge, 1400 × 900, the same seed and starting camera each run
(`node tests/smoke.mjs --shots`). Animated styles are caught mid-motion, so pixels differ slightly between runs.

| Style | Dark | Light | Draw calls (medium) | Moves by itself |
|---|---|---|---|---|
| Neural | [dark](neural-dark.jpg) | [light](neural-light.jpg) | 17 | pulses (off under reduce motion) |
| Galaxy | [dark](galaxy-dark.jpg) | dark-only | 20 | rotation, twinkle |
| Black hole | [dark](blackhole-dark.jpg) | dark-only | 20 | orbits, disc, dust |
| Lantern festival | [dark](lantern-dark.jpg) | [light](lantern-light.jpg) | 18 | sway, embers |
| Constellation | [dark](constellation-dark.jpg) | [light](constellation-light.jpg) | 5 | twinkle |
| Topographic archipelago | [dark](topographic-dark.jpg) | [light](topographic-light.jpg) | 4 | static |
| Baseline (today) | [dark](baseline-dark.jpg) | [light](baseline-light.jpg) | — | static |

Draw calls were read from the renderer after one frame, including bloom passes in dark mode.

## Checked (headless, `tests/smoke.mjs`, 2026-12-22)

All 37 checks pass on the one-file build: every style loads with no console or page errors; one live WebGL
context after every switch (nothing left behind); the canvas isn't blank in each mode it supports; `pick()` at a
hub's projected point returns that hub; with reduce motion on and nothing touched, the loop sleeps (0 frames in
1.5 s); every style builds at 10,000 nodes. Seeded layout time, headless on the laptop: 1.5 s (2D) and 2.3 s (3D)
at 1,500 nodes, 7.5 s (2D) and 15.8 s (3D) at 10,000. Phase 9 should keep a settled layout rather than recompute
it on every open (prior art: speed-graph reopens in 0.06 s, `docs/research/graph-visuals.md`).

These are **not** fps measurements: a headless, background browser doesn't run at real speed.

## Frame rate: the bench (your foreground runs)

Targets (F8, read in frame time per P3): **desktop** medium P50 ≤ 16.7 ms and P99 ≤ 22 ms at High, large
P50 ≤ 33.3 ms or the style stops at medium; **laptop** medium P50 ≤ 33.3 ms at a reduced preset.

| Style | Desktop medium High P50 / P99 | Desktop large High P50 | Laptop medium Low P50 | Laptop medium High P50 | Verdict |
|---|---|---|---|---|---|
| Neural | pending | pending | pending | pending | — |
| Galaxy | pending | pending | pending | pending | — |
| Black hole | pending | pending | pending | pending | — |
| Lantern festival | pending | pending | pending | pending | — |
| Constellation | pending | pending | pending | pending | — |
| Topographic | pending | pending | pending | pending | — |
| Baseline | pending | pending | pending | pending | — |

Raw results go in `bench/` (`desktop.json`, `laptop.json`) and recordings in `clips/`.

Use a build from 2026-12-22 15:28 or later. Earlier builds started an extra frame loop on every hover change, so
their times (P50 0.0 ms) are meaningless; the laptop's first two runs were discarded for this.

**How to run it:** copy `prototypes/graph-styles/dist/lantern-graph-styles.html` (one 5 MB file; build it with
`npm run build` in that folder) to the machine, open it in Edge, maximise the window, press **Bench…**, keep
Low and High ticked, press **Start**, and don't touch the machine until the table is full (about 9 minutes plus
layouts). Then **Download results**. For a clip: pick a style and size, press **Record 8 s**; it saves a `.webm`.
