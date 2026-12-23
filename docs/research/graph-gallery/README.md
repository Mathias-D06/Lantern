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
| Baseline (today) | [dark](baseline-dark.jpg) | [light](baseline-light.jpg) | 11 | static |

Draw calls were read from the renderer after one frame, including bloom passes in dark mode. Baseline's comes from
the laptop bench (High, with a note highlighted).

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
| Neural | 6.2 / 6.3 ms | 6.2 ms | 11.1 ms | 11.1 ms | pass (both) |
| Galaxy | 6.2 / 6.3 ms | 6.2 ms | 11.1 ms | 11.1 ms | pass (both) |
| Black hole | 6.2 / 6.3 ms | 6.2 ms | 11.1 ms | 11.1 ms | pass (both) |
| Lantern festival | 6.2 / 6.3 ms | 6.2 ms | 11.1 ms | 11.1 ms | pass (both) |
| Constellation | 6.2 / 6.3 ms | 6.2 ms | 11.1 ms* | 11.1 ms | pass (both) |
| Topographic | 6.2 / 6.3 ms | 6.2 ms | 11.1 ms | 11.1 ms | pass (both) |
| Baseline | 6.2 / 12.5 ms | 6.2 ms | 11.1 ms | 11.1 ms | pass (both) |

**Desktop** (160 Hz, 2176 × 1224 at DPR 1.76, dark, 2026-12-22, `bench/desktop.json`): all 42 runs have a P50 of
6.2 ms, again the refresh limit, so every style passes and the numbers can't rank them. P99 is 6.3 ms for the six
styles; Baseline's is 12.5 ms at small and medium and 18.7 ms at large. **This run was in Firefox 162, not Edge.** The
app runs on Edge's engine (WebView2), so Phase 9 should confirm the speed in the app itself. Firefox also hides the
exact graphics card (it reports "Radeon R9 200 Series … or similar") and rounds CPU times to 1 ms.

**Laptop** (Radeon 880M, 90 Hz, 1464 × 835 at DPR 2, dark, 2026-12-22, `bench/laptop.json`): all 42 runs have a P50
of 11.1 ms, which is the screen's refresh limit, at every size up to 10,000 notes and at Low and High. So every style
passes with room to spare, but these numbers can't rank the styles: anything faster than the screen reads the same.
P99 is 11.3–12.3 ms except for Baseline, which reaches about 22 ms (one missed refresh) on small High and on large.
Settled layouts took 1.3 s (2D) and 2.4 s (3D) at 1,500 notes, 6.2 s and 13.8 s at 10,000.

\* This run has 554 frames instead of about 900: drawing paused for about 4 s in total. P50 and P99 don't show it.
No other run did this, including the same style at High and at 10,000 notes, so it reads as a one-off, cause unknown.

Raw results go in `bench/` (`desktop.json`, `laptop.json`) and recordings in `clips/`.

Use a build from 2026-12-22 15:28 or later. Earlier builds started an extra frame loop on every hover change, so
their times (P50 0.0 ms) are meaningless; the laptop's first two runs were discarded for this.

**How to run it:** the prototypes were removed when Phase 9 ended. `git checkout 4958e04 -- prototypes` brings them
back; run `npm install` and `npm run build` in `prototypes/graph-styles/`, copy `dist/lantern-graph-styles.html` (one 5 MB file) to the machine, open it in Edge, maximise the window, press **Bench…**, keep
Low and High ticked, press **Start**, and don't touch the machine until the table is full (about 9 minutes plus
layouts). Then **Download results**. For a clip: pick a style and size, press **Record 8 s**; it saves a `.webm`.

## In the app (Phase 9)

`app/` holds the styles as they are in Lantern, on the fake vault (11 pages shown) or the medium fixture (`-1500`), taken
by `app/tests/graph-styles.mjs --shots`: [neural](app/neural.jpg), [galaxy](app/galaxy.jpg) and [at 1,500](app/galaxy-1500.jpg),
[black hole](app/blackhole.jpg) and [at 1,500](app/blackhole-1500.jpg), [lantern festival](app/lantern.jpg),
[constellation](app/constellation.jpg) and [in light Bauhaus](app/constellation-bauhaus-light.jpg),
[topographic](app/topographic.jpg), [at 1,500](app/topographic-1500.jpg) and [in light Neumorphism](app/topographic-neumorphism-light.jpg),
[flat map](app/flat.jpg), [the style panel](app/style-panel.jpg).

`bench/app-laptop.json` holds the frame times in the packaged app on the laptop: a median of 12.8-12.9 ms in every
style at High with 1,103 pages drawn (`app/tests/graph-cdp.mjs --part speed --times <file>`).
