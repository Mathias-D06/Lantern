---
status: complete
---
# Phase 8 research: visual styles and prior art

## Done

### Probe
- `curl.exe -sL -o handoffs/2026-12-21-phase-8-research-styles/cache/probe.html https://threejs.org/examples/` received 9,652 bytes then exited `23` (`Permission denied`: sandbox blocks file writes from `run_command`). Running `curl.exe -sS -L https://threejs.org/examples/` to stdout succeeded (exit `0`, 9,652 bytes), saved verbatim to `cache/probe.html` via `write_file` (`[1]`).
- `read_url_content` is not in this session's toolset.
- `threejs.org`, `api.github.com`, and `raw.githubusercontent.com` worked cleanly. `tympanus.net` returned a Cloudflare challenge (`Just a moment…`); Codrops URLs were not fetched or cited and are listed under `For Claude to open`.

---

### Styles

Assessed against Lantern's constraints: zero remote assets (strict CSP; procedural shaders/textures only), theme tokens (`--graph-bg`, `--graph-link`, `--graph-selected`, `--palette-0..7`, `--group-0..7`), Okabe–Ito legibility, Classic light `#F8FAFC` vs dark `#0F172A`, Reduce motion halting drift/pulses, and 1,500 nodes at 60 fps desktop (RX 9070 XT) / 30 fps laptop iGPU.

#### 1. Neural
| Field | Assessment |
|---|---|
| **Looks** | Glowing somas sized by `links_in`, curved dendrite links, directional signal pulses on hover/selection/recent edits (`[14]`, `[30]`, `[44]`). |
| **Interactions it suits** | Neighbour cascade, focus with shortest-path photon replay (`[44]`), progressive hub expand/collapse (`[30]`). |
| **Readable at 150 / 1,500 / 10,000** | *Estimate:* **150:** excellent (curves split bidirectional edges). **1,500:** good with dimming + zoom labels. **10,000:** poor unless idle links flatten to faint lines and pulses stay on 1–2 hops. |
| **Rendering technique** | `InstancedMesh` somas, batched Bézier `LineSegments` (`[3]`) or `3d-force-graph` particles (`[14]`), selective `UnrealBloomPass` (`[4]`, `[13]`). |
| **Estimated cost** | **Medium** (iGPU): instancing is cheap; bloom adds fill-rate cost. DPR cap 1.5 + unlit materials keep laptop ≥ 30 fps (`[44]`). |
| **References** | `[3]` Three.js drawrange (MIT `[2]`); `[13]` `[14]` `3d-force-graph` (MIT `[12]`); `[29]` `[30]` `neural-graph-3d` (MIT); `[43]` `[44]` `second-brain-3d` (MIT); `[50]` `[51]` `brainbase` (**ELv2**—no copy). |
| **Build effort** | **M** (≤ 1 day). |
| **Fits Lantern?** | **Dark + light.** Light mode drops additive bloom for crisp inked curves, solid Okabe–Ito somas, dark-cored pulses. Reduce motion stops ambient pulses (`[44]`). |

#### 2. Galaxy
| Field | Assessment |
|---|---|
| **Looks** | Clusters as spiral arms, stars sized by `links_in` and optionally age-tinted (`created`/`updated`), zoom-fading nebula clouds, procedural starfield (`[24]`, `[58]`). |
| **Interactions it suits** | Overview orbit, legend filtering, zoom-in clearing nebulae (`[24]`), growth timeline (`[24]`). |
| **Readable at 150 / 1,500 / 10,000** | *Estimate:* **150:** crisp, slightly sparse. **1,500:** ideal (`stellar-graph-3d` hits > 60 fps at ~2,600 notes, > 35 fps at ~4,800 desktop `[24]`). **10,000:** good macroscopic map with zoom-culled links. |
| **Rendering technique** | Radial-falloff `Points` shader (`[5]`), procedural canvas-noise nebula sprites, batched `LineSegments`, optional bloom (`[4]`). |
| **Estimated cost** | **Low–medium** (iGPU): ~3 draw calls; fade/cull nebula quads on zoom to limit overdraw (`[24]`). |
| **References** | `[23]` `[24]` `[25]` `stellar-graph-3d` (MIT); `[58]` `threejs-galaxy-generator` (MIT); `[31]` `[32]` `Astra-Graph` (0BSD); `[5]` Three.js billboards (MIT `[2]`). |
| **Build effort** | **M** (≤ 1 day). |
| **Fits Lantern?** | **Dark-only.** Additive stars/nebulae vanish on `#F8FAFC`. Preserves Okabe–Ito hues on `#0F172A`; Reduce motion stops spin/twinkle. |

