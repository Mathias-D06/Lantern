# Graph visual styles — research report (Phase 8, step 2)

Research for switchable graph styles in Lantern (`docs/plans/phase-8.md`, F4). Neon researched visual styles
and prior art in an isolated hand-off (`handoffs/2026-12-21-phase-8-research-styles/RESULT.md`); Claude
researched interaction styles, rendering approaches and the black-hole technique, then re-opened every source
Neon cited. Everything here was opened on 2026-12-21.

- `[n]` = a source from Neon's fetch log (table at the end), re-opened by Claude.
- `[Rn]` = a source Claude opened.
- **Estimate** = a judgement, not a measurement. The prototypes and the bench (steps 3–4) measure.
- Licences: GPL, AGPL, ELv2 and unlicensed sources are marked **no copy**. Lantern copies no code from them,
  and none from MPL-2.0 or CC BY-NC sources either, without the user's yes.

## Shortlist: 6 styles to prototype

| # | Style | Why | Light mode | Effort | Engine (to test) |
|---|---|---|---|---|---|
| 1 | **Neural** | your "neurons firing": glowing somas, curved dendrites, pulses on open, hover and path | yes (inked curves, no additive glow) | M | 3d-force-graph + instanced nodes + particles + selective bloom |
| 2 | **Galaxy** | the best overview of clusters and age: arms per cluster, stars by links and `created`, nebulae that clear as you zoom in (a working plugin does this at 2,600 notes > 60 fps [24]) | dark-only | M | own three.js scene: `Points` shader, precomputed layout |
| 3 | **Black hole** | your stardust-round-a-black-hole: notes orbit inward by links or recency; lensing by one cheap image pass, not a ray-march | dark-only | L | own three.js scene + image-space lens pass |
| 4 | **Lantern festival** | Lantern's own image: warm paper lanterns rising by `created`, one draw call | yes (sunlit paper, dark rims) | M | InstancedMesh + gradient shader |
| 5 | **Constellation** | the most readable at 10,000 nodes and the cheapest; flat star chart with MST lines and hover labels | yes (ink on vellum) | S | `Points` + `LineSegments`, 2D layout; cosmos.gl as the 10,000-node test |
| 6 | **Topographic archipelago** | the light-mode flagship: clusters as contour islands, hubs on peaks; fixed terrain cost, static | yes (best) | M | displaced `PlaneGeometry` + instanced pins |

These are Neon's top 6; Claude, checking them against the interaction and rendering research, would pick the
same six. Three are dark-only, three work in both modes, so every
theme in both modes gets at least three styles. If you'd rather prototype five, drop Topographic: it's the one
furthest from the "space" brief.

**Prototype installs (asked at Stop 1)**, into `prototypes/graph-styles/node_modules/` only (git-ignored):

| Package | Version | Licence | Unpacked size | Why |
|---|---|---|---|---|
| `three` | 0.188.0 | MIT | 19.2 MB | scenes, shaders, post-processing for styles 2–6 |
| `3d-force-graph` | 1.81.5 | MIT | 16.8 MB | style 1 and today's app shell |
| `d3-force-3d` | 3.0.9 | MIT | 0.1 MB | precomputed layouts for the plain-three styles |
| `@cosmos.gl/graph` | 3.6.2 | MIT | 6.0 MB | GPU layout test for 10,000 nodes (style 5) |
| `vite` | 8.4.5 | MIT | 2.6 MB | dev server and the one-file bench build |
| `typescript` | 7.1.2 | Apache-2.0 | 4.3 MB | types |
| `playwright-core` | 1.66.1 | Apache-2.0 | 14.2 MB | headless Edge smoke checks; no browser download |

Sizes are each package's own unpacked size from the npm registry; with dependencies the folder is likely
100–200 MB (**estimate**). A one-file bundling plugin for the bench, if Vite can't do it alone, is asked
separately when needed.

**Suggested theme pairings** (Phase 9 builds the token interface; any style works with any theme):
Galaxy ↔ Aurora · Black hole ↔ Aurora or Classic dark · Lantern festival ↔ Glassmorphism (its brass-amber
fields) · Neural ↔ Material 3 Expressive or Classic · Constellation ↔ Bauhaus (flat geometric chart) ·
Topographic ↔ Neumorphism or Glass light.

## Visual styles (13)

