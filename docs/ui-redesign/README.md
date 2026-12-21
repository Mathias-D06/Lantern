# Phase 7 UI Redesign Gallery

Every screenshot below was captured from the real release `lantern.exe` binary in `--test-mode` against a temporary copy of `app/fixtures/vault/` (never `vault/`), at `1400×900` viewport.

- **Before baseline:** [`before/`](before/) (9 screens taken before Phase 7).
- **Appearance dialog (all 6 themes):** [`appearance-dialog.png`](appearance-dialog.png).

## Measurements vs. Baseline

Baseline (Phase 7 step 1, Classic before redesign): startup **762 ms**, dashboard idle CPU **0.45 %** of one core, graph idle CPU **42 %** of one core (reduced to **0.15 %** in step 2 via `onEngineStop` → `pauseAnimation`).

Budget from [`docs/plans/phase-7.md`](../plans/phase-7.md): startup ≤ +100 ms over baseline (≤ 862 ms); dashboard idle ≤ +2 % of one core; graph idle ≈ dashboard level. Measured per theme on a 5-second idle window summing `lantern.exe` and all child `msedgewebview2.exe` processes (`TotalProcessorTime` delta / wall time):

| Theme | Cold startup | Warm startup | Dashboard idle CPU | Graph idle CPU | Notes |
|---|---:|---:|---:|---:|---|
| **Baseline (before)** | 762 ms | — | 0.45 % | 42.00 % | Before graph pause fix (0.15 % after) |
| **Classic** | 585 ms | 588 ms | 1.25 % | 0.94 % | Within budget |
| **Glassmorphism** | 584 ms | 574 ms | 0.31 % | 0.31 % | Static backdrop blur; within budget |
| **Neumorphism** | 580 ms | 555 ms | 1.56 % | 1.25 % | Dual shadows; within budget |
| **Bauhaus** | 590 ms | 563 ms | 1.56 % | 0.62 % | Flat geometry + hard shadows; within budget |
| **Material 3 Expressive** | 562 ms | 548 ms | 0.31 % | 0.31 % | Tonal containers; within budget |
| **Aurora** | 780 ms | 555 ms | 4.06 % (0.00 % reduced motion) | 5.92 % | Single-layer `translate3d` drift (`steps(24, end)` over 24 s) + opaque `--graph-bg`; drops to **0.00 %** with Reduce motion or when hidden (`visibilitychange`) |

> **Aurora CPU note:** Initial measurements with `backdrop-filter: blur(14px)` over two 60 fps animated layers hit 40.86 % idle CPU. Removing `backdrop-filter`, collapsing the three blobs onto one layer stepped at 1 fps (`steps(24, end)`), and switching `--graph-bg` to opaque `#070B14` cut idle CPU by ~10× (to 4.06 % dashboard / 5.92 % graph; 0.00 % with Reduce motion). Even a 1 fps CSS animation still wakes WebView2's compositor briefly each second, so Aurora sits slightly above the +2 % static-theme budget when animation is active.

## Side-by-Side Comparison

| Theme | Modes | Fonts (UI · Reading · Mono) | Dashboard | Page + Source | Search | Graph |
|---|---|---|---|---|---|---|
| **Classic** | Dark, Light | Segoe UI Variable · same · Cascadia Mono | [Dark](classic-dark/01-dashboard.png) · [Light](classic-light/01-dashboard.png) | [Dark](classic-dark/02-page-source.png) · [Light](classic-light/02-page-source.png) | [Dark](classic-dark/03-search.png) · [Light](classic-light/03-search.png) | [Dark](classic-dark/04-graph.png) · [Light](classic-light/04-graph.png) |
| **Glassmorphism** | Dark, Light | Manrope · Literata · JetBrains Mono | [Dark](glass-dark/01-dashboard.png) · [Light](glass-light/01-dashboard.png) | [Dark](glass-dark/02-page-source.png) · [Light](glass-light/02-page-source.png) | [Dark](glass-dark/03-search.png) · [Light](glass-light/03-search.png) | [Dark](glass-dark/04-graph.png) · [Light](glass-light/04-graph.png) |
| **Neumorphism** | Dark, Light | Nunito · Source Serif 4 · JetBrains Mono | [Dark](neumorph-dark/01-dashboard.png) · [Light](neumorph-light/01-dashboard.png) | [Dark](neumorph-dark/02-page-source.png) · [Light](neumorph-light/02-page-source.png) | [Dark](neumorph-dark/03-search.png) · [Light](neumorph-light/03-search.png) | [Dark](neumorph-dark/04-graph.png) · [Light](neumorph-light/04-graph.png) |
| **Bauhaus** | Dark, Light | Jost · Jost · Space Mono | [Dark](bauhaus-dark/01-dashboard.png) · [Light](bauhaus-light/01-dashboard.png) | [Dark](bauhaus-dark/02-page-source.png) · [Light](bauhaus-light/02-page-source.png) | [Dark](bauhaus-dark/03-search.png) · [Light](bauhaus-light/03-search.png) | [Dark](bauhaus-dark/04-graph.png) · [Light](bauhaus-light/04-graph.png) |
| **Material 3 Expressive** | Dark, Light | Roboto Flex · Roboto Serif · JetBrains Mono | [Dark](material-dark/01-dashboard.png) · [Light](material-light/01-dashboard.png) | [Dark](material-dark/02-page-source.png) · [Light](material-light/02-page-source.png) | [Dark](material-dark/03-search.png) · [Light](material-light/03-search.png) | [Dark](material-dark/04-graph.png) · [Light](material-light/04-graph.png) |
| **Aurora** | Dark only | Bricolage Grotesque · Newsreader · JetBrains Mono | [Dark](aurora-dark/01-dashboard.png) | [Dark](aurora-dark/02-page-source.png) | [Dark](aurora-dark/03-search.png) | [Dark](aurora-dark/04-graph.png) |

