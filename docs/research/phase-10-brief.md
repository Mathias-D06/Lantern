<!-- The user's brief for Phase 10, 2026-12-22, word for word. The plan is docs/plans/phase-10.md. -->
# Lantern Phase 10: the Extreme preset and realistic graph styles

I've looked at Phase 9 and I like it. Now I want to push the graph much further, as Phase 10:

1. **A fifth quality preset called "Extreme"**, above Ultra. Go all out on visuals and interactivity. It should look and move like a shot from a film, not like a web demo.
2. **Every style rebuilt to look as real as possible.** You may change how each style works: its geometry, materials, scene, layout, camera and what its links look like.
3. **Low, Medium, High and Ultra get more realistic too**, with physics and animation scaled by preset.

More lights and more bloom are not what I'm asking for. I want physical simulation, real materials, believable environments, animation with weight, and camera work.

This reopens E38 (no Phase 10), and the parts of the existing style designs it conflicts with. Log that in `docs/decisions.md`.

## How to run it

Read `AGENTS.md`, `docs/GUIDE.md`, `docs/plans/phase-9.md` and all of `app/src/graph/` first. Create `docs/plans/phase-10.md` with its roadmap entry, then run the usual `/lantern-next` loop on a `graph-extreme` branch. Keep the grill short: this brief already settles most of it, so only ask what would change the plan.

Stop for my approval at three points:

- **Gate 1:** the plan, after the renderer test below and Neon's plan review.
- **Look check:** Lantern festival finished at all five presets, before you start the other styles. This sets the quality bar for the rest.
- **Gate 2:** everything done, before merging into `main`.

Use Neon through isolated hand-offs for the plan review, the code review, and well-bounded pieces such as one shader or one solver. Never push. Fixtures only: never use my real vault in tests or screenshots.

## What I see today

These are the gaps to close. I checked them against the code and the screenshots in `docs/research/graph-gallery/app/`.

- **Nothing is simulated.** Positions are fixed after the layout. Movement is sine sway, constant rotation or fixed orbits. You can't touch a page: dragging only moves the camera.
- **Pages are glowing balls or dots.** Neural and Lantern festival look almost the same on a small graph. The lanterns read as orange and blue spheres.
- **There's no place.** Most styles float in a flat navy background.
- **Links are 1 px lines.**
- **Presets mostly change resolution, bloom and particle counts** (`QUALITY` in `three-style.ts`).
- **No tone mapping is set**, so bright areas clip to flat colour. Also check whether anti-aliasing survives the `EffectComposer`, because `antialias: true` on the renderer doesn't cover its render targets by default. Fixing both should help every preset cheaply.

My real graph had 3 pages when Phase 9 was written, so **small graphs matter most**. With 1 to 15 pages the camera is close, so spend the detail there: each page should hold up as a close-up. It must still work at 1,500 pages, and still open at 10,000, using level of detail.

## Step 1: choose the renderer by testing it

Effects like GPU particle simulation, volumetrics and temporal anti-aliasing are easier on WebGPU. The installed three.js 0.188 already ships TSL nodes for them in `three/examples/jsm/tsl/display/` (`TRAANode`, `TAAUNode`, `GTAONode`, `SSGINode`, `SSRNode`, `DepthOfFieldNode`, `MotionBlur`, `GodraysNode`, `FSR1Node`). The cost is that `WebGPURenderer` doesn't support `EffectComposer` or our GLSL `ShaderMaterial`s, so the styles would be ported to TSL.

Build a small throwaway test and run it **in the packaged app**, not only in Edge: does WebView2 give a WebGPU adapter in a release build with no "unsafe" browser flags? Test a compute-driven particle field with depth of field and temporal anti-aliasing, on WebGPU and on WebGL2 with render-to-texture simulation. Recommend one, with numbers. I'd rather have one rendering path than two to maintain. If it's WebGPU, say what happens on the WebGL2 fallback and how device loss is handled. The Flat map stays the last fallback.

**Limits of the current CSP to plan around:**

