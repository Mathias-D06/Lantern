# Lantern Phase 11: a brain made of neurons, and real constellations

Two changes to the graph styles built in Phase 10:

1. **Neural:** once there are enough pages, the neurons arrange themselves into the shape of a human brain.
2. **Constellation:** each cluster becomes a real constellation, such as Orion or Cassiopeia. When there are more clusters than real constellations, more are added so there's always one for each.

A person who has never seen Lantern should say "that's a brain" and "that's Orion" without being told.

## How to run it

**First, Phase 10.** It's stopped at Gate 2 on `graph-extreme`. If I haven't approved it yet, ask me that one question before anything else. Don't take this prompt as the approval.

Then read `AGENTS.md`, `docs/GUIDE.md`, `docs/plans/phase-10.md`, `app/src/graph/styles/neural.ts`, `app/src/graph/styles/constellation.ts`, `layout.worker.ts`, `physics.ts`, `sky.ts` and `atlas.ts`. Create `docs/plans/phase-11.md` with its roadmap entry and run the usual `/lantern-next` loop on a new branch, `graph-shapes`. Keep the grill short, because most decisions are below. Log them in `docs/decisions.md`.

Stop for my approval at:

- **Gate 1:** the plan, after Neon's review.
- **Shape check:** pictures of the brain at 200, 400 and 1,500 pages, and of the constellations at 2, 19 and 50 clusters, plus one graph with more clusters than real constellations. Do this once the shapes are right and before polishing.
- **Gate 2:** before merging.

Use Neon through isolated hand-offs for the plan review, the code review and well-bounded pieces such as the brain's shape function or the constellation data converter. Never push. Fixtures only, never my real vault.

---

## Part 1: the brain

### Today
Neural uses the shared 3D force layout, pulled together by `gather()`. At 1,500 pages it's a loose, ragged ball of coloured clumps.

### When it happens
- **Below 200 pages:** exactly as now. Too few cells can't show a brain, and the close-up neurons already look good.
- **From 200 pages:** a brain. 200 is my starting guess. Test 150, 200, 300 and 400, then pick the lowest count that still reads as a brain at a glance.
- Decide from the **whole graph's** page count, not from the pages currently shown. `Show summaries` and the timeline must never flip it back and forth.

### The shape
- Two hemispheres with a clear gap between them, frontal, parietal, temporal and occipital lobes, visible folds, a cerebellum tucked under the back, and a short brain stem.
- **The neurons make the shape.** Most cell bodies sit in a thin layer that follows the folded surface, as real grey matter does. Don't draw a solid brain with neurons stuck on it.
- To make it read at lower page counts, you may add dim, uncoloured background cells and fine fibres along the surface, and at most a very faint membrane. They must be clearly secondary to real pages, and can't be clicked or labelled.
- **Links become the white matter.** Long ones run through the inside in smooth bundles, like the tracts in a diffusion MRI picture. Links between hemispheres cross through the middle. Short ones follow the folds. They must still end at the right pages.
- **Clusters become regions.** Each cluster is one connected patch, sized by its page count, with well-linked clusters next to each other. It should look like a coloured map of brain areas. A cluster stays in one hemisphere unless it's too big for one.
- Size still means links, and colour still means cluster or group.

### Motion and camera
- The home view is slightly above and to the side, where a brain is most recognisable. It turns freely.
- **At Ultra and Extreme, the opening shot shows it forming:** loose neurons drift in and draw together into the brain in about 3 seconds, once per run. Any input skips to the finished brain. Lower presets and Reduce motion start with the finished brain.
- On the timeline, pages arrive in their final places, so the brain fills in over time.
- Firing should now sweep across the surface and travel down the bundles. Keep the firing limits and the flash limit.
- Grabbing and throwing still works, and pages swing back to their place. Don't let the current distort the outline.

### How to build it
- Work out the positions in a worker, seeded, so the same graph always gives the same brain. Pass them in as the pages' homes, so picking, labels, fly-to and physics keep working unchanged.
- Adding a few pages should move the existing ones only slightly.
- Try a procedural shape first. If it still looks like a walnut or a cauliflower after two look rounds, stop and propose a real surface mesh, reduced and bundled as a module. Tell me its source, licence and size, and wait for my yes. One candidate is the set at brainder.org/brain-for-blender, which is CC BY-SA 3.0, so say what that would mean if I ever publish Lantern.
- `fetch`, `blob:` and WebAssembly are still blocked by the CSP.

---

## Part 2: the constellations

### Today
`figures()` draws each cluster as its shortest tree of links. At 1,500 pages these are spiky bursts that look like no real constellation.