## Theme Notes & Recommendation

1. **Glassmorphism** — Warm lantern-amber and sea-teal fields behind frosted panels, paired with Manrope UI and Literata serif reading text. Surprisingly cheap at **0.31 %** idle CPU because the backdrop is static and the graph canvas isn't blurred. Best overall balance of visual atmosphere and long-form reading clarity in both dark and light modes.
2. **Material 3 Expressive** — Lantern-amber tonal surface-container tiers, segmented Dashboard/Graph navigation, generous 28 px cards contrasted against compact 8 px chips, and Roboto Serif reading copy. Tied for lowest idle CPU (**0.31 %**), zero visual noise, and effortless scannability in both modes.
3. **Bauhaus** — Boldest personality: paper/ink ground, 2 px rules, hard 4 px offset shadows, asymmetric 2/3 Today card, primary left colour bars, geometric circle/square/bar markers, and uppercase Jost headings. High-contrast and unmistakable, though dense for extended prose reading compared to serif themes.
4. **Neumorphism** — Soft tactile extrusion on `#E4E9F0` / `#262B33` with a contrast boost (≥7:1 text, ≥3:1 control borders) and Source Serif 4 prose. Comfortable to read and cleanly within budget, though inherently lower structural separation between cards and background than Material or Glass.
5. **Aurora** — Dramatic dark-only atmosphere with Newsreader serif and glowing teal focus/active rings. Great for evening reading, especially with Reduce motion enabled (0.00 % idle CPU); with animation active it trades ~4–6 % idle CPU for the slow ambient drift.
6. **Classic** — The Phase 5 slate baseline ported onto tokens; fast, familiar, and still the default fallback.

**Chosen for polish (2026-12-21): Glassmorphism.** The user picked three items. The screenshots in `glass-dark/` and `glass-light/` now show the polished theme.
- **Calmer page tiles:** the Today and Recently updated tiles get a frosted fill with a soft edge. On hover and keyboard focus the edge brightens to 3:1 and the tile lifts 2 px; when pressed it settles back (`05-tile-hover-focus.png`). The contrast test now also checks tile text at rest and on hover, over every backdrop field, which lightened dark-mode muted text to `#D0DAD7`.
- **No holes in the dashboard:** Today gets its own row with its tiles spread across it. The four count cards share one row at equal height, two by two when the page panel is open and one column below 560 px (container queries, Glassmorphism only).
- **Clearer open-page node:** the open page's node is drawn 4× the volume in every theme. In Glassmorphism light it is sea teal instead of dark grey; amber would vanish among the brass-lantern cluster.
- **Measured after the polish:** startup 510 ms; idle CPU 0.15 % of one core on both the dashboard and the graph.

**Recommendation to polish:** **Glassmorphism** (for an atmospheric signature look that still stays at 0.31 % idle CPU) or **Material 3 Expressive** (for maximum day-to-day reading calm and tonal hierarchy across both light and dark modes).

## Foreground-Only Checks (for the user)

These cannot be verified in headless/background runs:
- Switch Light ↔ Dark in the Appearance dialog and confirm the native Windows title bar updates to match (`setTheme`).
- Resize the window by dragging the window edges between `900×600` and fullscreen.