- `script-src 'self'` blocks WebAssembly, so WASM physics engines such as Rapier won't load.
- `connect-src` only allows Tauri's IPC, so three.js loaders that use `fetch` (models, HDRIs) will fail, even for bundled files.
- `blob:` URLs are blocked, including for workers and textures.

Prefer procedural geometry and textures and our own solvers. If something really needs a new dependency, an asset file or a CSP change, list it in the plan with its licence, size and reason, and wait for my yes. Everything stays offline.

## The shared foundation

**Physics**
- Simulate the **pages on the CPU** with a fixed time step, sub-steps and a seed. Picking, labels, keyboard control and fly-to all read `pos`, so they need the true simulated positions every frame. Put **decoration** (dust, embers, gas, water, cloth detail) on the GPU.
- Every page has a home from the seeded layout and is always pulled back to it. The map must stay learnable: the same page is in the same place tomorrow, and nothing I do can lose a page.
- Include springs along links, collisions between pages, drag, and a force field per style (wind, current, gravity).
- It must stay stable after a long frame or a hidden window, never produce NaN, and settle enough for the loop to sleep where the style has no motion of its own.

**Interaction** (extend `StyleAdapter` and `engine.ts`; the engine still never names a style)
- **Grab and throw a page.** Its links pull its neighbours along, and everything swings home with real weight. A press that moves 4 px or less still opens the page. Dragging empty space still moves the camera.
- **The pointer disturbs the world** as it moves: a breeze, a current, a gravity well.
- **Opening a page sends a wave through its links**, reaching each neighbour later the further away it is.
- **Double-clicking empty space** sends a pulse from that point.
- **The timeline animates births.** Pages arrive in the style's own way instead of popping in.
- The keyboard gets equivalents for the effects that carry meaning.

**Camera and image**
- A camera with mass: smooth acceleration, curved fly-to paths, and a focus pull onto the page it reaches.
- A short establishing shot when a style opens, which any input skips at once.
- In focus mode, after a few seconds without input, slow composed camera moves between interesting clusters. Any input hands control straight back.
- HDR throughout, filmic tone mapping, depth of field, motion blur, temporal anti-aliasing, volumetric light, contact shadows or ambient occlusion where surfaces meet, and very light grain and vignette. Bloom comes only from things that are actually bright.

**Things that must not break**
- Labels stay sharp HTML text above the image, never blurred or graded. Pages in focus are never lost in blur, fog or glare.
- Cluster and group colours still come from the theme tokens and still match the legend after tone mapping. Where realism needs natural colours, carry the cluster colour in something physical, such as the paper, the gas or a beacon.
- Meaning is kept: size, height and position still show links and age as they do now, and every style's dark and light support stays.
- Labels and clicks land on what's drawn, including through the black hole's lens (E23) and while things are moving.
- Reduce motion stops physics, drift, camera moves and pulses, but keeps the full materials and lighting as a still scene.
- Nothing flashes more than three times a second.

## The styles

This is the direction for each at Extreme. Look at real reference footage first and note what makes it look real. If you have a better idea for one, put it in the plan.

**Lantern festival (build this first).** Real sky lanterns over a still lake at night, with mist, far hills and stars. Creased, slightly uneven paper with visible fibres on a thin bamboo hoop, and a real flame inside that flickers and lights the paper from within. Lanterns are buoyant: they bob, tilt and swing like pendulums, bump softly and drift in a turbulent wind. Links are fine silk cords with rope physics that sag and pull. The water reflects everything and ripples. Opening a page makes its flame flare. New pages are lit at the water and rise. Light mode is golden hour.

**Neural.** Living tissue as seen in a scientific film. Irregular cell bodies with translucent membranes and a visible nucleus, branching dendrites that taper, with spines, and axons as real tubes with thickness. Drive the firing with a simple integrate-and-fire model: charge builds, a cell fires, the impulse travels down the axon and releases a small burst at the synapse, and that may push the next cell over its threshold. Hovering stimulates a cell. Everything hangs in fluid, with soft wobble, slow currents, floating particles and shallow depth of field.

