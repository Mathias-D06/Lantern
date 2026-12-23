---
status: done
---
# Phase 10 — Extreme preset and realistic graph styles

The user's brief is `docs/research/phase-10-brief.md`, word for word; it is the spec, and this file says how it gets
built. What real photographs show, and the renderer measurements, are in `docs/research/graph-realism.md`.
Decisions are `X1` onward in `docs/decisions.md`. X1 reopens E38. Branch: `graph-extreme`. Fixtures only, never pushed.

## Stops
1. **Gate 1:** this plan, after Neon's review.
2. **Look check:** Lantern festival finished at all five presets.
3. **Gate 2:** everything done, before merging into `main`.

## Renderer: three.js `WebGPURenderer` with TSL (X2)
One rendering path. All shaders are written once in TSL, three.js's own shader language, which runs on WebGPU and, when
there is no adapter, on the same renderer's WebGL2 backend.

- **Why, although our own WebGL2 was a third faster in the test (15 against 23 ms at laptop size):** most of the gap is
  three.js's depth-of-field pass, which we replace with a cheaper one (13.7 ms without it). In return, temporal
  anti-aliasing and upscaling, ambient occlusion, motion blur, god rays and reflections already exist, tested, for this
  renderer only. On WebGL2 we'd write and maintain each by hand. Starting a style also freezes the window least here
  (20–42 ms).
- **On the WebGL2 fallback:** the same styles, presets and actions. Starting a style can freeze the window for up to
  half a second, and a notice says "Running without WebGPU". To keep this one path, styles may use compute only to
  update plain buffers: no storage textures, atomics or indirect draws, which that backend lacks. Particles that react to
  pages read them from a small data texture. Images that feed back into themselves (ripples) use ordinary render targets.
  Checked: occlusion, depth of field, upscaling, motion blur, light shafts and bloom together, with particles reading
  pages that way, draw the same picture on both backends.
- **Device loss:** the engine rebuilds the renderer and the style (measured: 1.1 s) and keeps the camera, page and
  timeline. A second loss within a minute goes to the Flat map with the existing "Try again" notice, because the
  browser blocks 3D after about three. Each loss is a line in `lantern.log`.
- **If the desktop disagrees:** you run the same test there at Gate 1 (see Speed). If WebGPU is missing, or its whole film chain takes over
  10 ms at 4K, I bring you the numbers before building on it.

**Needs no yes from you:** no new dependency, no asset file, no CSP change. Everything is procedural. The graph's
code grows by about 100 kB compressed and stays in its own chunk.

## Foundation (`app/src/graph/`)

| File | Holds |
|---|---|
| `features.ts` (new) | The typed table below, `FEATURES: Record<Quality, Features>`. Styles read fields and never a preset's name; a test searches the styles for preset names. |
| `physics.ts` (new) | The solver for pages and cords. No three.js, no DOM, so Vitest covers it. |
| `stage.ts` (new, replaces `three-style.ts`) | One renderer for as long as the map is open; styles are scenes on it. Owns the image chain, dynamic resolution, GPU timer, loading, device loss. |
| `rig.ts` (new) | The camera: mass, curved flights, focus distance, establishing shot, film camera. |
| `nodes.ts` (new) | Shared TSL: noise, instanced pages with a velocity output, tubes, flame, sky, water, our depth of field, colour carriers. |
| `engine.ts`, `types.ts`, `settings.ts`, `governor.ts`, `registry.ts` | Extended. The engine still never names a style. |
| `styles/*.ts` | Seven styles, all rewritten except `flat.ts`, which is extended. |
| `bench.ts` (new) | The speed page (see Speed). Loaded only with `--graph-bench`. |

