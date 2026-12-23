---
status: done
---
# Phase 9 — Graph styles in the app

Builds the six styles picked at Phase 8's Gate 2 (F12) into Lantern's graph view, with the interaction, quality,
comfort and layout work the user's brief asks for. The user is away and handed over every decision for this phase
(E0); each one is logged as E1–E16 in `docs/decisions.md` for them to overturn.

## Where things stand
- `app/src/GraphView.tsx` wraps `3d-force-graph`: one look, no labels, a Pages list beside it.
- `prototypes/graph-styles/` has a renderer-adapter interface and the six styles, all within the speed targets.
- The user's real graph is tiny (3 pages today) and the fake vault has 15. The prototypes were tuned at 150–10,000,
  so **every style must also look right at 1, 3 and 15 pages** (E2).
- `--graph-bg` is transparent in Glassmorphism, which a WebGL style with bloom can't use.

## Scope
- **In:** the style system and six styles plus a flat 2D map; the picker, quality presets and auto-downgrade; labels;
  search and page links that fly the camera; keyboard control; list view; timeline; focus mode; `created` in
  `graph.json`; launch flags and test hooks; fixes to the weak spots Phase 8 noted (N6); removing `3d-force-graph`
  and `prototypes/`.
- **Out:** shortest path between two notes, minimap, cluster collapse, first-person camera, group filters, recording
  clips, and anything that writes to the vault.

## Design

### Files (`app/src/graph/`)
| File | Holds |
|---|---|
| `types.ts` | `StyleAdapter`, `Data`, `ViewState`, `Tokens`, `Quality` (from the prototype; how much the timeline shows is part of `ViewState`) |
| `data.ts` | `prepare(graph)`: nodes sorted oldest first, links by their newest end, neighbours, ages, `shownAt(data, day)` |
| `layout.ts`, `layout.worker.ts` | The seeded layout in a worker (a real file: the CSP allows `'self'`, not `blob:`), cached for the run |
| `tokens.ts` | Reads the theme's tokens; a dark-only style reads the theme's dark set |
| `three-style.ts`, `points.ts` | The shared three.js base |
| `registry.ts` | One line per style: id, name, description, dark-only, suggested theme, `make` |
| `settings.ts` | The saved style and quality; launch flags; a separate key in test mode |
| `governor.ts` | Pure logic: frame times in, "step down" out |
| `engine.ts` | The render loop, sleep, picking, labels, keyboard camera, timeline cut, stats. No React |
| `styles/*.ts` | `constellation`, `galaxy`, `blackhole`, `neural`, `lantern`, `topographic`, `flat` |

React: `GraphView.tsx` (canvas, toolbar, Pages list), `GraphStylePanel.tsx` (the picker), `GraphTimeline.tsx`, `GraphList.tsx`.

**Adding a style = one module plus one registry line.** The engine never names a style.

### Behaviour
1. **Styles.** Default Neural. A picker panel lists each with a line of description, "Dark only" where it applies, and
   its suggested theme with a button to use it. Applied live, saved in `lantern.graph`. A dark-only style in light
   mode keeps a dark canvas; the panels round it stay light.
2. **Flat map (`flat`).** Canvas 2D, no WebGL: the readable fallback. Used by itself, with a notice, when WebGL2 can't
   start or its context is lost and doesn't come back.
3. **Quality.** Auto (default), Low, Medium, High, Ultra. Auto starts at High and steps down while the median frame
   time stays over 24 ms (or 1.4 times the screen's own frame gap, if that's longer), then remembers the level it settled on. A chosen preset also steps down if the median stays
   over 33 ms, for this run only. Either way a notice says so and offers "Keep High". Frames while the window is
   hidden, unfocused or throttled, gaps over 250 ms, and the first second of a style or preset are never judged.
4. **Timeline.** Off by default. A slider over the `created` dates with Play/Pause and step buttons; pages and links
   appear in date order. Data is sorted by date, so a cut is a prefix of both
   lists, not a rebuild. The cut is a date, so a vault reload keeps it. Choosing a page that isn't shown yet ends the cut.
5. **Labels.** The open page, the pointed-at page and its neighbours, then the best-linked pages on screen that don't
   overlap, up to 24: zooming in brings deeper pages up. HTML text, so it's readable and themed.