### The data
Use the constellation lines from **d3-celestial 0.7.35** (BSD-3-Clause). I've checked the files:

- `constellations.lines.json` is 27 KB and covers all 88 constellations in 89 entries, because Serpens is split in two. Each uses 2 to 27 stars. A `rank` of 1 to 3 says how prominent it is.
- `stars.6.json` has star brightness. All but one of the 757 distinct line points match a star in it to within 0.1 degrees. The odd one out is near right ascension 34.8, declination -3.0.
- `constellations.lines.cn.json` has 312 traditional Chinese figures, 207 of them with three or more stars.

**Don't install the package.** Write a small converter in `tools/` that produces one compact TypeScript module with only what's needed: names, star positions, brightness, lines and rank. Include the BSD notice in the repo and in the app's credits. Check where the line data originally came from and note it. I'm approving this one data module here; anything else needs its own yes.

Things that will go wrong if missed:
- **Mirroring.** We look at the sky from inside, so with north up, east is on the **left**. Orion's Betelgeuse must be upper left and Rigel lower right.
- **Wrap-around.** Seven constellations have a line that crosses the ±180 degree edge: Cen, Cha, Dra, Hya, Mus, UMa and Vir.
- **Distortion.** Project each figure around its own centre, so those near the poles aren't stretched.

### Which cluster gets which constellation
- One constellation per cluster, never used twice.
- **Match by size.** Pick a figure with no more stars than the cluster has pages. Use size bands of 2-4, 5-8, 9-14 and 15 or more, which hold 24, 30, 21 and 14 of the entries. If a band runs out, use the next smaller one with any left.
- Within a band, the most famous go first: Orion, Ursa Major, Scorpius, Cygnus, Leo, Cassiopeia, Crux and so on.
- A cluster of one page is a single bright star.
- **It must stay put.** Work it out from the graph alone, so my desktop and laptop agree. Assign clusters in the order of their oldest page, not by cluster number, because the numbers change whenever sizes change. Adding a page should normally change nobody's constellation. A cluster only changes when it moves up a size band. Write a test that adds pages one at a time and counts the changes.
- Base this on the full cluster sizes, so `Show summaries` doesn't reshuffle the sky.

### Which page is which star
- The best-linked pages take the figure's stars, with the best-linked page on the brightest star. Star size still means links.
- Where there's a choice, place pages so that as many figure lines as possible join pages that really link to each other.
- **The other pages** become fainter stars in the cluster's colour, scattered naturally around the figure and kept clear of its lines, so the shape stands out. Our biggest test cluster has 1,209 pages, so this has to work when most pages aren't in the figure.
- If hidden summaries leave a figure star without a page, show it as an ordinary dim star that can't be clicked. The shape must stay whole.

**The lines now mean something different.** They used to be real links. Now they mean "these pages are in the same cluster". So real links must still show clearly for the page in focus, and must look different from the figure's lines. Say this in the style's description in the panel.

### Where they sit
- True shape, north up, no more than a slight tilt. Keep relative sizes believable, but let big clusters have bigger figures.
- Position still comes from the graph, so related clusters are neighbours. This means they won't be in their real places in the sky, which is fine.
- Figures and their scattered stars mustn't overlap.

### When there are more clusters than real constellations
Continue in this order:
1. The 88 real constellations.
2. The Chinese figures with three or more stars. Skip any that would look the same as one already in use, and check that this file's origin and licence are fine to use.
3. **Invented ones**, seeded from the cluster so they never change. They must look as if they belong: similar star counts and line lengths, few or no crossing lines, mostly open chains with the odd triangle or box, and no two alike. Name them after the cluster.

The bands apply here too: a cluster never gets a figure with more stars than it has pages. If the sky gets too full to read, zooming in should bring out the smaller ones.

### Names
- Show the constellation's name with the cluster's, for example "Orion · salt-ferry". The cluster name stays the main one.
- Put it in the legend, and as a quiet label by the figure. The legend is React and the engine never names a style, so let a style offer an optional note for each cluster.
- Mark invented ones as invented, so nobody takes them for real.

### Dark and light
- **Dark:** figure stars get slight natural colour and brightness differences, while the cluster colour stays readable. Figures draw themselves star by star, as the lines do now.
- **Light:** this is where it can look best. A real engraved atlas has the constellation's name in spaced capitals along the figure, a dotted boundary round its area, and the figure lines finely ruled. Don't draw the mythical creatures.

---

## Both parts

