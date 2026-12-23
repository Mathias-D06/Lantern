---
status: done
---
# Phase 11 — A brain, and real constellations

The user's brief is `docs/research/phase-11-brief.md`, word for word; it is the spec, and this file says how it gets built.
Decisions are `Y1` onward in `docs/decisions.md`. Branch: `graph-shapes`. Fixtures only, never pushed.

## Stops
1. **Gate 1:** this plan, after Neon's review.
2. **Shape check:** pictures of the brain at 200, 400 and 1,500 pages, and of the sky at 2, 19, 50 and 120 clusters.
3. **Gate 2:** everything done, before merging into `main`.

## Tried before planning
Throwaway code; pictures in `docs/research/graph-shapes/trial-brain.png` and `trial-sky.png`.

| Question | Answer |
|---|---|
| Can a brain be made from code alone? | Yes. The outline and folds read as a brain from the side, front, top and back. No mesh file is needed so far. |
| Do cells alone show it? | Not at 200, because you see through to the far side. With the far side dimmed and a very faint surface, 150 to 1,500 all read. |
| Do regions stay in one piece and keep still? | Yes, by growing the brain page by page (below). From 200 to 1,500 pages, 1,282 of 1,300 additions moved nobody; each of the other 18 left at least 86% of the pages exactly in place. 1.8 s at 1,500 pages, in Node. |
| Are the star files as described? | Yes: 89 entries, bands of 24, 30, 21 and 14, seven wrapped figures, one unmatched star. |
| Can the sky be stable? | Yes, by replaying the pages in date order. Over 1,200 additions, no cluster changed unless it got the page itself. |
| Do figures fit without overlapping? | Yes, up to 400 clusters. 75% of the figure lines at 1,500 pages join pages that really link. |

## Shared foundation
**The whole graph reaches the styles (Y3).** Today a style sees only the visible pages. `prepare()` gets the full graph as well and
adds `data.whole`: every page oldest first (date, then id), its cluster, the links, and where each visible page sits in it. Homes,
figures and the brain threshold are worked out from `whole`. So `Show summaries` and the timeline only hide or show pages; nothing
moves, and nothing changes shape. The other five styles don't read it. `whole` keeps its identity while the vault's content is the same, the worker's results are kept per
`whole`, and the camera stays where it is when only the visible pages change. Bounds and scale come from `whole` too (Y9).

**A cluster's identity is its oldest page**, never its number.

| File in `app/src/graph/` | Holds |
|---|---|
| `invent.ts` (new) | `inventGraph(pages, clusters, options)`: one seeded generator for the demo, the bench and all new fixtures. The bench's own version goes. |
| `brain.ts` (new) | The shape as a signed distance: halves, lobes, folds, cerebellum, stem. No three.js. |
| `regions.ts` (new) | Which part of the surface each cluster owns, and each page's place. |
| `brain.worker.ts` (new) | Runs both, plus the faint surface's mesh, and returns plain arrays. |
| `figures.ts` (generated) | 89 real figures: name, stars, brightness, lines, rank. |
| `figures-cn.ts` (generated) | Chinese figures with three or more stars, without those that use mostly the same stars as a real one (the Plough, for example). |
| `assign.ts` (new) | Which cluster gets which figure, and the invented figures. |
| `figure-layout.ts` (new) | Which page is which star, the scattered stars, and where figures sit. |
| `tools/make_figures.py` (new) | The converter. It takes the folder with the downloaded files; it downloads nothing itself. |

## The brain
- **Switch:** `BRAIN_FROM` in `neural.ts`, compared with `whole` page count. Starts at 200; the shape check compares 150, 200, 300 and 400 and the
  lowest that reads wins. Below it, the code path is today's, untouched.
- **Shape:** blended ellipsoids for the lobes, a cut for the groove above the temporal lobe, and folds from waves of one length, which wind evenly
  like real ones. The cerebellum has finer, level folds.
- **Regions (Y4):** about 5,000 fixed places on the surface. Pages are replayed oldest first. A new page takes a free place in its cluster's region,
  near a page it links to. When the graph has grown 12% or a cluster appears, borders shift a little, starting from the previous arrangement, and only
  pages that lost their place move. A region that fills up earlier shifts then. Regions grow from one seed through neighbouring places, so each is always one connected patch. A cluster
  goes to the half it links to most; one too big for a half may cross over. When there are more pages than places, each place is split where it is, so
  nobody moves for it (Y10). Pages added with an old `created` date can rearrange more; that is reported, not prevented.