Neon's assessments, kept as it wrote them except where marked *Corrected*. The "Readable at" row is an
estimate throughout. Lantern's constraints applied: no remote assets (procedural shaders and textures only),
theme tokens (`--graph-bg`, `--graph-link`, `--graph-selected`, `--palette-0..7`, `--group-0..7`),
Okabe–Ito legibility in Classic, light `#F8FAFC` vs dark `#0F172A`, reduce motion stops drift and pulses,
1,500 nodes at 60 fps on the desktop (RX 9070 XT) and 30 fps on the laptop.

### 1. Neural
| | |
|---|---|
| Looks | glowing somas sized by `links_in`, curved dendrite links, signal pulses along edges on hover, selection and recent edits [14] [30] [44] |
| Interactions | neighbour cascade, focus with a shortest-path "photon" replay [44], hub expand/collapse [30] |
| Readable at 150 / 1,500 / 10,000 | excellent / good with dimming and zoom labels / poor unless idle links flatten to faint lines and pulses stay within 1–2 hops |
| Technique | `InstancedMesh` somas, batched line segments [3] or 3d-force-graph particles [14], selective `UnrealBloomPass` [4] [13] |
| Cost | medium on an iGPU: instancing is cheap, bloom costs fill rate; a DPR cap of 1.5 and unlit materials helped a 3,900-note build [44] |
| References | [3] [4] three.js examples (MIT [2]); [13] [14] 3d-force-graph (MIT [12]); [29] [30] neural-graph-3d (MIT); [43] [44] second-brain-3d (MIT); [50] brainbase (ELv2, **no copy**) |
| Effort | M |
| Lantern fit | dark and light: light drops additive bloom for inked curves, solid Okabe–Ito somas, dark-cored pulses |