#### 3. Black hole
| Field | Assessment |
|---|---|
| **Looks** | Central dark event horizon with glowing accretion disc and lensing ring; notes orbit as stardust sorted inward by `links_in`/recency with curved link arcs (`[24]`, `[27]`, `[55]`). |
| **Interactions it suits** | Centrality/recency inspection, zoom through orbital rings (`[27]`), shortest-path tracing (`[27]`), hub focus. |
| **Readable at 150 / 1,500 / 10,000** | *Estimate:* **150:** dramatic and legible (`accretion-disk-3d` caps lists at 150 `[27]`). **1,500:** fair (needs log radial spacing + hover-only edges). **10,000:** poor for links; overview stardust only. |
| **Rendering technique** | Particle disc (`Points`) + screen-space lensing warp, or geodesic ray-march fragment shader (`[55]`, `[57]`). Picking on undistorted positions (P1). |
| **Estimated cost** | **High** (iGPU) if ray-marched (`oseiskar/black-hole`: 30+ fps on GTX 750 Ti at 1080p `[55]`); **Medium** with particle disc + half-res warp on laptop. |
| **References** | `[26]` `[27]` `[28]` `accretion-disk-3d` (MIT); `[54]` `[55]` `[56]` `oseiskar/black-hole` (MIT code; texture **CC-BY-NC 2.0**—no copy); `[57]` `MisterPrada/singularity` (**no licence**—no copy); `[24]` `stellar-graph-3d` (MIT). |
| **Build effort** | **L** (> 1 day). |
| **Fits Lantern?** | **Dark-only.** Keep central disc neutral amber/slate so Okabe–Ito note-stars stay distinct. Reduce motion halts swirl. |

#### 4. Constellation
| Field | Assessment |
|---|---|
| **Looks** | Flat/shallow-3D star map, pinpoint stars sized by `links_in`, thin constellation lines (cluster MST + wikilinks `[49]`), faint grid, hover/zoom labels (`[24]`, `[49]`). |
| **Interactions it suits** | Fast pan/zoom scanning, search-to-fly, cluster constellation isolation (`[24]`), keyboard navigation. |
| **Readable at 150 / 1,500 / 10,000** | *Estimate:* **150:** exceptional. **1,500:** very good (minimal 3D occlusion). **10,000:** good—cleanest high-count style when non-MST links dim until hovered. |
| **Rendering technique** | Single `Points` antialiased disc/crosshair shader (`[5]`), single `LineSegments` (`[3]`), optional vertex twinkle (`[49]`), no bloom. |
| **Estimated cost** | **Low** (iGPU): 2–4 draw calls, minimal overdraw; ≥ 30–60 fps even at 10,000 nodes. |
| **References** | `[48]` `[49]` `constellation-journal` (MIT); `[24]` `stellar-graph-3d` (MIT); `[3]` `[5]` Three.js examples (MIT `[2]`). |
| **Build effort** | **S** (≤ 4 h). |
| **Fits Lantern?** | **Dark + light.** Flips cleanly onto `#F8FAFC` as an ink-on-vellum star chart with solid Okabe–Ito stars. Reduce motion freezes twinkle and enables full idle sleep. |

#### 5. Mycelium / roots
| Field | Assessment |
|---|---|
| **Looks** | Branching organic filaments radiating from cluster hubs; notes as spores; links grow outward by `created` date (`[7]`, `[59]`). |
| **Interactions it suits** | Chronological growth replay (`created`), cluster-root tracing, local neighbourhood inspection. |
| **Readable at 150 / 1,500 / 10,000** | *Estimate:* **150:** very good. **1,500:** fair (bridges tangle unless faint). **10,000:** poor with tubes (visual + triangle overload); must collapse to lines. |
| **Rendering technique** | Space-colonization/MST backbone via merged 3–4-sided `TubeGeometry` (`[7]`, `[59]`), thin `LineSegments` for minor links, instanced spores, growth shader. |
| **Estimated cost** | **Medium–high** (iGPU): tube vertices explode past 1,500 edges unless restricted to spanning-tree backbones (`[7]`). |
| **References** | `[7]` Three.js `webgl_geometry_extrude_splines` (MIT `[2]`); `[59]` `Elykdez/Evergrove` (MIT). |
| **Build effort** | **L** (> 1 day). |
| **Fits Lantern?** | **Dark + light.** Pale hyphae on `#0F172A`, botanical ink roots + Okabe–Ito spores on `#F8FAFC`. Reduce motion shows static grown graph. |

#### 6. Bioluminescent ocean
| Field | Assessment |
|---|---|
| **Looks** | Deep-water volume with `FogExp2` haze, bobbing translucent glowing orbs, drifting plankton particles, faint filaments (`[5]`, `[4]`). |
| **Interactions it suits** | Exploratory fly-through, depth-layered focus (fog suppresses distant clutter). |
| **Readable at 150 / 1,500 / 10,000** | *Estimate:* **150:** clear. **1,500:** good locally (fog declutters, but hides distant clusters). **10,000:** fair locally, poor globally due to fog/overdraw. |
| **Rendering technique** | `FogExp2` (`[5]`), Fresnel rim-glow `InstancedMesh`, additive plankton billboards (`[5]`, `[62]`), low-alpha links. |
| **Estimated cost** | **Medium** (iGPU): Fresnel is cheap; scale plankton quads and bloom (`[4]`) down on laptop to avoid fill-rate limits. |
| **References** | `[5]` Three.js billboards + `FogExp2` (MIT `[2]`); `[4]` selective bloom (MIT `[2]`); `[62]` `[63]` `threejs-fireflies` (MIT). |
| **Build effort** | **M** (≤ 1 day). |
| **Fits Lantern?** | **Dark-only.** Deep-sea glow fails on `#F8FAFC`. Keep fog neutral (`--graph-bg`) so Okabe–Ito hues stay true. Reduce motion freezes drift. |

