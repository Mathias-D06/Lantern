---
status: complete
---
# Phase 8 plan review

## Done

1. **Step 3 — Style interface forces a Phase 9 redesign.** Hooks (`nodes`, `links`, `background`, `postprocessing`, `layout`, `camera`, `setQuality`, `dispose`) assume `3d-force-graph` owns scene, loop, and raycaster. Cannot host a 10,000-node GPU engine (`cosmos.gl` owns its WebGL2 context/layout), instanced/shader styles (neural pulses, galaxy), or black-hole lensing (needs projected singularity uniforms, FBOs, un-distorted picking). Missing: `update(dt, t)`, `resize(w, h, dpr)`, `pick(x, y)`, hover/selection/neighbor state, `setData`, `setPalette`/`colorMode`, `setReducedMotion`. **Change:** Make styles renderer adapters (`mount`, `update`, `resize`, `setState`, `pick`, `getStats`, `dispose`) behind a shared data/interaction contract.

2. **Step 2 — Research hand-off has network/scraping/brief gaps.** Sandbox `curl.exe` has no network (`read_url` isn't a shell allowlist; unchecked since 2026-12-07). `shadertoy.com`, `dribbble.com`, `behance.net`, `observablehq.com`, and `npmjs.com` are JS/bot-gated, returning shells/challenges. Missing: `api.github.com`, `registry.npmjs.org`, `*.github.io`; cache path in `may_write`; output schema; Lantern constraints (light+dark tokens, Okabe–Ito palette, offline CSP, 9070 XT/880M). **Change:** Probe one URL first; swap bot-gated sites for API/docs domains; add cache path, schema, and constraints (or split styles/prior art for 45 min).

3. **Step 4 — Benchmark metrics can mislead.** `requestAnimationFrame` is vsync-capped (hides headroom; 59.8 fps jitter fails "≥ 60 fps"). Flat 10 s runs mix compile, settling, and steady state, skewing 1% low (3–6 frames); idle sleep stalls static runs. Edge's `performance.memory` is quantized and omits GPU/VRAM; laptop presets are unlisted. **Change:** Drop 2 s warm-up; separate settling from scripted orbit+hover; log P50/P99 frame ms, CPU render ms, Hz/DPR, `renderer.info`, and presets; run `MediaRecorder` separately.

4. **Step 1 — `clusters_of` won't scale to 10,000 nodes.** Measured O(N²): 0.03 s (150), 0.33 s (500) → >2 min at 10,000 (doubled by determinism tests). Pure power-law lacks clusters; git-ignoring `graph-large.json` leaves desktop without it. **Change:** Generate planted communities (hubs, bridges, summary leaves); use `clusters_of` on small/medium and deterministic planted clusters matching `build_graph`'s ID/naming/sort rules (distinct-pair counts) on large; script regenerating large on desktop.

5. **Steps 3–4 & Scope — Idle sleep, leaks, light mode.** F8 idle sleep conflicts with continuous pulses/drift; `renderer.info` misses multi-context leaks; Scope bans `app/` while Step 1 writes `app/fixtures/graphs/`. **Change:** Define idle sleep (hidden/reduce-motion/timed pause, off in bench), check `loseContext` in `smoke.mjs`, narrow Scope to `app/src/`. **Open question:** Test light mode (`#F8FAFC`, where additive glow fails) now or defer to Phase 9?

## Not done
- None.

## Could not verify
- `clusters_of` at 10,000 nodes (extrapolated); sandbox `curl.exe` network.

## Files changed
- `handoffs/2026-12-21-phase-8-plan-review/RESULT.md`