### The feature table
| Field | Low | Medium | High | Ultra | Extreme |
|---|---|---|---|---|---|
| Most canvas pixels (millions) | 2 | 3 | 3.7 | 5.4 | the window's own |
| Drawn at, then rebuilt to the canvas | 100 % | 100 % | 80 % | 80 % | 100 %, lower when slow |
| Anti-aliasing | FXAA | temporal | temporal + upscaling | same | same |
| Sub-steps per 1/60 s (pages; cords take half) | 2 | 4 | 4 | 8 | 12 up to 150 pages, 8 above |
| Collisions / force field | – / – | yes / – | yes / yes | yes / yes | yes / yes |
| Links | curve strips | thick curves | tubes | tubes, cords simulated near the camera | all simulated, by distance |
| Cord points simulated | 0 | 0 | 0 | 6,000 | 12,000 |
| Decoration | 0.1 in shader | 0.3 in shader | 1, GPU | 2, feels the pointer | 4, feels pointer and pages |
| Material level | shape and shading | + texture | + light through it | + close-up detail | film detail |
| Environment level | backdrop | backdrop with depth | reflections or fog | volumetrics, half size | full volumetrics, water, weather |
| Image | tone mapping | + light bloom | + ambient occlusion | + depth of field, grain | + motion blur, god rays |
| Camera | smooth | smooth | + mass, focus | + establishing shot | + film camera |
| Slow-frame limit | 33 ms | 33 ms | 33 ms | 33 ms | 40 ms |

### Physics
- **Fixed step** of 1/60 s split into sub-steps with one solve each. At most 2 steps are caught up per frame; anything
  longer is dropped, so a hidden window or a long frame can't blow it up. A non-finite or far-flung page is put back home.
- **Each page** has a home, a mass from its links, a radius and a drag. Forces: a spring to its home, damped against the home's own speed so an orbiting page doesn't trail behind, springs
  along links at their home length, collisions through a spatial grid, the style's `field(x, y, z, t)`.
- **Home may move** (`home(i, t)`): Black hole orbits, Galaxy turns. The home formula depends only on the seed and the
  style's clock, and that clock starts at the same value every time, so the map looks the same tomorrow.
- **The style gives the numbers**: stiffness, damping, buoyancy, pendulum tilt. The solver has no style in it.
- **Cords** are chains in the same solver, attached to their two pages. Beyond the budget a cord is the curve it would
  hang in, worked out on the GPU. Tubes are also shaped on the GPU, from the cord points, so the CPU sends only those. Near ones get up to 24 points.
- **Budget:** at most 5 ms a frame on the laptop at 1,500 pages. Tried in plain JavaScript there: 24,000 points at 12 sub-steps took 10.8 ms,
  12,000 with cords at half rate 5.7 ms, High 1.4 ms, 15 pages at Extreme 0.1 ms. Hence the numbers in the table; pairs that may touch are looked up once per frame.
- **Sleep:** below a speed for half a second, a page rests; when all rest, `settled()` lets the loop sleep in styles
  with no motion of their own. Lantern festival at Low also rests: its bobbing is part of the force field.
- **Above 3,000 pages** sub-steps fall to 2, and collisions and cords run near the camera only.
- **Reduce motion:** physics isn't stepped at all; every page stands at its home, cords in their hanging curve, and new pages on the timeline appear at once.

### Interaction
`StyleAdapter` gains `grab(i, x, y)`, `drag(x, y)`, `release()`, `pointer(x, y, dt)`, `pulse(at)`, `wave(i)`, `settled()`,
`ready()`, and `animated` is read each frame, because a style can come to rest. Defaults live in the shared base, so a style only says what it looks like.

| Action | What happens | Keyboard |
|---|---|---|
| Press a page and move more than 4 px | It's held at its depth and thrown with the pointer's last 80 ms of speed | `Shift` + arrows pushes the open page |
| Press 4 px or less | Opens it, as now. A wave runs along links, 90 ms per link plus distance | `Enter` |
| Drag empty space, wheel | Camera, as now | arrows, `+` `-` `0` |
| Move the pointer | The style's own force: breeze, current, gravity well | – (decoration only) |
| Double-click empty space | A pulse from that point | `B` pulses at the open page |
| Timeline | New pages arrive in the style's way over 1.2 s; scrubbing back removes them at once | as now |