#### 7. Solar system / orrery
| Field | Assessment |
|---|---|
| **Looks** | Cluster hubs as glowing suns (`[6]`), linked notes as planets on ring tracks, source-summaries as moons (`[24]`, `[32]`, `[60]`). |
| **Interactions it suits** | Hierarchical cluster drill-down, time scrubbing (`[60]`), provenance view (summaries orbiting topics). |
| **Readable at 150 / 1,500 / 10,000** | *Estimate:* **150:** very good. **1,500:** good per system, busy where cross-links cross orbits. **10,000:** poor flat; needs collapsed system LODs. |
| **Rendering technique** | Instanced lit spheres, batched `LineSegments` orbits, emissive suns + procedural flare (`[6]`), deterministic Keplerian angles (`[60]`). |
| **Estimated cost** | **Low–medium** (iGPU): few draw calls if real-time shadows (`[60]`) are omitted at 1,500+. |
| **References** | `[60]` `cygnostik/orrery` (MIT); `[61]` `bitterstoat/orrery` (CC0-1.0); `[6]` Three.js lensflares (MIT `[2]`); `[32]` `Astra-Graph` (0BSD); `[37]` `speed-graph` (0BSD). |
| **Build effort** | **M** (≤ 1 day). |
| **Fits Lantern?** | **Dark + light.** Observatory on `#0F172A`; brass-and-ink mechanical orrery on `#F8FAFC` with solid Okabe–Ito planets. Reduce motion pauses orbits (`[60]`). |

#### 8. Lantern festival
| Field | Assessment |
|---|---|
| **Looks** | Floating tapered paper lanterns with warm inner candle gradient drifting in cluster thermals, tied by faint threads (`[62]`, `[64]`). |
| **Interactions it suits** | Calm browsing, focus (selected lantern brightens and lifts), chronological launch replay (`created`). |
| **Readable at 150 / 1,500 / 10,000** | *Estimate:* **150:** iconic and crisp. **1,500:** good when idle threads dim. **10,000:** fair–poor (shells collapse to pixels; swap distant nodes to sprites). |
| **Rendering technique** | Single `InstancedMesh` (~32 tris/lantern), procedural vertical-gradient emissive shader, instanced halo quads (`[62]`), optional selective bloom (`[4]`). |
| **Estimated cost** | **Low–medium** (iGPU): 1,500 × 32 tris = ~48k tris in 1 draw call; no textures; disable bloom on laptop preset. |
| **References** | `[62]` `[63]` `threejs-fireflies` (MIT); `[64]` `ThreeJSASCIILoyKrathong` (MIT); `[4]` selective bloom (MIT `[2]`). |
| **Build effort** | **M** (≤ 1 day). |
| **Fits Lantern?** | **Dark + light.** Signature match for Lantern. Dark mode glows on `#0F172A`; light `#F8FAFC` uses sunlit matte paper lanterns tinted with Okabe–Ito tokens + subtle dark rims (no additive washout). Reduce motion halts sway. |

#### 9. Holographic / geodesic sphere *(prior art)*
| Field | Assessment |
|---|---|
| **Looks** | Notes on a translucent geodesic sphere—or above 150 nodes, one sphere per cluster with bundled inter-cluster arcs (`[34]`, `[32]`). |
| **Interactions it suits** | Globe orbit, click-a-sphere zoom (`[34]`), shortest-path surface arcs, orphan-sphere check (`[34]`). |
| **Readable at 150 / 1,500 / 10,000** | *Estimate:* **150:** very good. **1,500:** good via multi-sphere split (`[34]`). **10,000:** fair (overview scales well; dense interiors need zoom labels). |
| **Rendering technique** | Wireframe `IcosahedronGeometry`, instanced surface nodes, bundled `LineSegments`/`Line2` (`[9]`), optional bloom (`[34]`). |
| **Estimated cost** | **Low** (iGPU): deterministic placement skips physics and sleeps idle. |
| **References** | `[33]` `[34]` `[35]` `obsidian-holo-graph` (MIT); `[32]` `Astra-Graph` (0BSD); `[9]` Three.js fat lines (MIT `[2]`). |
| **Build effort** | **M** (≤ 1 day). |
| **Fits Lantern?** | **Dark + light.** Crisp wireframe (`Glow = 0` `[34]`) + Okabe–Ito markers work on `#0F172A` and `#F8FAFC`. Reduce motion stops spin. |

#### 10. Knowledge metropolis / code city *(prior art)*
| Field | Assessment |
|---|---|
| **Looks** | Clusters as rectangular districts; notes as extruded towers sized by `links_in`, glowing backlink sky-bridges on focus (`[45]`, `[47]`). |
| **Interactions it suits** | Spatial memory, hub-as-skyscraper scanning, district filtering, isometric overview. |
| **Readable at 150 / 1,500 / 10,000** | *Estimate:* **150:** very good. **1,500:** good (district packing prevents overlap; hover-only bridges). **10,000:** fair skyline, crisp on zoom. |
| **Rendering technique** | Single `InstancedMesh` box towers (12–24 tris), per-instance height/colour, procedural window shader (dark), hover `LineSegments` (`[45]`, `[47]`). |
| **Estimated cost** | **Low** (iGPU): 10k boxes = ~120k tris in 1 draw call; static idle sleep. |
| **References** | `[45]` `[46]` `[47]` `Pardesco/hypernovum` (**AGPL-3.0**—concept only, copy zero code). |
| **Build effort** | **M** (≤ 1 day). |
| **Fits Lantern?** | **Dark + light.** Architectural maquette on `#F8FAFC` with Okabe–Ito roofs; neon skyline on `#0F172A`. Static under Reduce motion. |

