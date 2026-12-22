# Realistic graph styles — reference notes and renderer test (Phase 10, step 1)

What real photographs show for each style, and which renderer can draw it. Claude opened every source on 2026-12-22.
Photographs are for looking at only: none is copied into Lantern, and no code is copied from any source here.

## Renderer test

A throwaway app (`app/renderer-test/`, removed before merging) drew the same scene three ways: particles moved on the
GPU, depth of field, temporal anti-aliasing. It ran as a **packaged release build with Lantern's own CSP and no browser
flags**, on the laptop (Radeon 880M, WebView2 159). Figures: `graph-gallery/bench/renderer-laptop.json`.

- **WebGPU works in the packaged app.** A real adapter (amd, rdna-3, not a software one), in a secure context, with GPU timers.
- GPU time per frame under steady load, 262,144 particles (median ms):

| Path | 1920×1080 | 2944×1840 | First start | Longest freeze while starting | Back after a GPU crash |
|---|---|---|---|---|---|
| three.js `WebGPURenderer` on WebGPU | 8.5 | 23.0 | 0.5–0.7 s | 20–42 ms | 1.1 s |
| The same code on its WebGL2 backend | 8.9 | 20.6 | 0.3–0.6 s | **212–480 ms** | 0.6 s |
| Own `WebGLRenderer` + GLSL, float textures | 6.5 | 15.2 | 0.1–0.2 s | 26–83 ms | 0.2 s |
| WebGPU without depth of field | 5.4 | 13.7 | | | |
| WebGPU drawn at 0.6 and rebuilt to full size (`TAAUNode`) | 6.8 | 16.8 | | | |

- **Our own WebGL2 is faster here**, but not because of WebGL: three.js's depth-of-field pass costs 9 ms of the 23
  (80 samples a pixel). A cheaper pass of our own closes most of that. How long moving the particles takes is much the
  same on all three (1.4 to 2.4 ms for a million).
- **The whole film chain** (occlusion, depth of field, upscaling, motion blur, light shafts, bloom; particles reading page
  positions) draws the same picture on both backends. Median ms, WebGPU / WebGL2 backend:

| Canvas | Drawn at 100 % | Drawn at 60 % |
|---|---|---|
| 1920×1080 | 17.8 / 18.3 | 14.8 / 15.6 |
| 2944×1840 | 39.8 / 45.7 | 33.0 / 31.9 |
| 3840×2160 | 66.3 / 55.5 | 48.4 / 44.8 |

  At 4K the laptop's figures wander by a third between runs. They show the cost of the canvas size, not of the backend.
- 20 starts and stops in a row: steady memory on all three.
- **Limits of this test:** one scene, one GPU. The desktop hasn't been measured. A third GPU crash within one run made
  the browser block WebGL for that page.

Four things learned that the build must follow:
1. With `frameAutoUpdate` on, a second draw between two screen refreshes silently skips every effect pass and gives
   false times. Lantern's loop must call `renderer.updateFrame()` once per frame itself.
2. GPU timers are only collected in `updateFrame()`. Timers that are never collected pile up and crash the page.
3. Particles moved on the GPU need their own velocity output, or temporal anti-aliasing smears them.
4. Particles drawn before the occlusion pass leave dark blotches in it, so they're drawn after.

## What makes each scene look real