- **Cells:** centred in a thin layer under the surface. Size still means links; big cells keep neighbouring places free, and the scale of the brain
  is set so that no two overlap.
- **Seeing the near side only:** each cell and fibre knows which way its bit of surface faces, and dims when it faces away. That needs no solid
  brain in the middle. Clicks and labels skip the far side.
- **Dim extras:** background cells and fine surface fibres without colour, and a surface that shows only at its edges and in the folds, at a strength
  set at the shape check. None can be clicked. The amount comes from the existing `decoration` field.
- **Links:** short ones run just under the folds. Long ones dive inward and share a path with others between the same two regions. Those between halves
  cross through one place in the middle. They still end at their pages. Bundles are drawn curves, not simulated ropes.
- **Motion:** the current is cut to about a millimetre and the pull home is stiffer. Grab and throw keep working. A wave of firing spreads over the
  surface from where it starts, then down the bundles, under the same limits (two flashes a second per cell).
- **Forming shot:** at Ultra and Extreme, through the existing `establishing` field: 3 seconds, once per run, any input ends it. It counts
  as shown only when a brain was shown. On the timeline a page appears at its place instead of flying in.
- **If two look rounds still give a walnut:** I stop and propose a real mesh with its source, licence and size, and wait.

## The constellations
- **Figures:** each projected around its own centre, north up, east on the left. Serpens is two figures, "Serpens Caput" and "Serpens Cauda", so 89 real
  ones in all.
- **Who gets which (Y5).** Replaying the pages oldest first:
  1. In each size band (from 2, 5, 9 and 15 pages) a cluster aims for the most famous free figure of that band, or of the next smaller one with any left.
  2. It takes that figure at the first page that gives it enough pages for every star, and then keeps it for the rest of the band. Until then it
     keeps the one it has; a cluster of two starts with a two-star figure. Orion (23 stars) therefore comes at 23 pages, not at 15.
  3. Aiming locks nothing (Y8): if another cluster gets there first, this one aims for the next.
  4. With a stand-in (Chinese or invented), it takes a real one that has come free, the next time it gets a page.

  So a cluster can change only when it gains a page itself, and no figure ever has more stars than pages. "By oldest page", read
  literally, moved 91 clusters that hadn't grown during the same 1,200 additions.
- **Fame:** a short list by hand (Orion, Ursa Major, Scorpius, Cygnus, Leo, Cassiopeia, Crux and so on), then `rank`, then brightness.
- **Pages as stars:** the best-linked page takes the brightest star; the next ones fill the figure and are swapped while that joins more really linked
  pages. Hidden pages leave a dim star, drawn as scenery, that can't be clicked. The rest scatter inside the cluster's circle, clear of the lines.
- **Where figures sit:** one circle per cluster, sized by pages, pulled together by links and pushed apart until none overlap.
- **Invented figures:** a chain that wanders, sometimes with a branch, triangle or box, no crossing lines, redrawn if it's too like another. Seeded by the
  cluster's oldest page. At two stars all figures look alike; brightness and angle are all that can differ.
- **Lines:** thin and even for the figure. Real links appear for the page in focus only, brighter and curved, over the figure. The style's description becomes
  "Each cluster is a constellation. Its lines join pages of one cluster; open a page to see its real links."
- **Names:** `StyleInfo` gets an optional `notes(whole)`: a name per cluster and whether it's invented. The legend shows "Orion · salt-ferry"
  with the cluster name stronger, and "invented" after an invented one (Y6). Labels by the figures use the engine's existing label layer, so they never cover page
  names. With many clusters, small figures' names appear on zooming in. The legend scrolls when it's long.
- **Dark:** star colours vary slightly around the cluster colour, inside the 12-degree limit. **Light:** names in spaced capitals, a dotted boundary, finely ruled lines, from `atlas.ts`. The
  capitals are drawn into the sheet, not with the label layer.

## Data and licences
No package, no CSP change. The downloaded files stay out of the repo; the generated modules go in, with their notices in `THIRD-PARTY.md` and a
**Credits** section at the bottom of the style panel.

