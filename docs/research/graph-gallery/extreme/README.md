# The rebuilt styles (Phase 10)

[Lantern festival](#lantern-festival) · [Neural](#neural) · [Black hole](#black-hole) · [Galaxy](#galaxy) · [Topographic](#topographic) · [Constellation](#constellation)

Invented fixture pages only. Pictures come from `node tests/graph-look.mjs` in headless Edge, 1920 × 1080, Extreme
unless it says otherwise, on a fixed seed and clock. The version before is in [`../app/`](../app/).

![All six styles before and after](before-after.jpg)
Every pair: Phase 9 above, Extreme below, the same 11 pages.

## Speed of the packaged app on the laptop
`lantern.exe --test-mode --graph-bench` on the Radeon 880M: median GPU ms a frame with 1,500 pages drawn, 2944 × 1840 at
Extreme (lower presets cap the canvas), the slower of dark and light. Data: [dark](../bench/phase10-laptop-dark.json),
[light](../bench/phase10-laptop-light.json). The desktop is [below](#speed-of-the-packaged-app-on-the-desktop).

| Style | Low | Medium | High | Ultra | Extreme |
|---|---|---|---|---|---|
| Lantern festival | 3.3 | 8.8 | 9.9 | 16.6 | 28.3 |
| Neural | 2.7 | 8.8 | 10.9 | 16.6 | 22.6 |
| Black hole | 2.1 | 6.6 | 8 | 16.8 | 27 |
| Galaxy | 4.1 | 12.7 | 14.7 | 24.7 | 43.5 |
| Topographic | 3.2 | 9.1 | 11.1 | 19.6 | 32 |
| Constellation | 2 | 6.6 | 8 | 18 | 26.3 |
| **Target** | 16.7 | 16.7 | 16.7 | 33.3 | 33.3 up to 150 pages |

With 150 pages Extreme takes 16.0 (Neural) to 30.3 ms (Topographic), measured in headless Edge. The tables further down were
measured there too, style by style.

## Speed of the packaged app on the desktop
The same command on the Radeon RX 9070 XT, run by the user on 2026-12-23 with the Phase 11 app, so Neural is the brain and
Constellation has the real figures. 3841 × 2121 at Extreme. Every run, Flat map too, kept up with the 160 Hz screen (6.2 to 6.3 ms a
frame). It was one run, in whichever of dark and light Windows was set to. Data: [desktop](../bench/phase11-desktop.json).

| Style | Low | Medium | High | Ultra | Extreme |
|---|---|---|---|---|---|
| Lantern festival | 0.9 | 2.1 | 2.2 | 3.5 | 4.5 |
| Neural | 1.4 | 2.8 | 3.2 | 4.6 | 5.4 |
| Black hole | 0.4 | 1.4 | 1.9 | 3.6 | 5.2 |
| Galaxy | 0.6 | 2 | 3.5 | 3.9 | 7.7 |
| Topographic | 1 | 2.7 | 2.9 | 3.8 | 7.5 |
| Constellation | 0.5 | 1.6 | 1.6 | 2.4 | 3.8 |
| **Target** | 6 | 6 | 6 | 11 | 16.7 |

# Lantern festival

| | Dark | Light (golden hour) |
|---|---|---|
| 3 pages | [dark](lantern-dark-3.jpg) | [light](lantern-light-3.jpg) |
| 15 pages | [dark](lantern-dark-15.jpg) | [light](lantern-light-15.jpg) |
| 1,500 pages | [dark](lantern-dark-1500.jpg) | [light](lantern-light-1500.jpg) |
| A page opened, of 15 | [dark](lantern-dark-close.jpg) | [light](lantern-light-close.jpg) |
| A page opened, of 1,500 | [dark](lantern-dark-1500-close.jpg) | [light](lantern-light-1500-close.jpg) |

- [Looking up into the mouth](lantern-dark-mouth.jpg): flame, fuel, cross wires and hoop.
- [Grab and throw](lantern-throw.jpg): held at the left, then 0.15, 0.45, 1.05, 2.25 and 4.75 s after letting go.
- [Low, Medium, High, Ultra, Extreme side by side](lantern-presets.jpg): from the left; from the top: dark, dark close, light, light close.

## Look round 1: what looked fake, and what changed
- Golden hour was a flat pink haze → banks of cloud lit from the sun's side, blue higher up, far less haze, a smaller sun.
- Water repeated like tiles → each size of wave turned its own way, with gusts and calm patches.
- Paper creases looked like marble, and the flame spot was pink → softer, longer creases, fibres, a yellower flame.
- Cords stood up in arcs → each started with uneven spacing, which kicked it on the first step. They now start at rest; tested.
- Cords looked like hair and were blurred like the hills → half as thick, twisted, and in focus with their lanterns.
- Names of hidden pages covered the ones in front → a page behind another isn't named.

## Look round 2
- By day the sunlit side looked like plastic → lower exposure, paler dye, and seams and creases that show in sunlight too.
- Green and pink were 16 to 27° off the legend's hue → all within 12°, measured at 1,500 pages in dark and light.
- A lone page was cut off at the top, and an opened page was often behind another → more room, and the camera picks a clear side.

- Extreme had no light shafts, though the plan lists them → added for the golden hour. The first try hid everything in haze; now
  they stay near the sun.

**Left out:** ambient occlusion (High and up in the plan). Lanterns hang free and light themselves, so there is nothing here for it to
darken. It isn't built yet, and comes with the first style that needs it.

**Still not perfect:** paper fibres are faint in close-ups; the lake is nearly black away from the lanterns; mist hardly shows
at night; after a hard throw a group can drift out of the picture for a few seconds; in stills, Medium to Extreme look close to each other.

## Speed on the laptop (Radeon 880M), packaged app
Median GPU ms a frame. The frame gap agreed wherever the GPU was the limit (the screen itself allows 11.1 ms).
Data: [`../bench/lantern-laptop.json`](../bench/lantern-laptop.json). The canvas size was set by emulation, not by a real fullscreen window.

| Pages, window | Low | Medium | High | Ultra | Extreme |
|---|---|---|---|---|---|
| 15, 2944 × 1840 | 1.8 | 6.1 | 6.4 | 12.3 | 16.4 |
| 1,500, 2944 × 1840 | 2.8 | 8.3 | 8.8 | 16.3 | 21.2 |
| 15, 1920 × 1080 | 1.8 | 4.5 | 4.2 | 5.0 | 6.6 |
| 1,500, 1920 × 1080 | 3.4 | 6.2 | 5.6 | 6.8 | 10.6 |

Dark mode above. Extreme in light mode, with the shafts: 23.8 (15 pages) and 29.7 (1,500) at 2944 × 1840; 7.9 and 11.5 at 1920 × 1080.

Targets on the laptop: 16.7 (Low to High), 33.3 (Ultra; Extreme up to 150 pages). All met.
Low to High draw on a smaller canvas at this window size, as the presets say.

# Neural

| | Dark (fluorescence) | Light (Golgi stain) |
|---|---|---|
| 3 pages | [dark](neural-dark-3.jpg) | [light](neural-light-3.jpg) |
| 15 pages | [dark](neural-dark-15.jpg) | [light](neural-light-15.jpg) |
| 1,500 pages | [dark](neural-dark-1500.jpg) | [light](neural-light-1500.jpg) |
| A page opened, of 15 | [dark](neural-dark-close.jpg) | [light](neural-light-close.jpg) |
| A page opened, of 1,500 | [dark](neural-dark-1500-close.jpg) | [light](neural-light-1500-close.jpg) |

- [Grab and throw](neural-throw.jpg): held at the left, then 0.15, 0.45, 1.05, 2.25 and 4.75 s after letting go. The branches trail in the fluid.
- [Low to Extreme side by side](neural-presets.jpg): from the left; from the top: dark, dark close, light, light close.

## Look round 1: what looked fake, and what changed
- Cells were flat fills of colour → less light from the camera's side, and the glow of a firing cell now follows its depth.
- Well-linked cells glowed all the time → an impulse gives less to a cell with many links (X21).
- 1,500 pages were small clumps in an empty room → clusters stand closer, and the tissue behind them grows with the graph.
- Bodies were framed but their branches were cut off → the view makes room for whole cells.

## Look round 2
- Axons came out of the front of a body as pale wedges → they start at the skin, in their cell's colour.
- Spines came loose when a branch bent → each moves with the skin it stands on.
- Fibres in the background had straight cut edges → they fade out.
- By day, faint axons let unfogged colours through from behind, and blue and pink turned brown → fixed; hues are within 6° of the legend (dark and light).

**Still not perfect:** Medium to Extreme differ mostly in the background and close up; fog hides far cells in light mode; the
first axon of a cell near the camera is a plain dark cone.

## Speed on the laptop
GPU ms a frame at 2800 × 1800, in headless Edge (the packaged app is measured for all styles at the end).

| Pages | Low | Medium | High | Ultra | Extreme |
|---|---|---|---|---|---|
| 15 | 1.4 | 6.7 | 8.1 | 12.4 | 20.6 |
| 1,500 | 2.0 | 7.8 | 8.7 | 13.5 | 22.0 |

1,500 pages in light mode: 12.5 at Ultra, 17.3 at Extreme.

# Black hole

Dark only. Every pixel's ray is looked up in our own bending table, so the disc's far side arches over the shadow, its
underside curves below, and the hair-thin ring inside is the light that went round. Names and clicks use the same table.

| 3 pages | 15 pages | 1,500 pages | A page opened, of 15 | of 1,500 |
|---|---|---|---|---|
| [picture](blackhole-dark-3.jpg) | [picture](blackhole-dark-15.jpg) | [picture](blackhole-dark-1500.jpg) | [picture](blackhole-dark-close.jpg) | [picture](blackhole-dark-1500-close.jpg) |

- [Grab and throw](blackhole-throw.jpg): its neighbours swing out with it, and all of them drift back along their orbit. No page can be thrown into the hole.
- [Low to Extreme side by side](blackhole-presets.jpg): from the left; below, a page opened.

## Look round 1: what looked fake, and what changed
- The shadow was grey, because the glow spread into it → little glow, only from the hottest gas. It's black now.
- Pages were coloured balls of haze → each is a young star with its own tilted disc of dust, with rings and gaps swept clean, as telescopes see them.
- Links were thick orange tubes → thin threads of gas.
- The stars were an even snowfall → many faint ones, few bright ones.

## Look round 2
- The disc's edges looked like curtains, and Low was crisper than Ultra → a thinner disc, whose streaks run through its whole thickness and whose ridges are lit from the inside.
- A hard-edged halo round some stars → gone.

**Still not perfect:** the disc's outer edge shows some ribs from the side; High and Ultra look alike from far away.

## Speed on the laptop
Steady GPU ms a frame at 2944 × 1840 in headless Edge, after a warm-up. Lantern festival measured the same way agrees with
its packaged table above (15.7 against 16.4, and 21.6 against 21.2 at Extreme).

**Corrected on 2026-12-22.** The first figures here and for Galaxy, Topographic and Constellation were too low: the script asked
for the laptop's size and for light mode, but a misspelt option was ignored, so it measured a 1400 × 860 window in one mode.
"1,500 pages" in these tables is the 1,500-page test vault, which draws 1,103 pages because summaries are hidden.

| Pages | Low | Medium | High | Ultra | Extreme |
|---|---|---|---|---|---|
| 15 | 1.4 | 5.6 | 6.2 | 12.4 | 16.5 |
| 1,500 | 2.2 | 7.1 | 8.3 | 16.5 | 24.3 |

# Galaxy

Dark only. A flat disc of real thickness: old cream stars in the middle, gas in the arms, dark dust on their inner edges,
pink clouds where stars form. The gas round each cluster takes the colour of its pages. Decoration stars nearer the middle
go round faster; the pages, arms and clusters turn together.

| 3 pages | 15 pages | 1,500 pages | A page opened, of 15 | of 1,500 |
|---|---|---|---|---|
| [picture](galaxy-dark-3.jpg) | [picture](galaxy-dark-15.jpg) | [picture](galaxy-dark-1500.jpg) | [picture](galaxy-dark-close.jpg) | [picture](galaxy-dark-1500-close.jpg) |

- [Grab and throw](galaxy-throw.jpg): the linked pages lean after it, and it swings back round the core to its place in the arm.
- [Low to Extreme side by side](galaxy-presets.jpg): from the left; below, a page opened.

## Look round 1: what looked fake, and what changed
- The gas stood up in columns like curtains, and the disc was a white sheet from close by → a thinner disc, clouds that lean, and a disc that breaks up into single stars as you come near.
- The dust lanes were smooth black ribbons → threads of dust with gaps and side branches.
- Pages were coloured balls → a star with cells on its face, in a cloud it has blown a hollow into.
- With 1,500 pages, soft dots → small stars with a telescope's cross, in the colour of their cluster.

## Look round 2
- The clouds looked like flat paint → their edges facing the star are lit, their bodies are dark, and thick parts cast shadows outwards.
- The hollow slid away from the star when the view turned → it stays round the star.
- A page with fifty links blinded the view → its threads share the light. Black hole got the same fix.

**Still not perfect:** Medium to Extreme look alike from far away (the difference shows close by); the pink clouds are soft
when you are near them; some near decoration stars look like small flakes.

## Speed on the laptop
Steady GPU ms a frame, measured like Black hole.

| Pages | Low | Medium | High | Ultra | Extreme |
|---|---|---|---|---|---|
| 15 | 2.2 | 8.1 | 10.5 | 18.7 | 32.5 |
| 1,500 | 3.9 | 11.3 | 13.0 | 22.1 | 36.0 |

At Extreme with 150 pages, the most the laptop's target covers, it took 35.5 ms against 33.3. The gas is now marched in 28 steps
instead of 34 and stops where nothing shows through: 29.9 ms, with no difference to be seen side by side.

# Topographic

Dark is moonlight, light is day. The height rule is the old one; a droplet erosion weathers the land between the pages.
A page is a lighthouse whose paint and lamp carry the colour. The links of the page in focus are routes: boats with wakes
at sea, marked paths over the passes. The contour lines are still there, faintly.

| | 3 pages | 15 pages | 1,500 pages | A page opened, of 15 | of 1,500 |
|---|---|---|---|---|---|
| Dark | [picture](topographic-dark-3.jpg) | [picture](topographic-dark-15.jpg) | [picture](topographic-dark-1500.jpg) | [picture](topographic-dark-close.jpg) | [picture](topographic-dark-1500-close.jpg) |
| Light | [picture](topographic-light-3.jpg) | [picture](topographic-light-15.jpg) | [picture](topographic-light-1500.jpg) | [picture](topographic-light-close.jpg) | [picture](topographic-light-1500-close.jpg) |

- [Grab and throw](topographic-throw.jpg): the lighthouse comes off its rock and swings back like a planted reed; its neighbours only lean.
- [Low to Extreme side by side](topographic-presets.jpg): from the left; below each, a page opened.

## Look round 1: what looked fake, and what changed
- Bare grey cones with a ring of sand → lower land with forest, grass, layered rock and snow; beaches only in the bays; coasts that wander.
- The sea showed a repeating grid of glitter → every texture on land and sea is laid twice, turned, and mixed, so no repeat shows.
- Clouds hung down like curtains → flat undersides and round tops.
- Towers stood on boulders in the air → the ground round each foot is levelled, and the rule still ranks the pages.
- At night the land was black → a full moon from the side.

## Look round 2
- Grey patches on the water → the waves mirror a softer sky, and whitecaps are few and small.
- A boat's wake repeated like a stamp → foam in two sizes.
- A thrown tower left orange specks behind → the anti-aliasing now notices when something as thin as a page has left. This helps every style.
- Neighbours slid off their mountains during a throw → stiffer footing, weaker pull.

**Still not perfect:** from far away, Medium to Extreme look alike; the difference shows close by. With 1,500 pages the peaks
stand close together like needles. Clouds are a little blocky when seen from sea level.

## Speed on the laptop
Steady GPU ms a frame, measured like Black hole; the slower of dark and light.

| Pages | Low | Medium | High | Ultra | Extreme |
|---|---|---|---|---|---|
| 15 | 2.7 | 8.4 | 10.0 | 18.4 | 26.2 |
| 1,500 | 3.3 | 10.5 | 11.4 | 20.0 | 29.6 |

From click to first picture at Extreme: 2.4 s with 1,500 pages, 5.7 s with 10,000 (in the test browser).

# Constellation

Dark is the sky from a dark place: the Milky Way with its dust, airglow, a town's glow behind the hills, a lake, an
observatory, and a meteor every 20 to 50 seconds. Light is an engraved atlas page on a desk, coloured by hand. A cluster's
figure is the shortest set of lines that joins its pages, drawn from the oldest page to the newest.

| | 3 pages | 15 pages | 1,500 pages | A page opened, of 15 | of 1,500 |
|---|---|---|---|---|---|
| Dark | [picture](constellation-dark-3.jpg) | [picture](constellation-dark-15.jpg) | [picture](constellation-dark-1500.jpg) | [picture](constellation-dark-close.jpg) | [picture](constellation-dark-1500-close.jpg) |
| Light | [picture](constellation-light-3.jpg) | [picture](constellation-light-15.jpg) | [picture](constellation-light-1500.jpg) | [picture](constellation-light-close.jpg) | [picture](constellation-light-1500-close.jpg) |

- [Grab and throw](constellation-throw.jpg): the star is pulled out of its figure, the lines stretch with it, and it swings past its place and back.
- [Low to Extreme side by side](constellation-presets.jpg): from the left; below each, a page opened.

## Look round 1: what looked fake, and what changed
- The sky was pure black → brighter airglow and Milky Way; the film curve swallows very dark values.
- A bare horizon → three ridges, pines, a lake that mirrors the sky, mist, thin cloud.
- Square colour patches and fat lines on small stars → every wash, ray and line is sized by its own star.
- Age spots on the paper showed square blocks → they are turned and warped.
- The figures took 22 seconds to draw with 1,500 pages → about 4 seconds, whatever the number.

## Look round 2
- The meteor never showed: the anti-aliasing wiped it → it's its own object with its own motion.
- Pages shook for ever in the 1,500-page chart → their homes are now far enough apart, so they settle at once.
- Washes were up to 35 degrees off the legend on cream paper → the pigment is mixed for the paper it sits on.
- 10,000 stars added up to black ink → stars drawn larger than life print paler.
- Ultra and Extreme looked alike in light mode → a cockled sheet, raised ink and dividers at Ultra; a magnifying glass at Extreme.

**Still not perfect:** close up, the presets differ little, mostly in the dust round a star and the ink's edge. The Milky Way's
dots on the atlas turn into large grey spots when a page is opened. The green clusters lean towards turquoise on paper.

## Speed on the laptop
Steady GPU ms a frame, measured like Black hole; the slower of dark and light.

| Pages | Low | Medium | High | Ultra | Extreme |
|---|---|---|---|---|---|
| 15 | 1.6 | 7.0 | 8.2 | 15.2 | 21.9 |
| 1,500 | 2.1 | 7.1 | 8.4 | 16.6 | 22.6 |

From click to first picture at Extreme: 2.1 s with 1,500 pages, 5.6 s with 10,000 (in the test browser).
