---
status: building
---
# Phase 8 — Graph visual styles: research and prototypes

You want the graph to look and feel spectacular (notes as neurons firing, stars in a galaxy, stardust round a
black hole) as switchable styles. This phase finds and tests the styles; Phase 9 builds the chosen ones into
the app (F1). Grill decisions are F1–F9 in `docs/decisions.md`. Fake data only: every prototype, screenshot,
benchmark and gallery image uses the fixture graphs, never `vault/` (F3).

## Where things stand
- `graph.json` (Phase 4) holds id, title, type, group, cluster, links_in/out, sources, updated; no `created`
  (pages have it in frontmatter) and no layout.
- The app (Phase 5) draws the graph with `3d-force-graph`; Phase 7 added theme tokens the graph reads
  (`--graph-bg`, `--graph-link`, `--graph-selected`, `--palette-0..7`, `--group-0..7`), a repaint on theme change,
  an idle pause (0.15 % CPU), a Pages list beside the graph and seeded layouts in `--test-mode`.

## Scope
- **In:** fixture graphs; research report; 4–6 prototypes; a benchmark page; a gallery with screenshots,
  recordings and fps numbers; Neon's review of the prototypes; your style picks.
- **Out (Phase 9):** any change to `app/src/`, `app/src-tauri/`, `build_graph.py` or `vault/` (the fixtures go in
  `app/fixtures/graphs/`, beside the app's other fixtures); the style picker, quality presets with
  auto-downgrade, the token interface for styles, UI overlays and focus mode, 2D fallback, launch flags, Cua
  Driver click-throughs on the packaged app.

## Steps (stops marked ■)
1. **Fixtures (F2, F3).** `tools/tests/make_graph_fixtures.py`, fixed seed, writes
   `app/fixtures/graphs/graph-{small,medium,large}.json` (150 / 1,500 / 10,000 nodes): `graph.json`'s schema
   plus `created`; types in roughly the real mix; 6–12 groups. Links come from **planted communities** (P4): hubs,
   a few bridges between communities, source-summary leaves, power-law degrees, about 3 links per node. Clusters:
   `build_graph.clusters_of` on small and medium (real modularity clusters); on large it is O(N²) (Neon measured
   0.33 s at 500 nodes, so minutes at 10,000), so large uses the planted communities, numbered and named by
   `build_graph`'s own rules (size descending, then name; named after the best-linked member). Dates spread over
   3 years with `updated ≥ created`; fake titles from a word list. Small and medium committed; large git-ignored
   (`app/fixtures/graphs/.gitignore`) and rebuilt by the script; the bench bundle (step 4) inlines all three, so
   the desktop needs no copy of the repo.
   Test `tools/tests/test_graph_fixtures.py`: same bytes on two runs (small and medium; large checked once for
   shape), keys = `build_graph.py`'s keys plus `created`, every link endpoint exists, cluster and group lists
   match the nodes. Commit.
2. **Research (F4).** Two halves at once:
   - *Neon* (isolated hand-off `phase-8-research-styles`): at least 12 visual styles (neural, galaxy, black
     hole, constellation, mycelium, bioluminescent ocean, orrery, lantern festival, and 4 or more found in real
     projects), and prior art (Obsidian 3D graph plugins, nashsu/llm_wiki, Neomas, open-source "second brain 3D"
     builds): what each does well and badly. **Network (P2):** the first step is a probe of one URL with
     `curl.exe` and with its `read_url_content` tool, recorded in RESULT.md; then only these domains:
     `github.com`, `api.github.com`, `raw.githubusercontent.com`, `*.github.io`, `threejs.org`, `tympanus.net`,
     `obsidian.md`, `registry.npmjs.org`, plus web search to find URLs. Dribbble, Behance, Shadertoy, Observable
     and npmjs.com pages are bot-gated, so Neon lists any it wants and I open them. Every cited page is saved
     under `handoffs/<folder>/cache/` (in `may_write`, git-ignored) and logged (url, file, size); only saved
     pages are cited. The brief gives the output schema (the style table's columns below) and Lantern's
     constraints: light and dark themes read the same tokens, Classic uses the Okabe–Ito palette, no remote
     assets (the app's CSP), a desktop RX 9070 XT and a laptop with integrated graphics. If no fetch works in
     the sandbox, Neon stops at the probe and I do its half.
   - *Me:* at least 10 interaction styles; rendering approaches (3d-force-graph / react-force-graph with custom
     objects and bloom, plain Three.js with instancing and shaders, sigma.js, cosmos.gl, regl, WebGPU) for this
     job; how the black-hole look is done (screen-space lensing, ray-marched disc) and its fps cost.
   - *Then:* I open every URL Neon cites, note each licence (MIT, Apache, GPL…), and merge both halves into
     `docs/research/graph-visuals.md`: a table per style (looks, interactions it suits, readability at 150 /
     1,500 / 10,000 nodes, technique, estimated cost, references with licences, build effort), the interaction
     and rendering comparisons, and a shortlist of 4–6 styles with reasons. No GPL code is copied without your
     yes. Commit.
   - ■ **Stop 1:** you approve the shortlist, and the prototype installs it needs (listed with sizes).
3. **Prototypes (F7).** `prototypes/graph-styles/`: Vite + plain TypeScript, own `package.json`.
   `common/` holds the fixture loader, one interaction layer (orbit/fly camera, hover highlight of neighbours,
   click to focus and fly in, search that flies to a note, reduce motion) and the bench harness. **Each style
   is a renderer adapter (P1)**, because a style may own its whole renderer (a cosmos.gl context, a lensing
   pass with its own render targets): `mount(container, ctx)`, `setData(graph)`, `setState({hover, selected,
   neighbours, colourMode, palette, mode, reducedMotion})`, `update(dt, t)`, `resize(w, h, dpr)`,
   `pick(x, y) → id | null` (on undistorted positions, so lensing never breaks picking), `flyTo(id)`,
   `setQuality(level)`, `getStats()` (draw calls, triangles, textures, contexts), `dispose()`. The shared layer
   owns the data, input, search and state; the adapter owns drawing and camera. A style switcher on the page;
   switching disposes everything of the old style, checked by `getStats()` and by counting live WebGL
   contexts. **Idle sleep (P5):** the loop stops when the window is hidden, or when Reduce motion is on (or the
   style is static) and nothing has moved or been touched for 2 s; the bench turns sleep off. Each style also
   gets a light-mode look from the Classic light tokens, or is marked dark-only, as Aurora is. One commit per
   style.
4. **Bench and gallery (F5, F6, F8).** `prototypes/graph-styles/bench.html` runs each style × size × quality
   as: load and shader compile (timed, not scored), layout settling (timed, not scored), 2 s warm-up, then 10 s
   of a scripted orbit with hover changes, scored (P3). It records P50 / P99 frame time, CPU time per frame,
   display refresh rate and device pixel ratio, `renderer.info` (draw calls, triangles, textures), JS heap
   (Edge rounds it; VRAM isn't visible to a page), the preset used and the user agent. F8 is read in frame
   time: "60 fps median" = P50 ≤ 16.7 ms, "45 fps 1 % low" = P99 ≤ 22 ms, "30 fps" = P50 ≤ 33.3 ms, because
   `requestAnimationFrame` is capped at the display's refresh rate and a 59.8 fps reading is a pass. It shows a
   table and offers **Download results** (JSON); **Record 8 s** (`.webm`) is a separate run so recording
   doesn't skew the numbers. The bench is built as one self-contained HTML file (fixtures inlined) so it opens
   on a machine with no repo or Node. I run headless Edge (Playwright, `playwright-core`) for smoke checks:
   every style loads with no WebGL errors, and screenshots at a fixed seed and camera, in dark and light. You
   run the bench on the desktop and laptop and save the JSON into `docs/research/graph-gallery/bench/`; you
   record the clips on the desktop. `docs/research/graph-gallery/README.md` compares the styles with both machines' numbers against the
   targets (F8), marking any that fail.
5. **Neon review** of the prototypes (isolated, review only): visual quality, readability, performance problems.
   ACCEPT/REJECT each point in `docs/decisions.md`, fix what's accepted.
6. ■ **Stop 2 = Gate 2:** you pick the styles for Phase 9. This record goes to `done`.

## Files created
`tools/tests/make_graph_fixtures.py`, `tools/tests/test_graph_fixtures.py`, `app/fixtures/graphs/`
(`graph-small.json`, `graph-medium.json`, `.gitignore`), `docs/research/graph-visuals.md`,
`docs/research/graph-gallery/` (README, screenshots, clips, `bench/*.json`), `prototypes/graph-styles/`
(`package.json`, `vite.config.ts`, `index.html`, `bench.html`, `common/`, `styles/<style>/`, `tests/smoke.mjs`),
hand-off folders. AGENTS.md: a Map row for `prototypes/` (fixtures only, Delegate: yes) and `docs/research/` as a
`docs/` extra in `docs/GUIDE.md`.

## Installs (asked at Stop 1, with sizes)
Into `prototypes/graph-styles/node_modules/` (git-ignored) only, likely `vite`, `typescript`, `three`,
`3d-force-graph`, `postprocessing` or three's own `EffectComposer`, and whatever the shortlist needs (for example
`cosmos.gl` for 10,000 nodes). `playwright-core` drives the installed Edge; no browser download.

## Tests and checks
Python: the fixture test, and the existing suite unchanged. Prototypes: `tests/smoke.mjs` (each style loads, no
console or WebGL errors, a canvas that isn't blank, switching styles leaves no old resources or extra WebGL
contexts, reduce motion stops pulses and drift, `pick` returns the node under a known screen point). `tools/waymark.py check` clean.

## UI testing (Cua Driver)
Not used in this phase: the prototypes are browser pages, so Playwright covers them, and fps needs your
foreground run. The Cua Driver click-throughs your brief lists (switch every style, click a node, search,
presets, reduce motion, 2D and list views, time scrubber, restart restores the style) need the packaged app
and are planned in Phase 9's `app/tests/ui-scenarios.md`. Foreground-only and yours here: the bench runs on both
machines and the recordings.

## Neon's parts
Research half (step 2) and the prototype review (step 5), both isolated hand-offs; plus this plan's review and
the phase's code review as in the loop. Neon builds no prototype.

## Done means
Fixtures and their test committed; the research report with a URL for every claim and a licence for every
source; 4–6 prototypes meeting the interface; the gallery with your bench numbers from both machines and the
recordings; Neon's review resolved in `docs/decisions.md`; your style picks logged; `vault/` and `app/src/`
untouched.

## Roadmap entry

- [ ] **Phase 8 — Graph visual styles** · `todo`
  Research graph visual and interaction styles, prototype a shortlist of 4-6 on fixture graphs only, benchmark them on both machines, and pick the styles Phase 9 builds into the app. Neon researches and reviews.