6. **Camera.** Choosing a page anywhere (graph, list, search, page links, dashboard) flies to it. Buttons for zoom in,
   zoom out and reset; the canvas takes focus: arrows orbit, `+`/`-` zoom, `0` resets, `N` and `P` walk the open
   page's neighbours (letters, not brackets: those need AltGr on many keyboards), `Enter` opens, `Esc` clears. These keys only work while the canvas has focus.
   Picks on the dashboard and in search open the page where the user is; they don't switch to the graph.
7. **Layout.** The Pages list collapses. Under 1200 px it steps aside while a page is open. A **List** view shows every
   page as a table (title, type, group, cluster, links, created) with the canvas unmounted. **Focus mode** (`F`)
   hides the top bar, list, legend and toolbar; `Esc` or its button leaves it, before `Esc` does anything else.
8. **Comfort.** Reduce motion stops drift, pulses, twinkle and camera easing. The checkbox is repeated in the picker,
   so moving content can be stopped where it's seen. The loop stops when hidden, sleeps when nothing moves, and drops
   to 30 fps after 20 s without input.
9. **Hooks.** `--graph-style <id>`, `--quality <preset>`, a stats overlay, `aria-label`s, `data-graph-*` attributes on
   the canvas wrapper, and a `log_line` command that writes WebGL failures, style changes and downgrades to
   `lantern.log`.

### Data
`build_graph.py` adds `created` to each node (additive, `version` stays 1). A graph without it still opens: `updated`
stands in. The date is the page's own frontmatter, which lint already checks. `app/fixtures/vault/graph/graph.json` and the real, generated `vault/graph/graph.json` are rebuilt;
nothing else under `vault/` changes and `vault/raw/` is never touched.

### Weak spots to fix (N6)
Lanterns too small at the home camera; black-hole notes not grouped by cluster; topographic lighting fixed to the
camera and pins snapped to grid cells; light-mode answer for the dark-only styles (above).

### Installs
`three` 0.188.0, `d3-force-3d` 3.0.9 and `@types/three` 0.188.0 as direct, pinned dependencies: the versions approved
in F11, all MIT. `3d-force-graph` is removed.

## Who builds what
- **Claude:** data, engine, settings, governor, flat map, React UI, Rust flags, tests.
- **Neon (isolated hand-off):** the three weak-spot styles (`lantern`, `blackhole`, `topographic`), after Claude has
  ported them unchanged, against the 3-, 15- and 1,500-node fixtures.

## Steps
1. `created` in `build_graph.py`, tests, fixtures, the rebuilt graph.
2. `app/src/graph/`: port the shared code and the six styles; the timeline cut; the flat map; settings, governor, engine.
3. `GraphView` on the engine; `3d-force-graph` out; view tests moved to a fake adapter.
4. Neon: the three weak-spot styles, in parallel with 5.
5. Picker, quality notice, timeline, list view, focus mode, keyboard, flags, `log_line`.
6. Browser tests, packaged-app tests, screenshots of every style in the app, fixes.
7. Neon's code review of the whole diff.
8. `prototypes/` removed (F9), docs updated, the report.

## Tests
- **Python:** `created` in the graph, the same bytes every run.
- **Vitest:** `prepare` (order, `shownAt`, missing dates), settings (parse, flags, test key), governor (steps down,
  ignores gaps, never judges unfocused frames, keep pins), registry (every style complete, ids unique, no style named
  in the engine), engine with a fake adapter (one frame loop, sleep, hover to focus set, disposal), views (picker, list,
  focus mode, timeline, hostile titles stay text in labels).
- **Browser (`app/tests/graph-styles.mjs`, headless Edge, mocked Tauri calls):** each style × 3, 15 and 1,500 pages:
  no console errors, one WebGL context after each switch, a canvas that isn't blank, `pick` round-trip, sleep under
  reduce motion, timeline cut, each theme's background.
- **Packaged app (`app/tests/graph-cdp.mjs`):** the scenarios below through WebView2's debug port, with frame times.