#### 11. Topographic archipelago / contour map *(Three.js)*
| Field | Assessment |
|---|---|
| **Looks** | 2.5D relief map where cluster density raises contour-banded islands; hubs crown peaks, leaves ring shorelines, bridges arc across water (`[10]`). |
| **Interactions it suits** | Spatial landmarks, cluster-vs-bridge reading, calm atlas browsing beside the Pages list. |
| **Readable at 150 / 1,500 / 10,000** | *Estimate:* **150:** excellent. **1,500:** very good (elevation separates hubs without 3D overlap). **10,000:** good (fixed `256×256` mesh `[10]` + instanced surface pins). |
| **Rendering technique** | Displaced `PlaneGeometry` from 2D density KDE (`[10]`), fragment `fwidth` contours, instanced pins, thin bridge arcs. |
| **Estimated cost** | **Low** (iGPU): constant-size terrain + instanced pins, zero post-processing, static idle sleep. |
| **References** | `[10]` Three.js `webgl_geometry_terrain` (MIT `[2]`). |
| **Build effort** | **M** (≤ 1 day). |
| **Fits Lantern?** | **Dark + light (best light-mode flagship).** Cartographic atlas on `#F8FAFC` with slate contours + Okabe–Ito pins; dark bathymetric relief on `#0F172A`. Static under Reduce motion. |

#### 12. Refractive crystal / molecular lattice *(Three.js)*
| Field | Assessment |
|---|---|
| **Looks** | Faceted glass polyhedra linked by frosted rods under procedural studio lighting (`[8]`, `[4]`). |
| **Interactions it suits** | Close-up subgraph inspection, neighbourhood focus, tactile bright-theme contrast. |
| **Readable at 150 / 1,500 / 10,000** | *Estimate:* **150:** crisp. **1,500:** fair (refraction/rods clutter without dimming). **10,000:** poor (specular noise). |
| **Rendering technique** | `InstancedMesh` octahedra with `MeshPhysicalMaterial` transmission on desktop (`[8]`) or Fresnel + `RoomEnvironment` IBL (`[4]`) on laptop, plus instanced rods. |
| **Estimated cost** | **High** (iGPU) with real `transmission` (extra scene pass `[8]`); **Medium** with Fresnel fallback. |
| **References** | `[8]` Three.js `webgl_materials_physical_transmission` (MIT `[2]`); `[4]` `RoomEnvironment` (MIT `[2]`). |
| **Build effort** | **M** (≤ 1 day) Fresnel; **L** tuned transmission. |
| **Fits Lantern?** | **Dark + light.** Tinted gems with Okabe–Ito cores thrive on `#F8FAFC`; rim-lit crystals on `#0F172A`. Static under Reduce motion. |

#### 13. Circuit board / subway schematic *(Three.js)*
| Field | Assessment |
|---|---|
| **Looks** | Layered PCB/transit schematic: solder-pad/station nodes (hubs as ICs), 45°/90° fat-line buses (`Line2`), optional slow trace packets (`[9]`). |
| **Interactions it suits** | Multi-hop path tracing, provenance chains (`source-summary` -> topic), dense structured reading. |
| **Readable at 150 / 1,500 / 10,000** | *Estimate:* **150:** excellent. **1,500:** good across layered cluster planes. **10,000:** fair–poor (45° routing crowds and slows layout). |
| **Rendering technique** | `Line2` screen-space fat lines with `alphaToCoverage` (`[9]`), instanced pad/IC meshes, orthographic/tilted camera (`[9]`). |
| **Estimated cost** | **Low–medium** (iGPU): ~2 tris/segment, crisp at native DPR, no bloom. |
| **References** | `[9]` Three.js `webgl_lines_fat` (MIT `[2]`). |
| **Build effort** | **M–L** (~1 day for clean 45° routing). |
| **Fits Lantern?** | **Dark + light.** Technical blueprint/subway map on `#F8FAFC` with Okabe–Ito trunks; matte PCB on `#0F172A`. Reduce motion stops packets. |

---

### Prior art