**Presets:** the shape is the same at every preset. Only fidelity changes, through fields in `features.ts`, never by checking a preset's name in a style.

**Speed:** the Phase 10 targets still hold. These are today's laptop GPU times in dark mode at 1,500 pages, so stay close to them:

| | Low | Medium | High | Ultra | Extreme |
|---|---|---|---|---|---|
| Neural | 2.7 ms | 8.8 ms | 10.9 ms | 16.6 ms | 22.6 ms |
| Constellation | 1.6 ms | 5.1 ms | 5.9 ms | 10.9 ms | 13.7 ms |

Report the layout time as well. Opening a style shouldn't take noticeably longer than it does now.

**Must not break:** picking and labels while things move, fly-to, the keyboard, the timeline, Reduce motion, colours matching the legend within 12 degrees of hue, the WebGL2 fallback, 10,000 pages opening, and steady memory after switching.

**A way for me to see it.** My real vault has 3 pages in 2 clusters, so I won't see the brain for a long time, and I'll only see one two-star constellation and a single star. Give me one command that opens the packaged app on an invented vault of a chosen size, for example 400 or 1,500 pages, or 120 clusters. It must never touch my real vault or my saved settings.

**New fixtures:** page counts either side of the brain threshold, cluster counts of 1, 2, 19, 50, 88, 89, 120 and 400, clusters of 1, 2, 3 and 4 pages, and one very large cluster.

## Judging the look

- **Brain:** compare with real photographs and MRI tract pictures from the side, front, top and back. Then fill the silhouette in flat grey. If the outline alone isn't clearly a brain, fix the shape before touching materials.
- **Constellations:** put Orion, Ursa Major, Cassiopeia, Scorpius, Leo, Cygnus and Crux next to a real star chart. Check shape, orientation and that nothing is mirrored.
- Do at least two rounds for each, in dark and light, at Low and at Extreme. List what still looks wrong after each round.

## Tests

- **Vitest, brain:** same graph gives the same positions; every page is inside the shape; no cell bodies overlap; each cluster is one connected patch; small additions move pages only slightly; below the threshold nothing changes; hiding summaries doesn't flip it.
- **Vitest, constellations:** all 88 convert, with the wrapped ones intact; Orion isn't mirrored; no figure used twice; never more stars than pages; the assignment stays stable as pages are added; the order real, Chinese, invented; invented ones are the same every time; the 1, 2, 88, 89 and 400 cluster cases; no overlapping figures.
- **`graph-styles.mjs` and `graph-cdp.mjs`:** both styles at all five presets on the new fixtures, with everything in "Must not break".

## UI testing (Cua Driver)

Load the `cua-ui-testing` skill and add to `app/tests/ui-scenarios.md`.

1. **Layers:** automated tests first, then click-throughs on the packaged app.
2. **Scenarios:**
   - 34: open the 1,500-page demo in Neural. It's clearly a brain, and the regions match the legend.
   - 35: open a page from `Pages` in the brain. The camera reaches it, its links show, and `Reset` brings the whole brain back.
   - 36: open the 150-page fixture in Neural. It looks as it did in Phase 10.
   - 37: open the 19-cluster graph in Constellation, dark then light. Known constellations are recognisable, and their names show in the legend.
   - 38: open a page in Constellation. Its real links show, and look different from the figure's lines.
   - 39: open the 120-cluster graph. Every cluster has its own figure, and invented ones are marked.
   - 40: toggle `Show summaries` in both styles. The brain stays a brain, and every cluster keeps its constellation.
   - 41: play the timeline in both. The brain fills in, and the figures appear star by star.
3. **Never press:** "Open original", external links, "Change vault", "Choose vault", or anything outside the Lantern window.
4. **Foreground only, for me:** whether they're recognisable at a glance, how the forming shot feels, grabbing and throwing, and the desktop's speed. A black screenshot of the canvas means a foreground check is needed, not a failure.
5. **Hooks:** in `--test-mode`, keep the fixed seed and stepped clock. Add `data-graph-*` attributes for the Neural shape in use and the number of real, Chinese and invented figures. Write the same to `lantern.log`.

## Done means

- Both pass the "at a glance" test in dark and light, at Low and Extreme.
- All tests pass and the speed targets hold.
- Neon's points are answered in `docs/decisions.md`.
- The gallery has before and after pictures, and the constellations beside a real chart.
- The report says what was built, checked and not checked, and gives me the demo command.

Out of scope: the other five styles, the UI themes, constellation artwork, sound, and showing the real sky for a date or place.

Start with the Phase 10 question if it's still open, then read the files and write the plan.