**Black hole.** A physically based look: rays bent round the hole, so the far side of the disc arches over and under the shadow, with a thin photon ring, brighter gas on the approaching side, and redshift near the edge. The disc is turbulent, has thickness and shears as it orbits. Streams of gas spiral in. Pages orbit by gravity and can be flung into new orbits that decay back to their own, but never fall in. `docs/research/graph-visuals.md` puts a ray-march at "at most an Ultra preset" because of its cost, so use reduced resolution, step limits and temporal accumulation, and keep the cheap lens for lower presets.

**Galaxy.** Looks like a deep-space photograph you can fly through. Volumetric gas with dark dust lanes, glowing star-forming regions in the cluster colours, a dense warm core, and stars with natural colour variation. Inner stars orbit faster than outer ones, while the arms and clusters hold their shape. The pointer acts as a gravity well that pulls dust into streams. Up close, a page becomes a real star with a moving surface and a corona. New pages ignite out of collapsing gas.

**Topographic.** A real archipelago from the air. Eroded rock, beaches, vegetation and snow by height and slope, and an ocean with waves, foam at the shore and light through the shallows. Clouds drift over and cast shadows. Pages are small lighthouses or beacons. Links in focus are routes travelled by boats with wakes. On the timeline, islands rise out of the sea. Height must still rank pages as it does now, so erosion can't reorder peaks. Keep the contour lines as a subtle overlay. Dark mode is moonlight, light mode is day.

**Constellation.** A real night sky from a dark place: the Milky Way, stars that shimmer more near the horizon, faint airglow, a landscape silhouette and the odd meteor. Constellation lines draw themselves as thin light. Give the flat chart some depth and parallax. Light mode is an antique engraved star atlas: real paper texture, ink that bleeds slightly, raking light.

**Flat map.** Stays Canvas 2D, plain and readable, because it's the fallback. It gets the page physics, grabbing and smooth panning, and nothing else.

## How the presets scale

Every preset shows the same scene and supports the same actions. Presets change fidelity, not meaning. Use this as the starting point:

| | Low | Medium | High | Ultra | Extreme |
|---|---|---|---|---|---|
| Page physics | Springs, grab and throw | + collisions | + force field | + more sub-steps | Full solver |
| Links | Simple curves | Curves with thickness | Real geometry | Simulated near the camera | All simulated, with level of detail |
| Decoration | Sparse, animated in shader | More, wind in shader | GPU-simulated | Dense, reacts to the pointer | Densest, collides and reacts to pages |
| Materials | Correct shape and shading | + texture detail | + translucency | + close-up detail | Full film detail |
| Environment | Simple backdrop | Backdrop with depth | Reflections or fog | Volumetrics, reduced | Full volumetrics, water, weather |
| Image | Tone mapping, anti-aliasing | + light bloom | + ambient occlusion | + depth of field | + motion blur and the rest |
| Camera | Smooth fly-to | Same | + focus and weight | + establishing shot | + idle film camera |

Put this in **one typed feature table** that styles read. Today, presets are also checked by name inside styles, and some of those would quietly get Extreme wrong: Lantern festival shows its threads only when quality is exactly `"ultra"`, and Galaxy shows its links only on `"high"` or `"ultra"`. Topographic's grid size, the Flat map's pixel ratio, Neural's segments and the panel's names also need the new level.

- **Auto** still starts at High and never picks Extreme by itself.
- **`--quality extreme`** works, and older saved settings still load.
- **The panel** gives Extreme a one-line note that it's demanding.
- **When frames are slow,** Extreme lowers its internal resolution first, then steps down to Ultra with the usual notice and a "Keep Extreme" button.
- **The slow-frame limit** for a chosen preset is 33 ms, which would trip on a steady 30 fps. Give Extreme its own limit.
- **Switching preset or style** compiles shaders without freezing the app, shows that it's loading, and doesn't let that time count as slow frames.
- **The idle rules stay:** 30 fps after 20 s without input, and nothing drawn while hidden. A style that now moves at some presets has to report that through `animated`.