#### Obsidian 3D graph plugins
- **`AlexW00/obsidian-3d-graph`** (`https://github.com/AlexW00/obsidian-3d-graph`) — **MIT** (`[17]`); stars/last commit omitted from cache (see `Could not verify`). Stack: `3d-force-graph` ^1.70 + `d3` (`[16]`). *Well:* baseline 3D Obsidian UX (`[15]`). *Badly:* main-thread JS physics stalls on big vaults. *Idea:* confirms default `3d-force-graph` needs custom rendering/physics at scale.
- **`Apoo711/obsidian-3d-graph` ("New 3D Graph")** (`https://github.com/Apoo711/obsidian-3d-graph`) — **MIT** (`[18]`, `[20]`), 88★, pushed `2026-11-11` (`[18]`). Stack: `3d-force-graph` ^1.80, `three` ^0.184, `three-spritetext`, worker **Rust + WASM 128-bit SIMD Barnes-Hut Octree** (`[19]`, `[20]`). *Well:* claims 50k+ nodes at 60+ fps, zero-copy transfers, kinetic cooling to 0% idle CPU, label distance cutoff (`[19]`). *Badly:* generic primitive shapes. *Idea:* off-thread physics + kinetic cooling + label distance cutoff.
- **`kctekn/obsidian-TagsRoutes`** (`https://github.com/kctekn/obsidian-TagsRoutes`) — **MIT** (`[21]`, `[22]`), 103★, pushed `2024-12-06` (`[21]`). Stack: `3d-force-graph` ^1.74, `three` ^0.169, `three-spritetext` (`[22]`). *Well:* first-class tag nodes (`[21]`). *Badly:* per-node `SpriteText` textures bloat memory/draw calls past 1,500 nodes. *Idea:* show labels only on hover/focus/nearest-N.
- **`thor040175/stellar-graph-3d`** (`https://github.com/thor040175/stellar-graph-3d`) — **MIT** (`[23]`, `[25]`), 1★, pushed `2026-12-20` (`[23]`). Stack: plain `three` ^0.170 + worker `d3-force-3d` (`[24]`, `[25]`). *Well:* galaxy/spiral/constellations, hub black holes, age colours, time travel, colour-blind palette, auto FPS throttling (> 60 fps at ~2,600 notes, > 35 fps at ~4,800 `[24]`). *Badly:* dark-only, heavy settings. *Idea:* **zoom-fading nebulae** + **FPS auto-throttling**.
- **`dailsondan-tech/accretion-disk-3d`** (`https://github.com/dailsondan-tech/accretion-disk-3d`) — **MIT** (`[26]`, `[28]`), 0★, pushed `2026-11-16` (`[26]`). Stack: plain `three` ^0.187, zero external images (`[27]`, `[28]`). *Well:* procedural black-hole disc, zoom-through rings, FPS auto-quality, idle/hidden pause (`[27]`). *Badly:* caps lists at 150 notes; Portuguese UI (`[27]`). *Idea:* **procedural-only visuals** (CSP-safe) + **zoom-triggered ring layers**.
- **`Enrique111-tech/neural-graph-3d`** (`https://github.com/Enrique111-tech/neural-graph-3d`) — **MIT** (`[29]`, `[30]`), 0★, pushed `2026-10-11` (`[29]`). Stack: zero-dep TS (`[29]`, `[30]`). *Well:* zoom-fading labels, Layers/Core/Explore-3D (`[30]`). *Badly:* Matrix/CRT gimmicks; unbenchmarked (`[30]`). *Idea:* **zoom-in label fade** + **layered-by-group** mode.
- **`mithil-dorle/Astra-Graph`** (`https://github.com/mithil-dorle/Astra-Graph`) — **0BSD** (`[31]`), 2★, pushed `2026-12-06` (`[31]`). Stack: zero-dep Canvas2D with 3D projection + Barnes-Hut (`[32]`). *Well:* 6 layouts, degree-scaled pulses, anti-overlap label guard, 2-hop focus (`[32]`). *Badly:* Canvas2D lacks GPU shaders/depth buffer. *Idea:* **degree-scaled pulse density** + **anti-overlap label guard**.
- **`Viseth404/obsidian-holo-graph`** (`https://github.com/Viseth404/obsidian-holo-graph`) — **MIT** (`[33]`, `[35]`), 3★, pushed `2026-12-15` (`[33]`). Stack: plain `three` ^0.187 (`[34]`, `[35]`). *Well:* auto-splits > 150 notes into cluster spheres with bundled arcs; `Glow = 0` default (`[34]`). *Badly:* monochrome mode hides cluster colours (`[34]`). *Idea:* **bundled inter-cluster arcs**.
- **`jrayas/speed-graph`** (`https://github.com/jrayas/speed-graph`) — **0BSD** (`[36]`, `[37]`), 1★, pushed `2026-10-16` (`[36]`). Stack: Rust/WASM layout + Canvas/WebGL2 + optional 3D + data-only shape packs (`[36]`, `[37]`). *Well:* 8.3 ms/frame and +9 MB RAM on 25,300 notes vs 124 ms / +420 MB built-in; saves layout for 0.06 s reopen (`[37]`). *Badly:* shapes need dotted guides (`[37]`). *Idea:* **persist settled layout**.
- **`noduslabs/infranodus-obsidian-plugin`** (`https://github.com/noduslabs/infranodus-obsidian-plugin`) — **AGPL-3.0 (no copy)** (`[38]`), 179★, pushed `2026-08-04` (`[38]`). Stack: TS plugin for InfraNodus SaaS (`[38]`). *Well:* topic-gap analysis (`[38]`). *Badly:* cloud-tied + AGPL-3.0. *Idea:* local visual bridge/gap cues.

#### `nashsu/llm_wiki`
- `https://github.com/nashsu/llm_wiki` (`[39]`) — **GPL-3.0 (no copy)** (`[42]`; API shows `NOASSERTION` `[39]` due to header line), 22,387★, pushed `2026-10-21` (`[39]`).
- **Stack:** Tauri v2 (`[41]`) + React 19 + **Sigma.js (`sigma` ^3.0.2, `@react-sigma/core` ^5.0.6) + `graphology` + Louvain + ForceAtlas2** (`[40]`) — **2D WebGL**, not 3D.
- **Well / badly:** Fast 2D WebGL on Lantern's exact Tauri v2 + React stack (`[40]`, `[41]`); lacks 3D immersion and GPL-3.0 precludes code reuse (`[42]`). *Idea:* keep a crisp flat/2D option alongside 3D styles.

#### Neomas
- **Searched:** `search_web` (`"Neomas" knowledge graph OR second brain OR note taking 3D`; `"nashsu/llm_wiki" OR "Neomas" 3d knowledge graph second brain github`) + GitHub API `q=neomas`.
- **Finding:** No official GitHub repo; closed-source macOS app at `https://neomas.app` (outside allowed domains), queued under `For Claude to open`.

