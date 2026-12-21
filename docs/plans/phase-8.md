---
status: planned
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
- **Out (Phase 9):** any change to `app/`, `build_graph.py` or `vault/`; the style picker, quality presets with
  auto-downgrade, the token interface for styles, UI overlays and focus mode, 2D fallback, launch flags, Cua
  Driver click-throughs on the packaged app.

## Steps (stops marked ■)
1. **Fixtures (F2, F3).** `tools/tests/make_graph_fixtures.py`, fixed seed, writes
   `app/fixtures/graphs/graph-{small,medium,large}.json` (150 / 1,500 / 10,000 nodes): `graph.json`'s schema
   plus `created`; types in roughly the real mix; 6–12 groups; power-law links (a few hubs, many leaves, about 3
   links per node); clusters from `build_graph.clusters_of` (so they're real modularity clusters) or, if that is
   too slow at 10,000, from the generator's own planted communities; dates spread over 3 years with `updated ≥
   created`; fake titles from a word list. Small and medium committed; large git-ignored (`app/fixtures/graphs/.gitignore`).
   Test `tools/tests/test_graph_fixtures.py`: same bytes on two runs, keys = `build_graph.py`'s keys plus
   `created`, every link endpoint exists, cluster and group lists match the nodes. Commit.
2. **Research (F4).** Two halves at once:
   - *Neon* (isolated hand-off `phase-8-research-styles`, network limited to `github.com`,
     `raw.githubusercontent.com`, `threejs.org`, `tympanus.net`, `obsidian.md`, `npmjs.com`, `observablehq.com`,
     `shadertoy.com`, `dribbble.com`, `behance.net` plus web search): at least 12 visual styles (neural, galaxy,
     black hole, constellation, mycelium, bioluminescent ocean, orrery, lantern festival, and 4 or more found in
     real projects), and prior art (Obsidian 3D graph plugins, nashsu/llm_wiki, Neomas, open-source "second
     brain 3D" builds): what each does well and badly. Every page it cites is saved (`curl.exe -sL`, logged
     with url, file, size); only saved pages are cited; a domain it can't reach goes on a list for me.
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
   click to focus and fly in, search that flies to a note, reduce motion) and the bench harness. Each style is
   one module behind one interface: `nodes`, `links`, `background`, `postprocessing`, `layout` tweaks, `camera`
   defaults, `setQuality(level)`, `dispose()`. A style switcher on the page; switching disposes everything of
   the old style (checked by counting renderer resources). One commit per style.
4. **Bench and gallery (F5, F6, F8).** `prototypes/graph-styles/bench.html` runs each style × size for about
   10 s (median fps, 1 % low, frame time, JS heap, draw calls), shows a table, offers **Download results**
   (JSON) and **Record 8 s** (`.webm`). I run headless Edge (Playwright, `playwright-core`) for smoke checks:
   every style loads with no WebGL errors, and screenshots at a fixed seed and camera. You run the bench on the
   desktop and laptop and save the JSON into `docs/research/graph-gallery/bench/`; you record the clips on the
   desktop. `docs/research/graph-gallery/README.md` compares the styles with both machines' numbers against the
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
console or WebGL errors, a canvas that isn't blank, switching styles leaves no old resources, reduce motion stops
pulses and drift). `tools/waymark.py check` clean.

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