| What | Origin | Licence |
|---|---|---|
| Real figures | d3-celestial 0.7.35 (https://github.com/ofrohn/d3-celestial), whose readme names the IAU's constellation page with changes by its author. The IAU says its charts were made with Sky & Telescope, with line patterns by Alan MacRobert (https://web.archive.org/web/20201231152845id_/https://www.iau.org/public/themes/constellations/; the live page is down). | BSD-3-Clause for the file; the IAU's charts are CC BY 3.0. Both only ask for credit. |
| Star brightness | d3-celestial, from the XHIP catalogue (VizieR V/137D) | BSD-3-Clause for the file |
| Chinese figures | d3-celestial, from Stellarium's Chinese sky culture (https://raw.githubusercontent.com/Stellarium/stellarium-skycultures/master/chinese/description.md) | **CC BY-SA**, though d3-celestial labels its copy BSD |

**The Chinese figures (Y7): approved by the user at Gate 1.** Using them is fine. If you ever publish Lantern, that one file must be credited and stay under CC BY-SA;
your own code isn't affected. It is a separate module so it can be left out. Without it, invented figures start at the 90th cluster.

## A way to see it
`lantern.exe --demo 1500`, or `--demo 1500,120` for 120 clusters. It turns test mode on, so saved settings aren't touched, and the pages
are invented in the window: no vault is opened, read or written, even if `--vault` is given. Out-of-range numbers are limited to 1-10,000 pages and 1-400 clusters, never more clusters than pages.

## Tests
- **Vitest:** everything the brief lists under Tests, on `inventGraph` fixtures either side of the threshold; 1, 2, 19, 50, 88, 89, 90, 120 and 400 clusters; clusters
  of 1 to 4 pages; one of 1,209. "Move only slightly" means: of the additions from 200 to 1,500 pages, at least 95% move nobody, and no single one moves more than 20% of the pages.
- **Tests that a wrong shape would fail:** the gap, the four lobes, the notch above the cerebellum and the depth of the folds measured on the shape, so that a sphere fails; the best-linked page on the
  brightest star; more joined lines after swapping than before; invented figures neither cross themselves nor repeat; wrapped figures keep their line lengths; hidden stars can't be
  picked; `--demo` limits.
- **Converter:** Python tests on a tiny made-up input (wrap-around, two pieces, a star with no match).
- **`graph-styles.mjs`:** both styles at all five presets, on both backends, with everything in "Must not break"; summaries on and off keeps every page in place.
- **`graph-cdp.mjs`:** the packaged app with `--demo`, no vault read, saved settings the same before and after; times.
- **Real clustering:** pages added one at a time to the 150-page fixture with `build_graph.py` clustering each time, counting changes. A page can truly change which cluster others belong to, so
  this is reported, not promised to be zero. In the trial, over 130 additions, it happened 3 times and one constellation changed without its cluster growing.

## UI testing (Cua Driver)
1. **Layers:** the automated tests above first, then click-throughs on the packaged app.
2. **Scenarios:** 34 to 41 as written in the brief, added to `app/tests/ui-scenarios.md`.
3. **Never press:** "Open original", external links, "Change vault", "Choose vault", or anything outside the Lantern window.
4. **Foreground only, for the user:** recognisable at a glance, how the forming shot feels, grabbing and throwing, the desktop's speed. A black
   picture of the canvas means a foreground check, not a failure.
5. **Hooks:** `data-graph-shape` (`cells` or `brain`) and `data-graph-figures` (`real/chinese/invented`), the same in `lantern.log`, with the layout time.

## Speed
The Phase 10 targets hold, and the brief's table is what we stay close to. Layout runs in a worker; at 1,500 pages opening a style takes
no more than 0.5 s longer than now, and at 10,000 it still opens. The brain's layout replaces today's force layout, which takes about 2 s at 1,500 pages, instead of adding to it. If a target can't be met, I bring the measurement.

## Judging the look
As the brief says: silhouette in grey first, then photos and MRI tracts from four sides; seven constellations beside a real chart; two rounds each, dark and light, Low
and Extreme, with a list of what still looks wrong after each. Reference pictures are linked with their licences, not copied into the repo.

## Who builds what
- **Neon, isolated:** the plan review, the code review, and `make_figures.py` with its tests.
- **Claude:** everything else. The shape, regions and assignment already work as trials.

## Steps
1. `whole`, `invent.ts`, `--demo`, fixtures, hooks.
2. Converter and data modules, notices, credits.
3. Brain shape and regions into Neural, plain materials.
4. Assignment and layout into Constellation, plain materials.
5. **Shape check.** Stop.
6. Brain: links, firing, extras, camera, forming shot; two look rounds.
7. Constellation: names, legend, focus links, dark and light finish; two look rounds.
8. Full tests, laptop times, packaged app, Cua Driver 34-41, gallery.
9. Neon's code review, report. **Gate 2.** Stop.

## Risks
| Risk | Answer |
|---|---|
| The surface makes it a solid brain with dots on it | Shown only at edges and folds; judged with the surface off as well as on. |
| 10,000 pages: the layout is too slow | Borders are always worked out on 5,000 places; only the pages' own places get finer. |
| Bundles tangle or cost too much | Paths are shared per pair of regions; `cordPoints` already sets the detail. |
| Figures too small to read at 120 or more clusters | Zoom brings out names and small figures; the shape check includes 120. |
| Reclustering moves pages between clusters | Identity by oldest page limits it; measured and reported. |

## Done means
The brief's list: both pass at a glance in dark and light at Low and Extreme; tests and speed targets hold; Neon's points answered; before and after gallery and the chart comparison; a report with the demo command.

## Report (2026-12-23)

**See it:** `app\src-tauri\target\release\lantern.exe --demo 1500`, then `Graph`. `--demo 1500,120` gives 120 clusters. It opens an invented vault, never yours, and saves
nothing over your settings. Pictures: `docs/research/graph-shapes/README.md`.

**Built**
- **Neural:** from 200 pages on, the cells lie on a human brain. Each cluster is a region of its own, long links run through the inside in bundles, waves of firing
  cross the surface, and the first opening gathers loose cells into the brain. Below 200 pages it looks as it did.
- **Constellation:** every cluster of two pages or more gets a real constellation, then a traditional Chinese one, then an invented one that says so.
  The names stand in the legend, by the figures at night, and engraved in the sheet by day. An open page's real links are bright arcs.
- **Hidden pages** keep their place: turning summaries on or off moves nothing.
- **`--demo`**, and the shape and figures in `data-graph-*` and `lantern.log`.
- **No new dependency or CSP change.** Two data modules: `figures.ts` (d3-celestial, BSD) and `figures-cn.ts` (CC BY-SA), credited in the style panel.

**Checked**
- Vitest 240, Python 158, cargo 9, themes 18.
- **Neon's code review:** ten points, nine accepted and fixed with tests, one rejected after measuring (Y25 to Y34). The worst was a crash with one visible page among 200 or more.
- `graph-styles.mjs`: every job for every style. New job `shapes`: both styles at five presets on WebGPU and WebGL2, summaries on and off, hidden stars, the 200-page
  threshold, the opening shot, 400 clusters in the legend. Memory stays steady when switching styles with the brain and the sky, dark and light.
- `graph-cdp.mjs`: the packaged app with `--demo`: no vault opened, reads refused, saved settings unchanged, also without `--test-mode` and with a `--vault` beside it.
- Cua Driver on the packaged app: 34 to 41, every picture looked at; 34, 35, 37, 39 and 40 again after the review's fixes.
- Orion, Ursa Major, Cassiopeia, Scorpius, Leo, Cygnus and Crux beside the IAU's charts: same shape and orientation, none mirrored.

**Speed (laptop, 1,500 pages, GPU ms):** every limit from Phase 10 holds. Constellation is close to the brief's table. Neural isn't: 27.0 at Extreme where the table says
22.6, and about 1 to 2 ms more at the other presets, because the brain adds a see-through surface and the bundles. **New target for Neural, approved at Gate 2:** 4 / 11 / 12.5 / 19 / 28 ms.
Nothing was cut to reach the old one.

**Known faults**
- A new page alone moves nobody else, but `build_graph.py` clusters the whole wiki again each time. When that shifts even one old page to another cluster, about six constellations can
  swap and much of the brain can move at once. It happened at 3 of 130 additions on the small fixture and at 16 of 130 on one with few links (measured before the review's fixes). A fix would be to remember
  who had which figure and place, which means saving something per vault; it isn't in this plan.
- The legend can cover a figure's name at the bottom left.
- 7 % of the links pass more than 3 mm outside the brain's surface, all between its separate parts.

**Not checked, for you**
1. Whether both are recognisable at a glance, and how the opening shot feels.
2. Grabbing and throwing cells on the brain.
3. ~~The desktop's speed, for Phase 10 and now this.~~ Measured on 2026-12-23: every target met; the brain takes 5.4 ms at Extreme, the sky 3.8 (`docs/research/graph-gallery/extreme/README.md`).
4. Fullscreen.

## Roadmap entry

- [ ] **Phase 11 — A brain, and real constellations** · `todo`
  Neural arranges its cells into a human brain once the graph is big enough, with clusters as regions and links as white matter; Constellation gives every cluster a real constellation from bundled star data, then a traditional Chinese or an invented one; both stay put as pages are added; one command opens an invented vault of any size. Built on the `graph-shapes` branch, with a shape check before polishing.