#### Open-source "second brain" / "knowledge graph 3D" builds on GitHub
- **`paultaki/second-brain-3d`** (`https://github.com/paultaki/second-brain-3d`) — **MIT** (`[43]`, `[44]`), 3★, pushed `2026-09-02` (`[43]`). Stack: Python + bundled `three` 0.185 + `3d-force-graph` 1.73 + `UnrealBloomPass` + `three-spritetext` (`[44]`). *Well:* zero network calls, ~3,900 notes via shared geometry + cached unlit materials + DPR cap 1.5; honours `prefers-reduced-motion`; Genesis replay & Shift-click path photon (`[44]`). *Badly:* brain silhouette distorts clusters; dark-only (`[44]`). *Idea:* **DPR cap 1.5 + unlit bloom materials** + **Shift-click path photon**.
- **`Pardesco/hypernovum`** (`https://github.com/Pardesco/hypernovum`) — **AGPL-3.0 (no copy)** (`[45]`, `[46]`, `[47]`), 102★, pushed `2026-10-03` (`[45]`). Stack: `three` ^0.160 + `three-stdlib` + `zustand` (`[47]`). *Well:* zero-network 3D code city (districts + `links_in` height + backlink arcs) (`[45]`). *Badly:* AGPL-3.0; agent-ops heavy (`[45]`). *Idea:* **deterministic district packing**.
- **`VrtxOmega/constellation-journal`** (`https://github.com/VrtxOmega/constellation-journal`) — **MIT** (`[48]`, `[49]`), 2★, pushed `2026-04-29` (`[48]`). Stack: Electron + Three.js vertex shaders (`[49]`). *Well:* Fibonacci sphere, K-means + Prim's MST constellations, per-star twinkle, 100% local (`[49]`). *Badly:* 365-slot cap; dark-only (`[49]`). *Idea:* **Prim's MST intra-cluster backbones**.
- **`noahsioo/brainbase`** (`https://github.com/noahsioo/brainbase`) — **ELv2 (non-OSI—no copy)** (`[50]`, `[51]`), 3★, pushed `2026-09-13` (`[50]`). Stack: TS spreading-activation graph (`[50]`). *Well:* weighted spreading activation (`[50]`). *Badly:* ELv2 restrictions (`[51]`); AI-memory focus. *Idea:* **decaying 1-hop/2-hop glow** on click.
- **`zhiwehu/second-brain-graph`** (`https://github.com/zhiwehu/second-brain-graph`) — **No `LICENSE` file** on API (`license: null` `[52]`), README says `MIT` (`[53]`)—**verify before any copy**. 5★, pushed `2026-08-27` (`[52]`). Stack: Vite + React + Three.js 3D / Canvas 2D toggle (`[53]`). *Well:* runtime 3D/2D switch, dark/light themes, read-only wiki dir (`[53]`). *Badly:* 2,100-line single-file UI (`[53]`). *Idea:* shared-state 3D/2D toggle.
- **Baseline — `vasturiano/3d-force-graph`** (`https://github.com/vasturiano/3d-force-graph`) — **MIT** (`[11]`, `[12]`), 6,676★, pushed `2026-12-21` (`[11]`). Fast to prototype (`[13]`, `[14]`), but custom instanced Three.js adapters outperform defaults past 1,500 nodes on iGPUs (`[24]`, `[44]`).

---

### For Claude to open
- `https://neomas.app` — Outside allowed domains; verify Neomas's 3D planets-and-moons UX and stack.
- `https://tympanus.net/codrops/2024/12/19/crafting-a-dreamy-particle-effect-with-three-js-and-gpgpu/` — Cloudflare-challenged; GPGPU particle reference.
- `https://tympanus.net/codrops/2024/07/18/how-to-create-distortion-and-grain-effects-on-scroll-with-shaders-in-three-js/` — Cloudflare-challenged shader reference.
- `https://threejsroadmap.com` — Outside allowed domains; WebGPU/TSL ray-traced black hole lensing guide.
- `https://brandmotion.dev` — Outside allowed domains; Three.js instanced sky-lanterns demo.
- `https://www.shadertoy.com` (black hole lensing, bioluminescent particles) — Bot-gated.
- `https://observablehq.com` (cluster hulls, light-mode contours) — Bot-gated.
- `https://dribbble.com` & `https://www.behance.net` (3D knowledge graphs, light-mode constellations) — Bot-gated.

---