## UI testing (Cua Driver)
1. **Layers:** as above; the packaged run covers what only the real app shows (CSP, worker, flags, restart, log).
2. **Scenarios 18–27** in `app/tests/ui-scenarios.md`: switch every style; click a page; search; change quality;
   reduce motion; flat map and list; timeline end to end; focus mode; restart keeps style and quality; flags don't save.
3. **Never press:** "Open original", external links, "Change vault", "Choose vault", anything outside the window.
4. **Foreground-only, left to the user:** how smooth it feels, and the desktop's real frame rate in the app (F14).
5. **Hooks:** listed under Behaviour 9.

## Done means
All tests pass; every style renders in the packaged app at 3, 15 and 1,500 pages with no errors; median frame time in
the packaged app on the laptop is at most 33.3 ms at 1,500 pages; nothing is left behind on a switch; the last style and
quality survive a restart; Neon's review is answered; `prototypes/` is gone; the report is written.

## Report (2026-12-22)

Every decision below was made by Claude while the user was away (E0); each is in `docs/decisions.md` to overturn.

**Built**
- One data layer (`app/src/graph/data.ts`), one interaction layer (`engine.ts`) and seven style modules: Neural (the
  default), Galaxy, Black hole, Lantern festival, Constellation, Topographic and a flat 2D map. A new style is one
  module and one line in `registry.ts`.
- The style panel: live switching, Low to Ultra, Auto that steps down when frames are slow and says so, reduce motion,
  and a suggested theme per style. Style and quality are saved.
- Clicks, search and links fly the camera to a page; names on the map; keyboard control; a list of the same pages; a
  timeline from the first page to today; a focus mode; the 2D map when 3D can't start.
- `created` on every page in `graph.json`; `--graph-style` and `--quality`; the app's log names each style it draws.
- Removed: `3d-force-graph` and `prototypes/` (its last commit is `4958e04`).

**Files:** `app/src/graph/` (all new), `GraphStylePanel.tsx`, `GraphTimeline.tsx`, `GraphList.tsx`, a rewritten
`GraphView.tsx`, the tests `graph-styles.mjs`, `graph-cdp.mjs` and `launch-app.mjs`, and pictures in
`docs/research/graph-gallery/app/`.

**Checked**
- Vitest 91, cargo test 9, Python tests 149.
- `graph-styles.mjs` (headless Edge): every style at 1, 3, 15 and 1,500 pages, six theme and mode pairs, a 900 x 600 window.
- `graph-cdp.mjs` and `themes-cdp.mjs` (the packaged app): every style, a restart, the launch flags, all themes.
- Cua Driver on the packaged app: scenarios 18-25, with a screenshot of each step looked at. 26 and 27 by `graph-cdp.mjs`.
- Frame times in the packaged app on the laptop, 1,500 pages (1,103 drawn), High, camera turning: median 12.8-12.9 ms
  and P95 13.1-13.2 ms in every style (`bench/app-laptop.json`). All seven read the same, so this is most likely the
  screen's pace and can't rank them. The limit was 33.3 ms.

**Neon:** plan review E17-E22 (five accepted, one in part), style polish E29 (all seven fixes kept), code review
E30-E37 (six accepted, two in part).

**Not checked, for the user**
1. How smooth each style feels: a measured frame time isn't the same as looking at it.
2. The desktop: the app hasn't been run there, so F14 is confirmed on the laptop only.
3. The real vault: every test used invented pages. The real one has 3 pages, a size that was tested.
4. A real screen reader, and a real graphics driver reset (only a simulated one).
5. The first read of 1,500 brand-new files took about 11 s once; repeat reads take under half a second. Cause unknown.

**Phase 10:** not needed. Everything in the brief's Phase C is built; what's left is the list above, and the ideas in
E15 (shortest path, minimap, cluster collapse, first-person camera, filters) are extras nobody has asked for.

## Roadmap entry

- [ ] **Phase 9 — Graph styles in the app** · `todo`
  One data layer, one interaction layer and swappable style modules; a live style picker saved as a preference; Low/Medium/High/Ultra presets with a measured default and auto-downgrade; colours from the theme tokens with a suggested theme pairing per style; page panel, search and dashboard beside or over the graph, focus mode; reduce motion, 2D fallback, list view, keyboard navigation; `created` in `graph.json`; test hooks and Cua Driver click-throughs. Removes `prototypes/` at the end (F9).