`Esc` during a drag lets go without a throw. Losing the pointer or the window does the same.
Pulses: at most one per 400 ms, and brightness changes ease over at least 200 ms, which keeps everything under three
flashes a second. A test measures it.

### Camera and image
- **Chain:** scene in HDR, with paper, flames and cords all in this pass and each giving its velocity (zero on the frame it's born) → ambient occlusion → additive dust → depth of field, at the drawn size → temporal
  anti-aliasing and upscaling, which trusts history less on flames → motion blur → bloom (threshold above paper-white, so only flames, stars and hot gas) → tone mapping → vignette and grain.
- **Pages in focus stay sharp:** the focus range always covers the open page and the pages it links to, and fog
  thins along the line to them. With nothing open, focus is on what the camera orbits.
- **Labels** stay HTML above the canvas. While pages move, label positions update every frame and the choice of labels four times a second.
- **Theme colours:** the carrier (paper, gas, beacon) gets a colour corrected backwards through the tone curve so it lands on
  the token. The correction only holds at a middle brightness, so each style names a part of the carrier that's lit neutrally at that brightness, and the test samples there:
  hue within 12 degrees of the legend's, for every cluster colour in every theme.
- **Flights** follow a curve that rises or swings out, with speed that eases by mass; 0.9–2.2 s by distance. Any input takes over from the current speed, with no jump. A flight follows its page if the page moves.
- **Establishing shot** (Ultra, Extreme): 3.5 s, once per style per run. **Film camera** (Extreme, focus mode): after 6 s without input, moves of 8–14 s between
  clusters with an ease between. Any key, wheel, press or pointer move ends either at once. Film camera counts as motion, so the 30 fps idle rule applies.

### Switching, loading, slow frames
- The new style is built and compiled (`compileAsync`) while the old one stays on screen under a small "Preparing Lantern
  festival…" line, then they swap. That time isn't judged. `data-graph-ready` is set after its first full frame.
- **Extreme when slow:** median over 40 ms for 2.5 s lowers it one step: drawn at 80, 67, 60 %, then the canvas at 85 and 70 %. Still
  slow: Ultra, with the usual notice and "Keep Extreme", which stays at the lowest step for this run and isn't judged again.
  It goes back up a step when the **GPU time** has been under 60 % of the limit for 20 s, at most twice per run, so it can't swing. Without a GPU timer it never goes back up.
- **The panel** says under Extreme: "Film-level detail. Needs a strong graphics card."
- **Leaving the map** (List, dashboard, another view) disposes the renderer, as now; it lives across style and preset switches only. The Flat map has its own canvas and releases the 3D one.
- **Auto** starts at High and never picks Extreme or Ultra. Older saved settings load unchanged.

## Styles
Each lists what carries the cluster colour, what carries meaning (as today), and what Extreme adds. Lower presets drop detail, never objects.

1. **Lantern festival.** Tubes and barrels with folded tops, a hoop, cross wires, seams and creases, 8 shapes varied per page. Paper is lit from inside by the flame's height and by its neighbours.
   Flame is a small shaded volume with its own flicker. **Colour:** the paper's dye. **Meaning:** height = created, size = links.
   Pages float on a buoyancy spring, hang as pendulums, and lean together in a gusting wind. Links are silk cords tied at the hoop. The lake is a mirrored half-size render bent by
   simulated ripples, streaked as in the photographs, with a flat mist band, three ranges of hills and stars. Dark = night; light = golden hour, with paper lit by the sun and flames barely visible.
   Opening flares the flame. New pages are lit at the water and rise. **Far away (over 150 pages near the camera budget):** simpler shells, then a lit tube on a card, never a dot.
2. **Neural.** Cell body, thick dendrites and a tapering, forking tree as one smooth surface, with spines near the camera. Up to 15 pages, each has its own shape; above that, 24 shapes are shared and bent per page. Translucent membrane, nucleus inside. **Colour:** the stain. **Meaning:** body size = links.
   Axons are tubes that thicken at the synapse. Firing: integrate-and-fire on the CPU with a rest period of at least 0.4 s; the impulse travels at a fixed speed; a burst at the synapse; the next cell gets charge. Hover adds charge.
   Backdrop: out-of-focus nuclei and fibres, floating particles, slow current. Light mode: Golgi stain, near-black cells on amber.
3. **Black hole.** Our own bending table (as Bruneton describes; no code copied): constant cost per pixel, so High and up get the real picture, and Low and Medium keep today's cheap lens. Disc with thickness, fine shearing streaks, brighter approaching side, redshift.
   Pages orbit at today's radii under a central pull, each cluster at one speed so it stays together (the gas shears freely); a thrown page takes a new orbit that decays to its own; a floor radius stops any page falling in. **Colour:** each page's own gas envelope. The same table, read on the CPU, places clicks, names and grabs on a page's main image, never its faint second one (E23). Dark only.
4. **Galaxy.** Half-size volumetric gas with dark lanes on the inner edge of the arms, pink-to-cluster-colour knots, cream core. **Decoration** stars orbit faster inside; pages and clusters turn together with the arms, as real arms do, so clusters hold. Up close a page is a star with cells, dark rim and corona.
   Pointer = gravity well for dust. Births: gas collapses, then ignites. **Colour:** star-forming gas round each cluster. Dark only.
5. **Topographic.** Islands from today's height rule, then ridges and gullies by droplet erosion in a worker. Peaks are pinned: after erosion each page's height is put back and a test checks the order is unchanged.
   Rock, sand, forest and snow by height and slope; shelf, foam and depth colour in the water; clouds with shadows; lighthouses as pages, whose lamp carries the **colour**. Links in focus: boats with wakes. Contours as a faint overlay. Dark = moonlight, light = day.
   Pages are on the ground, so a grab lifts the lighthouse and it swings back like a planted reed. This is the one place physics yields to the scene.
6. **Constellation.** Dark: grey-violet sky, Milky Way with dust, airglow bands, twinkling that grows towards the horizon, silhouette land, a rare meteor. Faint, small stars by the thousand; pages are the bright ones, **coloured** as bright stars are. Two depth layers for parallax.
   Light: an engraved atlas. Fibrous paper with a fold, engraved asterisks, stippled Milky Way, ink that bleeds, raking light; colour as hand tinting. Lines draw themselves.
7. **Flat map.** Canvas 2D: page physics, grab, smooth panning. The table's other rows don't apply; every preset looks the same apart from sharpness.

**At 10,000 pages** every style opens with its simplest far shapes and no simulated cords.

## Tests
Written alongside the code, before each fix.
- **Vitest:** the table is complete and nothing in `styles/` names a preset; old settings and `--quality extreme`; the slow-frame rules for Extreme (resolution first, then Ultra, 30 fps never trips, loading isn't judged); physics: same seed gives the same positions,
  home again within 6 s of any throw, no NaN after a 10 s frame, no overlap at rest, sleep, the solver within its budget (5 ms a frame at 1,500 pages, Extreme) and 10,000 pages within 5 ms; cords keep their length within 2 %; peaks keep their order; black-hole table round trip within 2 px; firing never above 2 a second per cell; a test clock.
- **`graph-styles.mjs`:** all seven styles × five presets × 1, 3, 15 and 1,500 pages as in the brief (140 cases), 3 browsers at a time, each checking which backend it really got; one repeat on the WebGL2 backend per style; 10,000 pages opens; 20 switches with one renderer and steady memory;
  a click while things move lands on the page drawn; reduce motion gives two identical frames 1 s apart; hue against the legend.
- **`graph-cdp.mjs`:** the same essentials in the packaged app, grab and throw with real pointer events, preset kept after a restart, simulated device loss, frame and GPU times.
- Existing Python, cargo and theme tests keep passing.

## UI testing (Cua Driver)
1. **Layers:** automated first. Cua clicks through the packaged app in the background.
2. **Scenarios** in `app/tests/ui-scenarios.md`: 21 updated for five presets; 28–33 as the brief lists them.
3. **Never press:** "Open original", external links, "Change vault", "Choose vault", anything outside the Lantern window.
4. **Foreground only, for the user:** how grabbing, throwing and the pointer feel; smoothness; the desktop's speed. A black Cua picture of the canvas means "look at it in the foreground", not a failure.
5. **Hooks:** in `--test-mode` a fixed seed and `window.__lantern.step(ms)`; `data-graph-quality`, `data-graph-physics` (`awake`/`settled`), `data-graph-ready`, `data-graph-scale`; log lines for preset, resolution drops and device loss.

## Speed
Targets are the brief's, as GPU time per frame from the renderer's own timers, beside frame gaps, 1,500 pages, packaged app.
- **One command on either machine:** `lantern.exe --test-mode --graph-bench`. It runs invented pages through every style and preset (about 4 minutes), shows the table, and has a "Copy results" button. It never opens a vault.
- **The desktop** is measured with the same command: copy `app/src-tauri/target/release/lantern.exe` over and run it there. (The small renderer test planned for Gate 1 was removed in step 8.)
- **First warning:** three.js's whole film chain on the small test scene took 33 ms at the laptop's full 2944×1840 even when drawn at 60 %, and 14.8 ms at 1920×1080. So on the laptop Extreme will often run on a smaller canvas, and our own depth of field and
  half-size passes have to earn back time. High leaves the costly passes out. If a target can't be met without cutting the picture, I show the measurement and propose a new one.

## Judging the look
As the brief says: stills at 3, 15 and 1,500 pages, a close-up, a grab-and-throw strip, five presets side by side, fixed seed and clock, two rounds or more per style against `graph-realism.md`, with a list of what still looks fake after each. Gallery: `docs/research/graph-gallery/extreme/`, before pictures from Phase 9.

## Who builds what
- **Claude:** foundation, Lantern festival, Galaxy, Constellation (dark), Flat map, everything that joins them, all looking and judging.
- **Neon, isolated hand-offs, one bounded piece each:** the erosion solver with its peak-order test; the black-hole bending table with its CPU inverse and test; the neuron shape generator; the engraved-atlas paper and ink shader. Then the code review. Neon can't take screenshots, so Claude judges every picture.

## Steps
1. Features, settings, governor, physics, camera, with their tests.
2. Stage, image chain, loading, device loss; the Flat map on the new physics; the test clock.
3. Lantern festival at five presets, two look rounds, speed on the laptop. → **Look check: stop.**
4. The bench page, so the desktop can be measured early.
5. Neural, Black hole, Galaxy, Topographic, Constellation, one at a time, each finished (look, tests, speed) before the next. Neon's pieces run ahead of the style that needs them.
6. Full browser and packaged runs, Cua 21 and 28–33, gallery.
7. Neon's code review, answers in `docs/decisions.md`.
8. Remove `app/renderer-test/` and `three-style.ts`; update docs; report. → **Gate 2: stop.**

Between steps 2 and 5 the branch has styles on both renderers. Unported ones keep using the old base until their turn, so the app works after every commit.

## Risks
| Risk | What I do |
|---|---|
| Temporal anti-aliasing smears flames, paper and thin cords | Every moving thing outputs its velocity; thin and see-through things are drawn after it. Checked on the grab-and-throw strip. |
| 1,500 lanterns twice (with their reflection) is too much for the laptop | Reflection at half size with far shapes only; measured in step 3, before other styles copy the approach. |
| Six styles is a lot of work, and quality could fade towards the end | One style at a time, same checklist for each; none is called done on tests alone. |
| three.js 0.188's TSL parts are young | Version stays pinned; faults found so far are listed in `graph-realism.md`. |

## Done means
The brief's "Done means", unchanged.

## Report (2026-12-23)

**Built**
- **Extreme**, a fifth preset above Ultra, and one table (`features.ts`) that says what each preset gets. Auto never picks it. When it's
  slow it draws smaller first, then offers Ultra or "Keep Extreme".
- **Physics:** pages have weight, collide, and are pulled along by their links. They can be grabbed and thrown, and swing home.
- **Six styles rebuilt:** Lantern festival, Neural, Black hole, Galaxy, Topographic and Constellation, each with real materials, a place
  around it, depth and its own motion. The Flat map got the physics, grabbing and smooth panning only.
- **Camera:** flights with weight, an opening shot, focus on the open page, and a slow film camera in focus mode at Extreme.
- **Renderer:** three.js on WebGPU, with WebGL2 as the fallback. A lost graphics device is rebuilt.
- **Removed:** `three-style.ts` and `app/renderer-test/`. No new dependency, asset file or CSP change.

Pictures, before and after: `docs/research/graph-gallery/extreme/README.md`.

**Checked**
- Vitest 185, Python 149, cargo 9, themes 18.
- `graph-styles.mjs` (headless Edge): all 140 cases (7 styles, 5 presets, 1, 3, 15 and 1,500 pages); every style and preset again on WebGL2;
  10,000 pages; 24 switches and 24 interrupted ones with steady memory; clicks on moving pages; two identical pictures under Reduce
  motion; hue within 12 degrees in both modes.
- `graph-cdp.mjs` (packaged app): every style, a real throw, the film camera, a lost device, a restart at Extreme, the launch flags.
- Cua Driver on the packaged app: scenarios 21 and 28-33, run again after the code review's fixes; every picture looked at.
- Laptop speed, packaged, 1,500 pages, GPU ms, slowest style: Low 4.1, Medium 12.7, High 14.7 (target 16.7), Ultra 24.7 (33.3).
  Extreme with 150 pages: 16.0 to 30.3 (33.3), in headless Edge; with 1,500 pages, which has no target,
  22.6 to 43.5 (Galaxy).

**Corrected on the way:** the first Extreme times for Black hole, Galaxy, Topographic and Constellation were measured at the wrong size and
looked too good. They were replaced, and Galaxy was made cheaper to meet its target (X36).

**Neon:** plan review X10-X16, four pieces X17-X20 (all accepted), code review X37-X45 (eight accepted, one in part).

**Not checked, for the user**
1. ~~The desktop's speed.~~ Measured on 2026-12-23 with the Phase 11 app: every target met (`docs/research/graph-gallery/extreme/README.md`).
2. How grabbing, throwing and the motion feel, and real fullscreen.
3. The real vault: every test used invented pages.
4. A real graphics driver reset (only a simulated one).

**Known faults**
- In stills, Medium to Extreme look close to each other in some styles; close-ups and motion differ more.
- Galaxy at Extreme with 1,500 pages runs at about 22 frames a second on the laptop.
- The Timeline's first day can show an empty view if the camera was near another page (since Phase 9).

## Roadmap entry

- [ ] **Phase 10 — Extreme preset and realistic graph styles** · `todo`
  A fifth quality preset, Extreme, above Ultra; every style rebuilt to look real, with simulated pages and links, real materials, environments and camera work, scaled by preset through one typed feature table; grab and throw, pointer effects, waves along links; a renderer chosen by testing WebGPU against WebGL2 in the packaged app; GPU time measured, not only frame gaps. Reopens E38. Built on the `graph-extreme` branch, with a look check on Lantern festival before the other styles.