### Fetch log
| # | URL | Cache file | Bytes |
|---|---|---|---|
| `[1]` | https://threejs.org/examples/ | `cache/probe.html` | 9652 |
| `[2]` | https://raw.githubusercontent.com/mrdoob/three.js/dev/LICENSE | `cache/threejs-license.txt` | 1081 |
| `[3]` | https://threejs.org/examples/webgl_buffergeometry_drawrange.html | `cache/threejs-drawrange.html` | 8645 |
| `[4]` | https://threejs.org/examples/webgl_postprocessing_unreal_bloom_selective.html | `cache/threejs-selective-bloom.html` | 8345 |
| `[5]` | https://threejs.org/examples/webgl_points_billboards.html | `cache/threejs-points-billboards.html` | 3965 |
| `[6]` | https://threejs.org/examples/webgl_lensflares.html | `cache/threejs-lensflares.html` | 5057 |
| `[7]` | https://threejs.org/examples/webgl_geometry_extrude_splines.html | `cache/threejs-extrude-splines.html` | 9921 |
| `[8]` | https://threejs.org/examples/webgl_materials_physical_transmission.html | `cache/threejs-physical-transmission.html` | 6323 |
| `[9]` | https://threejs.org/examples/webgl_lines_fat.html | `cache/threejs-lines-fat.html` | 8511 |
| `[10]` | https://threejs.org/examples/webgl_geometry_terrain.html | `cache/threejs-terrain.html` | 6061 |
| `[11]` | https://api.github.com/repos/vasturiano/3d-force-graph | `cache/gh-3d-force-graph.json` | 5709 |
| `[12]` | https://raw.githubusercontent.com/vasturiano/3d-force-graph/master/LICENSE | `cache/fg3d-license.txt` | 1072 |
| `[13]` | https://raw.githubusercontent.com/vasturiano/3d-force-graph/master/example/bloom-effect/index.html | `cache/fg3d-bloom.html` | 771 |
| `[14]` | https://raw.githubusercontent.com/vasturiano/3d-force-graph/master/example/directional-links-particles/index.html | `cache/fg3d-particles.html` | 532 |
| `[15]` | https://raw.githubusercontent.com/AlexW00/obsidian-3d-graph/master/README.md | `cache/alexw00-readme.md` | 544 |
| `[16]` | https://raw.githubusercontent.com/AlexW00/obsidian-3d-graph/master/package.json | `cache/alexw00-package.json` | 834 |
| `[17]` | https://raw.githubusercontent.com/AlexW00/obsidian-3d-graph/master/LICENSE | `cache/alexw00-license.txt` | 1075 |
| `[18]` | https://api.github.com/repos/Apoo711/obsidian-3d-graph | `cache/gh-apoo711.json` | 5630 |
| `[19]` | https://raw.githubusercontent.com/Apoo711/obsidian-3d-graph/main/README.md | `cache/apoo711-readme.md` | 4190 |
| `[20]` | https://raw.githubusercontent.com/Apoo711/obsidian-3d-graph/main/package.json | `cache/apoo711-package.json` | 1031 |
| `[21]` | https://api.github.com/repos/kctekn/obsidian-TagsRoutes | `cache/gh-tagsroutes.json` | 5838 |
| `[22]` | https://raw.githubusercontent.com/kctekn/obsidian-TagsRoutes/main/package.json | `cache/tagsroutes-package.json` | 819 |
| `[23]` | https://api.github.com/repos/thor040175/stellar-graph-3d | `cache/gh-stellar-graph.json` | 5607 |
| `[24]` | https://raw.githubusercontent.com/thor040175/stellar-graph-3d/main/README.md | `cache/stellar-graph-readme.md` | 7788 |
| `[25]` | https://raw.githubusercontent.com/thor040175/stellar-graph-3d/main/package.json | `cache/stellar-graph-package.json` | 492 |
| `[26]` | https://api.github.com/repos/dailsondan-tech/accretion-disk-3d | `cache/gh-accretion-disk.json` | 5995 |
| `[27]` | https://raw.githubusercontent.com/dailsondan-tech/accretion-disk-3d/main/README.md | `cache/accretion-disk-readme.md` | 4370 |
| `[28]` | https://raw.githubusercontent.com/dailsondan-tech/accretion-disk-3d/main/package.json | `cache/accretion-disk-package.json` | 370 |
| `[29]` | https://api.github.com/repos/Enrique111-tech/neural-graph-3d | `cache/gh-neural-graph.json` | 5784 |
| `[30]` | https://raw.githubusercontent.com/Enrique111-tech/neural-graph-3d/main/README.md | `cache/neural-graph-readme.md` | 4355 |
| `[31]` | https://api.github.com/repos/mithil-dorle/Astra-Graph | `cache/gh-astra-graph.json` | 5590 |
| `[32]` | https://raw.githubusercontent.com/mithil-dorle/Astra-Graph/main/README.md | `cache/astra-graph-readme.md` | 7647 |
| `[33]` | https://api.github.com/repos/Viseth404/obsidian-holo-graph | `cache/gh-holo-graph.json` | 5740 |
| `[34]` | https://raw.githubusercontent.com/Viseth404/obsidian-holo-graph/main/README.md | `cache/holo-graph-readme.md` | 6878 |
| `[35]` | https://raw.githubusercontent.com/Viseth404/obsidian-holo-graph/main/package.json | `cache/holo-graph-package.json` | 964 |
| `[36]` | https://api.github.com/repos/jrayas/speed-graph | `cache/gh-speed-graph.json` | 5338 |
| `[37]` | https://raw.githubusercontent.com/jrayas/speed-graph/main/README.md | `cache/speed-graph-readme.md` | 5077 |
| `[38]` | https://api.github.com/repos/noduslabs/infranodus-obsidian-plugin | `cache/gh-infranodus.json` | 7359 |
| `[39]` | https://api.github.com/repos/nashsu/llm_wiki | `cache/gh-llm-wiki.json` | 5275 |
| `[40]` | https://raw.githubusercontent.com/nashsu/llm_wiki/main/package.json | `cache/llm-wiki-package.json` | 2365 |
| `[41]` | https://raw.githubusercontent.com/nashsu/llm_wiki/main/src-tauri/Cargo.toml | `cache/llm-wiki-cargo.toml` | 3068 |
| `[42]` | https://raw.githubusercontent.com/nashsu/llm_wiki/main/LICENSE (lines 1–150, GPL-3.0 header) | `cache/llm-wiki-license.txt` | 7648 |
| `[43]` | https://api.github.com/repos/paultaki/second-brain-3d | `cache/gh-second-brain-3d.json` | 5506 |
| `[44]` | https://raw.githubusercontent.com/paultaki/second-brain-3d/master/README.md | `cache/second-brain-3d-readme.md` | 5731 |
| `[45]` | https://api.github.com/repos/Pardesco/hypernovum | `cache/gh-hypernovum.json` | 5752 |
| `[46]` | https://raw.githubusercontent.com/Pardesco/hypernovum/master/package.json | `cache/hypernovum-package.json` | 952 |
| `[47]` | https://raw.githubusercontent.com/Pardesco/hypernovum/master/packages/core/package.json | `cache/hypernovum-core-package.json` | 1209 |
| `[48]` | https://api.github.com/repos/VrtxOmega/constellation-journal | `cache/gh-constellation-journal.json` | 5999 |
| `[49]` | https://raw.githubusercontent.com/VrtxOmega/constellation-journal/main/README.md | `cache/constellation-journal-readme.md` | 8781 |
| `[50]` | https://api.github.com/repos/noahsioo/brainbase | `cache/gh-brainbase.json` | 5324 |
| `[51]` | https://raw.githubusercontent.com/noahsioo/brainbase/main/LICENSE.md | `cache/brainbase-license.md` | 3811 |
| `[52]` | https://api.github.com/repos/zhiwehu/second-brain-graph | `cache/gh-second-brain-graph.json` | 5363 |
| `[53]` | https://raw.githubusercontent.com/zhiwehu/second-brain-graph/master/README.md | `cache/second-brain-graph-readme.md` | 7156 |
| `[54]` | https://api.github.com/repos/oseiskar/black-hole | `cache/gh-oseiskar-black-hole.json` | 5314 |
| `[55]` | https://raw.githubusercontent.com/oseiskar/black-hole/master/README.md | `cache/oseiskar-black-hole-readme.md` | 2548 |
| `[56]` | https://raw.githubusercontent.com/oseiskar/black-hole/master/COPYRIGHT.md | `cache/oseiskar-black-hole-copyright.md` | 2192 |
| `[57]` | https://api.github.com/repos/MisterPrada/singularity | `cache/gh-singularity.json` | 5430 |
| `[58]` | https://api.github.com/repos/alvarosabu/threejs-galaxy-generator | `cache/gh-galaxy-generator.json` | 6050 |
| `[59]` | https://raw.githubusercontent.com/Elykdez/Evergrove/main/README.md | `cache/evergrove-readme.md` | 3246 |
| `[60]` | https://raw.githubusercontent.com/cygnostik/orrery/main/README.md | `cache/cygnostik-orrery-readme.md` | 9884 |
| `[61]` | https://api.github.com/repos/bitterstoat/orrery | `cache/gh-bitterstoat-orrery.json` | 5342 |
| `[62]` | https://raw.githubusercontent.com/thebenezer/threejs-fireflies/main/README.md | `cache/threejs-fireflies-readme.md` | 3369 |
| `[63]` | https://raw.githubusercontent.com/thebenezer/threejs-fireflies/main/LICENSE | `cache/fireflies-license.txt` | 1113 |
| `[64]` | https://api.github.com/repos/SUDARSHANCHAUDHARI/ThreeJSASCIILoyKrathong | `cache/gh-loy-krathong.json` | 6605 |