### Lantern festival
Sources: [Yi Peng, San Sai](https://commons.wikimedia.org/wiki/File:Yi_peng_sky_lantern_festival_San_Sai_Thailand.jpg) (CC BY-SA 3.0),
[Yi Peng, Chiang Mai](https://commons.wikimedia.org/wiki/File:Festival_Yi_Peng._ChiangMai,_Tailandia._(17199713867).jpg) (CC BY-SA 2.0),
[lantern being released](https://commons.wikimedia.org/wiki/File:YI_PENG_LANTERN_FESTIVAL_THAILAND.jpg) (CC0),
[Borobudur](https://commons.wikimedia.org/wiki/File:Borobudur_Dalam_Kerumunan_Lentera.jpg) (CC BY-SA 4.0),
[one lantern at dusk](https://commons.wikimedia.org/wiki/File:Chinese_lantern_(7914625430).jpg) (CC BY 2.0),
[night reflections, Kodaikanal](https://commons.wikimedia.org/wiki/File:Night_Reflection_at_Kodaikanal.jpg) (CC BY-SA 4.0),
[mist on Bohinj](https://commons.wikimedia.org/wiki/File:Misty_morning_by_Bohinj_lake_(3849327601).jpg) (CC BY 2.0),
[Wikipedia: Sky lantern](https://en.wikipedia.org/wiki/Sky_lantern) (CC BY-SA 4.0).

- **Shape:** a tube or a barrel slightly wider at the top, never a ball. The top is a folded or flat sheet with
  corners, often lopsided. The mouth is a thin hoop, narrower than the body.
- **Light:** brightest just above the mouth, falling off to dull orange or pink at the top. The flame is the only
  white-hot thing. Paper glows less than people draw it.
- **From below you look into the mouth:** a lit inner wall, a flame, a thin cross wire. That view is what makes a
  far-off dot still read as a lantern.
- **Paper:** glued seams show as darker lines; long soft creases run down the side; a slight mottle.
- **Every lantern leans** its own way by 5 to 25 degrees, and neighbours lean alike because they share the wind.
- **Water:** lights become vertical streaks, broken into dashes by ripples, longer than the light itself. Dark hills
  reflect darker than they are. Mist lies in one flat band above the far shore, not everywhere.
- **Fakes to avoid:** all the same size and tint, upright, evenly spaced, a halo round each.

### Neural
Sources: [4-week-old neurons](https://commons.wikimedia.org/wiki/File:4-week-old_neurons_(7184654817).jpg) (CC BY 2.0),
[hippocampal neuron 40×](https://commons.wikimedia.org/wiki/File:Pyramidal_hippocampal_neuron_40x.jpg) (CC BY-SA 2.5),
[Golgi-stained cell](https://commons.wikimedia.org/wiki/File:GolgiStainedPyramidalCell.jpg) (CC BY-SA 3.0),
[spine shapes](https://commons.wikimedia.org/wiki/File:Geometric_characteristics_of_dendritic_spines.png) (CC BY 4.0),
[integrate-and-fire](https://en.wikipedia.org/wiki/Biological_neuron_model) (CC BY-SA 4.0).

- **Cell bodies are teardrops and pyramids**, drawn out into the thick dendrite: there's no line where one starts.
- **Dendrites** fork at narrow angles, get thinner at each fork, and wander. They have a rough outline from spines:
  short stalks with small heads, uneven in number.
- **Depth:** a very thin sharp layer. Everything else is a soft grey shape, and there are many of those. That blur is
  most of what says "microscope".
- **The background is tissue**, a crowd of dim nuclei, not empty black.
- In light mode the real picture is Golgi stain: near-black cells on amber.
- **Fakes to avoid:** spheres with sticks, equal thickness, glowing outlines, a flat navy backdrop.

### Black hole
Sources: [NASA accretion disc visualisation](https://science.nasa.gov/svs/black-hole-accretion-disk-visualization/) (NASA media, credit Goddard/Jeremy Schnittman),
[Bruneton, A Real-time High-quality Black Hole Shader](https://ebruneton.github.io/black_hole_shader/) ([BSD-3-Clause](https://github.com/ebruneton/black_hole_shader)).

- The far side of the disc arches over the shadow and a thinner image of its underside curves below it. Inside those
  is a hair-thin ring. Between ring and disc it's black.
- Seen from the edge, the side coming towards you is clearly brighter; from above, both sides are equal.
- The gas is many fine concentric streaks with gaps, not smoke.
- **Method worth following:** Bruneton precomputes how far each ray bends into a table, so every pixel costs the same,
  however close it passes. No step-by-step march is needed. Lantern writes its own from the equations.

### Galaxy
Sources: [M51](https://commons.wikimedia.org/wiki/File:Messier51_sRGB.jpg) (public domain),
[M101](https://commons.wikimedia.org/wiki/File:M101_hires_STScI-PRC2006-10a.jpg) (CC BY 4.0),
[Pillars of Creation](https://commons.wikimedia.org/wiki/File:Pillars_of_creation_2014_HST_WFC3-UVIS_full-res_denoised.jpg) (public domain),
[sunspot and granulation](https://commons.wikimedia.org/wiki/File:Sunspot_with_exceptional_detail_(noao-5016).jpg) (CC BY 4.0).

- **Dust does the drawing.** Thin dark brown lanes run along the inner edge of each arm and branch across it.
- Core cream-yellow, arms pale blue-grey, star-forming knots small, pink, and strung along the arms like beads.
- Arms are ragged and broken. Most of the disc is dim; only the core and the knots are bright.
- Up close, gas has hard lit edges facing the star and soft dark bodies behind.
- A star's surface is a net of small bright cells with dark borders, darker towards the rim.
- **Fakes to avoid:** smooth spirals, purple haze, saturated colour everywhere.

### Topographic
Sources: [Moorea from the air](https://commons.wikimedia.org/wiki/File:Moorea_-_Vue_avion_(1).JPG) (CC BY-SA 3.0),
[Bora Bora](https://commons.wikimedia.org/wiki/File:Bora_Bora_(16542797633).jpg) (CC BY 2.0),
[Low Point lighthouse](https://commons.wikimedia.org/wiki/File:20161001_Low_Point_Lighthouse_Aerial_1.jpg) (CC BY-SA 4.0),
[Archipelago Sea](https://commons.wikimedia.org/wiki/File:Archipelago_Sea.jpg) (attribution, Radosław Botev).

- **Ridges and gullies** run from peak to shore: erosion, not bumps. Forest is dark, rough and nearly colourless.
- **Water carries the picture:** deep blue-black, a sudden turquoise shelf, and one thin broken white line of foam.
- Air: distance turns everything pale blue. Small clouds sit on the peaks.
- A lighthouse is tiny: white tower, bare ground round it, a path. In low light, sea and sky are nearly one tone and
  islands are dark shapes.

### Constellation
Sources: [A touch of airglow, ESO](https://commons.wikimedia.org/wiki/File:A_touch_of_airglow_(15019-20_dansky_airglow2-cc).jpg) (CC BY 4.0),
[A silent watcher, ESO](https://commons.wikimedia.org/wiki/File:A_silent_watcher_(potw2412a).tiff) (CC BY 4.0),
[Bayer's Uranometria, Orion](https://commons.wikimedia.org/wiki/File:Uranometria_orion.jpg) (public domain).

- The sky isn't black: grey-violet overhead, green and yellow bands of airglow near the horizon.
- Thousands of faint stars, few bright ones. Colour shows only in the bright ones.
- The Milky Way is a mottled grey band split by dark dust, with a few small pink patches.
- Atlas: warm fibrous paper with a fold down the middle; stars are engraved asterisks by brightness, not dots; the
  Milky Way is stippled; sky bands are ruled lines; line width swells and tapers.

## Physics

- **Many small steps beat many iterations.** [Small Steps in Physics Simulation](https://diglib.eg.org/items/322424d5-a24f-490a-a6bb-542233852032)
  (Macklin and others, 2019): splitting a frame into n sub-steps with one solve each is stabler and less springy than
  one step with n solves. The page and cord solver works this way. Written from the idea, no code copied.
- **Integrate-and-fire:** charge leaks away, input adds to it, crossing a threshold fires and resets it, then the cell
  rests for a moment (the neuron-model source above). The rest period also keeps flashes under three a second.