### 2. Galaxy
| | |
|---|---|
| Looks | clusters as spiral arms, stars sized by `links_in`, tinted by age, nebula clouds that fade as you zoom in, a procedural starfield [24] [58] |
| Interactions | overview orbit, legend filters, zoom in to clear nebulae [24], growth timeline [24] |
| Readable | crisp but sparse / ideal (stellar-graph-3d reports > 60 fps at about 2,600 notes and > 35 at about 4,800, on its author's desktop [24]) / good as a map with zoom-culled links |
| Technique | radial-falloff `Points` shader [5], procedural noise nebula sprites, batched lines, optional bloom [4]; GPGPU particles (positions and velocities in float textures, `GPUComputationRenderer`) are the step up for a living galaxy [R29] |
| Cost | low–medium: about 3 draw calls; fade or cull nebula quads to limit overdraw |
| References | [23]–[25] stellar-graph-3d (MIT); [58] threejs-galaxy-generator (MIT); [31] [32] Astra-Graph (0BSD); [5] three.js; [R29] Codrops GPGPU particles (demo licence not stated) |
| Effort | M |
| Lantern fit | **dark-only**: additive stars and nebulae vanish on `#F8FAFC` |

### 3. Black hole
| | |
|---|---|
| Looks | a dark horizon with a glowing accretion disc and lensing ring; notes as orbiting stardust, more linked or newer ones nearer the centre, curved link arcs [24] [27] |
| Interactions | centrality and recency inspection, zoom through orbital rings [27], shortest path, hub focus |
| Readable | dramatic and legible (accretion-disk-3d caps its lists at 150 [27]) / fair with log radial spacing and hover-only links / poor for links, stardust overview only |
| Technique | particle disc + image-space lens pass, or a full-screen geodesic ray-march [55] [57]; see "The black-hole look" below. Picking on undistorted positions (P1) |
| Cost | high if ray-marched (oseiskar: 30+ fps at 1080p on a GTX 750 Ti [55]); medium with a particle disc and a half-resolution lens on the laptop |
| References | [26]–[28] accretion-disk-3d (MIT); [54]–[56] oseiskar/black-hole (MIT code; texture CC BY-NC 2.0, **no copy**); [57] MisterPrada/singularity (no licence, **no copy**; three.js TSL, WebGPU/WebGL) |
| Effort | L |
| Lantern fit | **dark-only**; keep the disc neutral amber/slate so Okabe–Ito stars stay distinct |

### 4. Constellation
| | |
|---|---|
| Looks | a flat or shallow-3D star map: pinpoint stars by `links_in`, thin constellation lines (a minimum spanning tree per cluster, plus links) [49], faint grid, labels on hover or zoom |
| Interactions | fast pan and zoom, search-to-fly, isolate one cluster's constellation [24], keyboard navigation |
| Readable | exceptional / very good (little 3D occlusion) / good: the cleanest at high counts when non-tree links dim until hovered |
| Technique | one `Points` shader (antialiased disc or cross) [5], one `LineSegments` [3], optional twinkle in the vertex shader [49], no bloom |
| Cost | low: 2–4 draw calls; **estimate** 30–60 fps even at 10,000 on the laptop |
| References | [48] [49] constellation-journal (MIT); [24] stellar-graph-3d (MIT); [3] [5] three.js |
| Effort | S |
| Lantern fit | dark and light: ink-on-vellum chart on `#F8FAFC`; reduce motion freezes twinkle and allows full idle sleep |

*Corrected:* constellation-journal shows a fixed 365 stars, one per day of the year [49]; Neon called it a
"365-slot cap".

### 5. Mycelium / roots
| | |
|---|---|
| Looks | organic filaments branching from cluster hubs; notes as spores; links grow in by `created` [7] [59] |
| Interactions | growth replay, tracing a cluster's roots, local neighbourhoods |
| Readable | very good / fair (bridges tangle unless faint) / poor with tubes |
| Technique | space-colonisation or spanning-tree backbone as merged low-sided `TubeGeometry` [7] [59], thin lines for minor links, instanced spores, a growth shader |
| Cost | medium–high: tube vertices explode past 1,500 links unless only the backbone is tubed |
| References | [7] three.js extrude-splines; [59] Evergrove (MIT, a space-colonisation tree generator) |
| Effort | L |
| Lantern fit | dark and light |

### 6. Bioluminescent ocean
| | |
|---|---|
| Looks | deep water with `FogExp2` haze, bobbing translucent glowing orbs, drifting plankton, faint filaments [5] [4] |
| Interactions | exploratory fly-through; fog hides distant clutter |
| Readable | clear / good locally, hides distant clusters / fair locally, poor globally |
| Technique | `FogExp2` [5], Fresnel rim-glow `InstancedMesh`, additive plankton billboards [5] [62], low-alpha links |
| Cost | medium: scale plankton and bloom down on the laptop |
| References | [5] [4] three.js; [62] [63] threejs-fireflies (MIT) |
| Effort | M |
| Lantern fit | **dark-only** |

### 7. Solar system / orrery
| | |
|---|---|
| Looks | cluster hubs as suns, linked notes as planets on ring tracks, source-summaries as moons [24] [32] [60] |
| Interactions | cluster drill-down, time scrubbing [60], provenance (summaries orbiting their topics) |
| Readable | very good / good per system, busy where cross-links cross orbits / poor flat, needs collapsed systems |
| Technique | instanced spheres, batched orbit lines, emissive suns and lens flare [6] |
| Cost | low–medium without real-time shadows |
| References | [60] cygnostik/orrery (MIT); [61] bitterstoat/orrery (CC0-1.0); [6] three.js lens flares; [32] Astra-Graph (0BSD) |
| Effort | M |
| Lantern fit | dark and light (brass-and-ink orrery on light) |

*Corrected:* cygnostik/orrery uses approximate JPL orbital elements and a hand-crank time control [60]; it
doesn't say "deterministic Keplerian angles". For Lantern, orbit angles would be computed from the note, not
from astronomy.

### 8. Lantern festival
| | |
|---|---|
| Looks | tapered paper lanterns with a warm inner gradient, drifting up in cluster "thermals", tied by faint threads [62] [64] |
| Interactions | calm browsing; the selected lantern brightens and lifts; launch replay by `created` |
| Readable | iconic / good when idle threads dim / fair–poor (swap distant lanterns to sprites) |
| Technique | one `InstancedMesh` (about 32 triangles a lantern), procedural gradient shader, instanced halo quads [62], optional selective bloom [4] |
| Cost | low–medium: 1,500 × 32 ≈ 48k triangles in one draw call; no textures; bloom off on the laptop |
| References | [62] [63] threejs-fireflies (MIT); [64] ThreeJSASCIILoyKrathong (MIT; floating krathongs and rising lanterns drawn as coloured ASCII); [4] three.js |
| Effort | M |
| Lantern fit | dark and light (sunlit paper and dark rims in light, no additive wash-out) |

### 9. Holographic / geodesic sphere
| | |
|---|---|
| Looks | notes on a translucent geodesic sphere; above 150 notes, one sphere per cluster with bundled arcs between them [34] |
| Interactions | globe orbit, click a sphere to zoom in, orphan check |
| Readable | very good / good with the split / fair |
| Technique | wireframe icosahedron, instanced surface nodes, bundled fat lines [9] |
| Cost | low: fixed placement, no physics, sleeps idle |
| References | [33]–[35] obsidian-holo-graph (MIT; galaxy view above a default of 150 notes, glow 0 by default) |
| Effort | M |
| Lantern fit | dark and light |

### 10. Knowledge metropolis / code city
| | |
|---|---|
| Looks | clusters as districts; notes as towers, taller when more linked; backlink sky-bridges on focus [45] |
| Interactions | spatial memory, hubs as skyscrapers, district filters, isometric overview |
| Readable | very good / good / fair skyline, crisp on zoom |
| Technique | one instanced box mesh with per-instance height and colour, procedural windows, hover lines |
| Cost | low: 10,000 boxes ≈ 120k triangles in one draw call; static |
| References | [45]–[47] Hypernovum (**AGPL-3.0, idea only, no copy**) |
| Effort | M |
| Lantern fit | dark and light |

*Corrected:* in Hypernovum, height follows link count only in its whole-vault fallback; in project mode it
follows priority [45].

### 11. Topographic archipelago
| | |
|---|---|
| Looks | a 2.5D relief map: cluster density raises contour-banded islands; hubs on peaks, leaves on shorelines, bridges arc over water [10] |
| Interactions | spatial landmarks, clusters vs. bridges, calm atlas browsing beside the Pages list |
| Readable | excellent / very good (height separates hubs without 3D overlap) / good |
| Technique | `PlaneGeometry` displaced by a 2D density field (three.js's terrain example uses a 256 × 256 noise heightmap [10]), contours by `fwidth` in the fragment shader, instanced pins |
| Cost | low: fixed-size terrain, no post-processing, static |
| References | [10] three.js terrain example |
| Effort | M |
| Lantern fit | dark and light (best in light) |

### 12. Refractive crystal lattice
| | |
|---|---|
| Looks | faceted glass polyhedra linked by frosted rods [8] |
| Interactions | close-up subgraph inspection |
| Readable | crisp / fair / poor (specular noise) |
| Technique | `MeshPhysicalMaterial` transmission [8] on the desktop or Fresnel + environment lighting on the laptop |
| Cost | high with real transmission (an extra scene pass); medium with Fresnel |
| References | [8] three.js physical transmission |
| Effort | M (Fresnel) / L (transmission) |
| Lantern fit | dark and light |

### 13. Circuit board / subway schematic
| | |
|---|---|
| Looks | a PCB or transit map: pads and stations, hubs as chips, 45°/90° fat-line buses, slow packets [9] |
| Interactions | multi-hop path tracing, provenance chains (summary → topic) |
| Readable | excellent / good on layered planes / fair–poor (45° routing crowds) |
| Technique | `Line2` fat lines with `alphaToCoverage` [9], instanced pads, orthographic camera |
| Cost | low–medium, no bloom |
| References | [9] three.js fat lines |
| Effort | M–L |
| Lantern fit | dark and light |

## Interaction styles (14)

| # | Interaction | How it's built here | Suits | Reduce motion / keyboard | Ref |
|---|---|---|---|---|---|
| I1 | Orbit camera | `OrbitControls`: drag to orbit, wheel to zoom, right-drag or arrow keys to pan; damping off by default (0.05 when on); 3d-force-graph `controlType('orbit')` | every 3D style; the default | no damping or auto-rotate; arrow keys already pan | [R7] [R1] |
| I2 | Fly / first person | `FlyControls` (free movement, roll, drag-to-look, auto-forward); 3d-force-graph `controlType('fly')` | galaxy, ocean, black hole | auto-forward never on; our key bindings listed in the UI | [R8] [R1] |
| I3 | Click to focus, fly in | `cameraPosition(pos, lookAt, ms)`; the example stops 40 units out along origin→node over 3,000 ms | all | 0 ms (a cut) | [R9] |
| I4 | Neighbour highlight on hover | give each node `neighbors` / `links` at load; on hover fill highlight sets and re-apply colour, width, particles | all; essential at 1,500+ | focusing a Pages-list row highlights the same set | [R10] |
| I5 | Search flies to a note | the app's search → `flyTo(id)` + I4 | all | as I3 | app |
| I6 | Time scrubber | nodes appear in `created` order; Obsidian's "Animate" is a time-lapse by creation time; second-brain-3d has a "Genesis" replay [44] | mycelium, galaxy, lantern festival | a slider that steps without animating; needs `created` (F3) | [R11] [44] |
| I7 | Filter by group or type | Obsidian: filters (search, tags, orphans) and colour groups | all | plain controls | [R11] |
| I8 | Local graph, depth slider | Obsidian's local graph: the open note and its neighbours to depth N | all; the answer to "too busy" | plain control | [R11] |
| I9 | Cluster collapse / expand | the cytoscape expand-collapse pattern (that extension is unmaintained: idea only); in 3D a cluster becomes one node | galaxy, orrery, holo spheres | no animation | [R12] |
| I10 | Shortest path | graphology's bidirectional (unweighted) or Dijkstra (by `weight`) shortest path; light and pulse the path; second-brain-3d's Shift-click "photon" [44] | neural, constellation | static highlight | [R13] [44] |
| I11 | Resurface pulse | the dashboard's Today picks pulse once in the graph | neural, lantern festival | a static ring | app |
| I12 | Semantic zoom | sigma's `labelRenderedSizeThreshold` (labels only above a rendered size) with label density and grid settings; in 3D, label a node when its projected size passes a threshold, nearest N only; Apoo711's plugin has a label-distance cutoff [19] | all; needed for readable labels at 1,500+ | labels never animate | [R14] [19] |
| I13 | Minimap | cytoscape-navigator's bird's-eye view; in 3D a small top-down view rendered every few frames | galaxy, black hole | — | [R15] |
| I14 | Keyboard-only navigation | data-navigator's model: a navigation graph and a semantic HTML layer over WebGL; Lantern has the Pages list already, plus arrow keys to neighbours and Enter to open | all; the list view is the fallback | — | [R16] |

Reduce motion follows the OS setting (`prefers-reduced-motion`; on Windows: Settings → Accessibility → Visual
effects → Animation effects), which the app already reads [R17].

## Rendering approaches

| Approach | What it gives | Scale it states | Fit for Lantern | Licence | Ref |
|---|---|---|---|---|---|
| **3d-force-graph** (the app's library) | custom three.js objects per node and link, `postProcessingComposer()` with a bloom example [13], directional link particles [14], trackball / orbit / fly controls, animated camera, `pauseAnimation`, d3-force-3d or ngraph physics, `optimizeNodeRendering` (InstancedMesh) | no fps figures; examples named "~4k elements", "~75k elements", "1M nodes" | the shell for node-and-link styles up to 1,500 nodes; keeps picking, camera and the idle pause | MIT | [R1] [12] |
| react-force-graph | React bindings over the same libraries | — | not needed: `GraphView.tsx` drives 3d-force-graph imperatively | MIT | [R2] |
| **Plain three.js** | `InstancedMesh` (many objects, one draw call; raycasting only via a bounding sphere, so picking is ours), `Points`, custom shaders, `EffectComposer` → `RenderPass` → `UnrealBloomPass` → `OutputPass`; selective bloom by layers [4] | — | styles that need tens of thousands of glowing points or a full-screen pass | MIT | [R3] [R4] [R5] |
| **cosmos.gl** | force layout and drawing on the GPU, WebGL 2 via luma.gl | "hundreds of thousands of points and links" | the 10,000-node test, 2D; needs float-texture extensions (fine on desktop Edge, to check in WebView2) | MIT | [R6] |
| sigma.js | WebGL graph drawing on graphology; label thresholds | "hundreds of thousands of nodes and edges" | a flat 2D view; llm_wiki uses it on the same Tauri v2 + React stack [40] | MIT | [R18] [R14] |
| regl | a functional WebGL wrapper | — | too low-level; cosmos.gl left it for luma.gl | MIT | [R19] |
| WebGPU (three.js `WebGPURenderer`) | WebGPU first, falls back to WebGL 2 | — | MDN: "limited availability", secure contexts only; not this phase | MIT | [R20] [R21] |

**What the prior art teaches about speed** (all self-reported by their authors): run physics off the main
thread and stop it when it cools (Apoo711 claims 50,000+ nodes at 60+ fps and 0 % idle CPU [19]); save the
settled layout (speed-graph reopens in 0.06 s and reports 8.3 ms a frame on 25,300 notes against 124 ms for
Obsidian's built-in graph, on one MacBook [37]); cap the pixel ratio at 1.5 and use unlit materials
(second-brain-3d, about 3,900 notes [44]); lower effects automatically when fps stays low (stellar-graph-3d
[24], accretion-disk-3d [27]), which is what Phase 9's quality presets do.

## The black-hole look and its cost

1. **Full-screen geodesic ray-march** (physically based): each pixel's ray is integrated through the
   Schwarzschild metric in a fragment shader. oseiskar/black-hole: "30+ fps at resolution 1920 x 1080" on a GTX
   750 Ti at high quality; low step counts bend light slightly too much [R22]. "Gargantua": one full-screen
   quad, "up to 190 steps per pixel, 340 on the high tier", 8 jittered frames accumulated, no rendering when
   nothing moves, bloom with a SavePass so the shadow stays black [R23]. Cost is pixels × steps: full
   resolution with hundreds of steps is the likely cause of the 22 fps you saw (**guess**: that video's code
   isn't known).
2. **Image-space lens pass** (an art look, cheap): draw the scene to a texture, then one full-screen pass bends
   each pixel's lookup round the lens. Gaia Sky has a `GravitationalDistortionFilter` taking the mass position
   in pixels [R25] (MPL-2.0, **no copy**); celestia.Sci renders to an FBO and lenses it on a full-screen quad,
   calling its weak-field method unfit for real black holes [R26].
3. **Analytic deflection**: closed-form deflection from each ray's impact parameter instead of integrating;
   its author says it's simple enough for a browser [R27].

**For Lantern:** draw the graph normally (stardust on orbits), bend it with pass 2 or 3 round the centre, and
draw the disc as its own shader on a ring mesh. **Estimate:** under 2 ms a frame at 1080p on the desktop; half
resolution on the laptop. Picking and labels use undistorted positions (P1). The full ray-march is at most an
Ultra preset.

## Prior art

| Project | Licence | Stack | Does well | Does badly | Idea for Lantern |
|---|---|---|---|---|---|
| AlexW00/obsidian-3d-graph [15] [17] | MIT | D3-based 3D graph (396 stars) | the baseline 3D Obsidian graph | main-thread physics on big vaults (**Neon's estimate**) | the default needs custom rendering at scale |
| Apoo711/obsidian-3d-graph [18] [19] | MIT | 3d-force-graph, three.js instancing, Rust/WASM SIMD Barnes-Hut octree in a worker (88 stars) | claims 50,000+ nodes at 60+ fps; physics pauses when cool; label-distance setting | generic shapes | off-thread physics, cooling, label distance |
| kctekn/obsidian-TagsRoutes [21] | MIT | 3d-force-graph (103 stars) | tags as nodes | per-node text sprites cost memory (**Neon's estimate**) | labels on hover, focus or nearest N |
| thor040175/stellar-graph-3d [23] [24] | MIT | three.js + d3-force-3d in a worker | galaxy, spiral, constellations, hubs as black holes, age colours, time travel, colour-blind palette, auto-throttling; > 60 fps at 2,600 notes | dark, many settings | zoom-fading nebulae, fps auto-throttle |
| dailsondan-tech/accretion-disk-3d [26] [27] | MIT | three.js, all visuals procedural | black-hole disc, zoom through rings, auto quality, pause when hidden or idle | lists capped at 150; Portuguese UI | procedural-only (CSP-safe), ring layers by zoom |
| Enrique111-tech/neural-graph-3d [29] [30] | MIT | TypeScript | labels fade in with zoom; layers / core / explore modes | unbenchmarked | zoom label fade, layer-by-group |
| mithil-dorle/Astra-Graph [31] [32] | 0BSD | Canvas2D with 3D projection, Barnes-Hut | 6 layouts, pulses scaled by degree, anti-overlap labels, 2-hop focus | no GPU shaders | degree-scaled pulses, label overlap guard |
| Viseth404/obsidian-holo-graph [33] [34] | MIT | three.js | cluster spheres above 150 notes with bundled arcs; glow 0 by default | monochrome mode hides clusters | bundled arcs between clusters |
| jrayas/speed-graph [36] [37] | 0BSD | Rust/WASM layout, Canvas/WebGL2 | 8.3 ms a frame on 25,300 notes; saved layout | shapes need guides | persist the settled layout |
| noduslabs/infranodus-obsidian-plugin [38] | AGPL-3.0, **no copy** | plugin for a cloud service (179 stars) | topic-gap analysis | needs an API key and servers | local bridge and gap cues |
| nashsu/llm_wiki [39]–[42] | GPL-3.0, **no copy** | Tauri v2, React 19, sigma 3, graphology, Louvain, ForceAtlas2 (22.4k stars) | fast 2D on Lantern's exact stack | no 3D | keep a crisp 2D option |
| paultaki/second-brain-3d [43] [44] | MIT | Python + three 0.185 + 3d-force-graph 1.73 + bloom + sprite text | no network; about 3,900 notes; pulse off under reduced motion; Genesis replay; Shift-click path photon | brain silhouette distorts clusters | DPR cap 1.5, unlit glow, path photon |
| Pardesco/hypernovum [45] | AGPL-3.0, **no copy** | three.js, Zustand (102 stars) | 3D code city with backlink arcs | AGPL; agent-ops focus | district packing |
| VrtxOmega/constellation-journal [48] [49] | MIT | Electron + three.js shaders | Fibonacci sphere, K-means + Prim's MST constellations, twinkle, local only | 365 fixed stars | MST lines inside clusters |
| noahsioo/brainbase [50] [51] | ELv2, **no copy** | TypeScript | spreading activation | ELv2; AI-memory focus | a decaying 1–2-hop glow on click |
| zhiwehu/second-brain-graph [52] [53] | **unclear**: README says MIT, no LICENSE file; **no copy** until clarified | Vite + React + three.js 3D / Canvas 2D | 3D/2D switch, dark/light, read-only wiki | one 2,100-line file | shared-state 3D/2D toggle |
| Neomas [R28] | closed (commercial) | macOS app | — | its site shows no graph view | none for the graph |

## Sources

### Claude's (opened 2026-12-21)
| | URL | Licence |
|---|---|---|
| R1 | https://github.com/vasturiano/3d-force-graph | MIT |
| R2 | https://github.com/vasturiano/react-force-graph | MIT |
| R3 | https://threejs.org/docs/pages/InstancedMesh.html | MIT (three.js) |
| R4 | https://github.com/mrdoob/three.js/blob/dev/examples/webgl_postprocessing_unreal_bloom.html | MIT |
| R5 | https://github.com/mrdoob/three.js | MIT |
| R6 | https://github.com/cosmosgl/graph | MIT |
| R7 | https://threejs.org/docs/pages/OrbitControls.html | MIT |
| R8 | https://threejs.org/docs/pages/FlyControls.html | MIT |
| R9 | https://github.com/vasturiano/3d-force-graph/blob/master/example/click-to-focus/index.html | MIT |
| R10 | https://github.com/vasturiano/3d-force-graph/blob/master/example/highlight/index.html | MIT |
| R11 | https://obsidian.md/help/Plugins/Graph+view | docs |
| R12 | https://github.com/iVis-at-Bilkent/cytoscape.js-expand-collapse | MIT, unmaintained |
| R13 | https://graphology.github.io/standard-library/shortest-path.html | MIT (https://github.com/graphology/graphology) |
| R14 | https://www.sigmajs.org/reference/settings/ | MIT (sigma.js) |
| R15 | https://github.com/cytoscape/cytoscape.js-navigator | MIT |
| R16 | https://github.com/cmudig/data-navigator | MIT |
| R17 | https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion | docs |
| R18 | https://github.com/jacomyal/sigma.js | MIT |
| R19 | https://github.com/regl-project/regl | MIT |
| R20 | https://developer.mozilla.org/en-US/docs/Web/API/WebGPU_API | docs |
| R21 | https://threejs.org/docs/pages/WebGPURenderer.html | MIT |
| R22 | https://github.com/oseiskar/black-hole | MIT code; CC BY-NC 2.0 texture |
| R23 | https://discourse.threejs.org/t/gargantua-a-ray-traced-black-hole-in-my-portfolio-webgl-one-draw-call/94960 | none stated |
| R24 | https://discourse.threejs.org/t/real-time-schwarzschild-binary-black-hole-lensing-in-webgl-with-an-honest-writeup-of-where-the-two-body-integrator-breaks/94150 | poster says MIT; repo not opened |
| R25 | https://gaia.ari.uni-heidelberg.de/gaiasky/docs/javadoc/latest/gaiasky/render/postprocess/filters/GravitationalDistortionFilter.html | MPL-2.0 (https://codeberg.org/gaiasky/gaiasky) |
| R26 | https://mainenginestart.blogspot.com/2015/02/gravitational-lensing-framework-in.html | none stated |
| R27 | https://anickl.github.io/writeups/black-hole.html | none stated |
| R28 | https://neomas.app/ | commercial |
| R29 | https://tympanus.net/codrops/2024/12/19/crafting-a-dreamy-particle-effect-with-three-js-and-gpgpu/ | demo licence not stated |

Also opened, nothing usable: https://tympanus.net/codrops/2024/07/18/how-to-create-distortion-and-grain-effects-on-scroll-with-shaders-in-three-js/
(a 2D scroll-distortion effect), https://threejsroadmap.com/ (paid assets; no black-hole page),
https://brandmotion.dev/ (paid prompt store; no lantern demo; no redistribution). Dribbble, Behance, Shadertoy
and Observable weren't searched: Neon named no specific pages there, and they block scripted reading.

### Neon's (fetched by Neon, re-opened by Claude)
Every entry below was re-opened on 2026-12-21. Repos were checked on their GitHub page (licence, stars, the
README claims used above); three.js examples on their source in the three.js repository. Result: all exist.
Corrected: the three marked *Corrected* above (constellation-journal, cygnostik/orrery, Hypernovum); Neon's
"dark-only" for second-brain-3d (its README doesn't say) is dropped; Neomas has no graph view on its site.
Package version pins Neon read from
`package.json` weren't re-checked and are left out. Neon's cached copies weren't kept (`handoff land` copies
only tracked files; see `docs/decisions.md`).

| # | URL | Licence |
|---|---|---|
| 1 | https://threejs.org/examples/ | MIT |
| 2 | https://raw.githubusercontent.com/mrdoob/three.js/dev/LICENSE | MIT |
| 3 | https://threejs.org/examples/webgl_buffergeometry_drawrange.html | MIT |
| 4 | https://threejs.org/examples/webgl_postprocessing_unreal_bloom_selective.html | MIT |
| 5 | https://threejs.org/examples/webgl_points_billboards.html | MIT |
| 6 | https://threejs.org/examples/webgl_lensflares.html | MIT |
| 7 | https://threejs.org/examples/webgl_geometry_extrude_splines.html | MIT |
| 8 | https://threejs.org/examples/webgl_materials_physical_transmission.html | MIT |
| 9 | https://threejs.org/examples/webgl_lines_fat.html | MIT |
| 10 | https://threejs.org/examples/webgl_geometry_terrain.html | MIT |
| 11 | https://api.github.com/repos/vasturiano/3d-force-graph | MIT (repo page; the API returned 403 to Claude) |
| 12 | https://raw.githubusercontent.com/vasturiano/3d-force-graph/master/LICENSE | MIT |
| 13 | https://raw.githubusercontent.com/vasturiano/3d-force-graph/master/example/bloom-effect/index.html | MIT |
| 14 | https://raw.githubusercontent.com/vasturiano/3d-force-graph/master/example/directional-links-particles/index.html | MIT |
| 15–17 | https://github.com/AlexW00/obsidian-3d-graph (README, package.json, LICENSE) | MIT |
| 18–20 | https://github.com/Apoo711/obsidian-3d-graph | MIT |
| 21–22 | https://github.com/kctekn/obsidian-TagsRoutes | MIT |
| 23–25 | https://github.com/thor040175/stellar-graph-3d | MIT |
| 26–28 | https://github.com/dailsondan-tech/accretion-disk-3d | MIT |
| 29–30 | https://github.com/Enrique111-tech/neural-graph-3d | MIT |
| 31–32 | https://github.com/mithil-dorle/Astra-Graph | 0BSD |
| 33–35 | https://github.com/Viseth404/obsidian-holo-graph | MIT |
| 36–37 | https://github.com/jrayas/speed-graph | 0BSD |
| 38 | https://github.com/noduslabs/infranodus-obsidian-plugin | AGPL-3.0 |
| 39–42 | https://github.com/nashsu/llm_wiki (API, package.json, src-tauri/Cargo.toml, LICENSE) | GPL-3.0 |
| 43–44 | https://github.com/paultaki/second-brain-3d | MIT |
| 45–47 | https://github.com/Pardesco/hypernovum | AGPL-3.0-only |
| 48–49 | https://github.com/VrtxOmega/constellation-journal | MIT |
| 50–51 | https://github.com/noahsioo/brainbase | ELv2 |
| 52–53 | https://github.com/zhiwehu/second-brain-graph | unclear (README: MIT; no LICENSE file) |
| 54–56 | https://github.com/oseiskar/black-hole (API, README, COPYRIGHT.md) | MIT; texture CC BY-NC 2.0 |
| 57 | https://github.com/MisterPrada/singularity | none |
| 58 | https://github.com/alvarosabu/threejs-galaxy-generator | MIT |
| 59 | https://github.com/Elykdez/Evergrove | MIT |
| 60 | https://github.com/cygnostik/orrery | MIT |
| 61 | https://github.com/bitterstoat/orrery | CC0-1.0 |
| 62–63 | https://github.com/thebenezer/threejs-fireflies | MIT |
| 64 | https://github.com/SUDARSHANCHAUDHARI/ThreeJSASCIILoyKrathong | MIT |