---

### My top 6
1. **Constellation** — Highest legibility across 150–10,000 nodes, lowest iGPU cost, crisp in dark and Classic light `#F8FAFC` with Okabe–Ito tokens.
2. **Neural** — Delivers the user's "neurons firing" ask via instanced somas, curved dendrites, and hover/focus pulses that adapt cleanly to light mode.
3. **Lantern festival** — Unmistakable signature match for Lantern, 1-draw-call instancing, keeps Okabe–Ito hues on lantern bodies, works in light mode.
4. **Galaxy** — Best macroscopic cluster/age overview with zoom-fading nebulae proven past 2,600 notes (`[24]`); strong dark-only showpiece.
5. **Black hole** — Iconic centrepiece requested by the user; radial `links_in`/recency layout makes the disc informative (dark-only, needs lightweight laptop preset).
6. **Topographic archipelago** — Standout Classic light-mode flagship encoding cluster density as contour islands at fixed terrain cost, balancing the dark cosmic styles.

## Not done
- None.

## Could not verify
- `https://neomas.app`, `https://threejsroadmap.com`, `https://brandmotion.dev`, and bot-gated sites (Shadertoy, Observable, Dribbble, Behance): outside allowed domains or bot-gated; listed in `For Claude to open`.
- `tympanus.net` (Codrops): Cloudflare managed challenge blocked `curl.exe`; listed in `For Claude to open`.
- `AlexW00/obsidian-3d-graph` stars/pushed_at: `api.github.com` JSON exceeded stdout preview limits (due to `template_repository`) so it was not saved to `cache/`; README, `package.json`, and MIT `LICENSE` are cached (`[15]`–`[17]`).
- `nashsu/llm_wiki` `LICENSE`: cached lines 1–150 (`cache/llm-wiki-license.txt`, copyright + GPL v3.0 header) rather than all 676 lines.

## Files changed
- `handoffs/2026-12-21-phase-8-research-styles/RESULT.md`
- `handoffs/2026-12-21-phase-8-research-styles/cache/` (64 saved source files listed in the Fetch log)