## Speed targets

The Phase 8 and 9 numbers all sit at or near the screen's refresh rate, so they don't show how much headroom there is. Measure **GPU time per frame** (timestamp queries, or a method you justify) as well as frame gaps. Targets in the packaged app at 1,500 pages, median:

| | Low to High | Ultra | Extreme |
|---|---|---|---|
| Desktop: RX 9070 XT, 4K, 165 Hz | 6 ms | 11 ms | 16.7 ms |
| Laptop: Radeon 880M | 16.7 ms | 33.3 ms | 33.3 ms up to 150 pages; may step down above that |

Your sessions run on the laptop, so give me one simple command or page to run on the desktop. If a target turns out to be wrong, show me the measurement and propose a new one. Don't quietly cut the visuals to hit it.

## Judging the look

Tests can't tell you whether this looks real, so look at it yourself:

- For each style, capture stills at 3, 15 and 1,500 pages, a close-up of one page, and a strip of frames showing a grab and throw. Use a fixed seed and clock.
- Put all five presets side by side. Each step up should be obvious without a label.
- Compare with your reference notes, list what still looks fake, fix the worst, and repeat. Do at least two rounds per style.
- The bar for Extreme: crop out the interface and the still could pass for a frame from a film or a documentary. Glowing spheres, dots standing in for objects, empty backgrounds and haze hiding missing detail all fail.
- If you're reaching for more bloom, work on the material, the shape or the motion instead.

## Tests

- **Vitest:** the feature table is complete for all five presets, settings and flags, the slow-frame rules for Extreme, and physics: same seed gives the same result, pages return home after a throw, no NaN after a long frame, collisions, sleep.
- **`graph-styles.mjs`:** every style at every preset at 1, 3, 15 and 1,500 pages: no console errors, not blank, click lands on the right page while things move, reduce motion is still, and one graphics context with steady memory after 20 switches.
- **`graph-cdp.mjs`:** the same essentials in the packaged app, plus frame and GPU times.

## UI testing (Cua Driver)

Load the `cua-ui-testing` skill and add to `app/tests/ui-scenarios.md`.

1. **Layers:** the automated tests above run first. Cua covers clicking through the packaged app.
2. **Scenarios:** update 21 for five presets, then add:
   - 28: choose Extreme in every style. Each loads, draws all 11 pages, and leaves nothing of the last style behind.
   - 29: at Extreme, open a page from `Pages`. The camera arrives, the page is sharp, its label is readable and its links react.
   - 30: at Extreme, tick `Reduce motion`. The scene is still and fully detailed.
   - 31: at Extreme, play the timeline. Pages arrive one by one to all 11.
   - 32: at Extreme, enter and leave focus mode. The film camera starts, and stops on input.
   - 33: restart with Extreme saved, then run once with `--quality low`. Extreme is still saved afterwards.
3. **Never press:** "Open original", external links, "Change vault", "Choose vault", or anything outside the Lantern window.
4. **Foreground only, for me:** how grabbing, throwing and the pointer effects feel, smoothness, and the desktop's speed. Cua has no background hover in WebView2, so test grab and throw through `graph-cdp.mjs`. A black screenshot of the canvas means a foreground check is needed, not a failure.
5. **Hooks:** in `--test-mode`, a fixed seed and a clock that tests can step. `data-graph-*` attributes for the preset in use, physics awake or settled, and shaders ready. Log preset changes, resolution drops and device loss to `lantern.log`.

## Done means

- All five presets work in all seven styles, with every test passing and the targets met or renegotiated with me.
- Each style looks right at 1, 3, 15 and 1,500 pages, in every mode it supports.
- Neon's review points are answered in `docs/decisions.md`.
- The gallery shows before and after for each style, and all five presets side by side.
- The report lists what was built, what was checked, what wasn't, and what I need to look at myself.

Out of scope: sound, new styles, and the E15 extras (shortest path, minimap, filters, first-person camera, cluster collapse).

Start by reading the files above, then run the renderer test and write the plan.
