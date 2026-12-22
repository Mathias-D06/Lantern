// Phase 10, step 1 (docs/plans/phase-10.md): which renderer? Runs by itself and shows a table. Throwaway.
const status = document.getElementById("status"), rows = document.getElementById("rows"), stage = document.getElementById("stage");
const results = { ua: navigator.userAgent, screen: [screen.width, screen.height, devicePixelRatio], secure: isSecureContext, gpu: "gpu" in navigator, runs: [] };
window.__results = results;
const invoke = (text) => window.__TAURI_INTERNALS__?.invoke("log_line", { text }).catch(() => {});
const say = (t) => { status.textContent = t; };
const med = (v, q = 0.5) => { const s = v.filter((x) => x !== null).sort((a, b) => a - b); return s.length ? +s[Math.floor(s.length * q)].toFixed(2) : null; };
const row = (cells, tag = "td") => { const tr = rows.insertRow(); for (const c of cells) { const el = document.createElement(tag); el.textContent = c ?? "–"; tr.append(el); } };

const PATHS = {
  "webgpu": async (c) => (await import("./tsl.js")).make({ ...c, forceWebGL: false }),
  "three webgl2": async (c) => (await import("./tsl.js")).make({ ...c, forceWebGL: true }),
  "own webgl2": async (c) => (await import("./glsl.js")).make(c),
};
PATHS["webgpu 0.6"] = async (c) => (await import("./tsl.js")).make({ ...c, scale: 0.6 });
PATHS["webgpu no dof"] = async (c) => (await import("./tsl.js")).make({ ...c, post: false });
for (const [n, gl] of [["webgpu", false], ["three webgl2", true]]) for (const scale of [1, 0.6])
  PATHS[`${n} film ${scale}`] = async (c) => (await import("./tsl.js")).make({ ...c, forceWebGL: gl, scale, film: true });
window.__paths = PATHS;
/** Two frames always queued, so the GPU never idles and keeps its clock up. */
window.__steady = async (name, count, w, h, ms = 3000) => {
  const s = await PATHS[name]({ count, w, h });
  stage.replaceChildren(s.canvas);
  let t = 0; const got = []; const queue = [];
  const end = performance.now() + ms;
  while (performance.now() < end) {
    s.set((t += 1 / 60), 1 / 60);
    queue.push(s.timed(() => s.frame()).then((v) => got.push(v)));
    if (queue.length > 2) await queue.shift();
  }
  await Promise.all(queue);
  s.dispose();
  const v = got.slice(10);
  return { name, count, w, h, gpu: med(v), p10: med(v, 0.1), p95: med(v, 0.95), n: v.length, perFrame: +(ms / got.length).toFixed(2) };
};
const SIZES = [[131072, 1920, 1080], [262144, 3840, 2160]];

async function run(name, [count, w, h]) {
  const out = { path: name, count, w, h };
  // The longest time the page was frozen while the style loads.
  let worst = 0, last = performance.now(), on = true;
  const beat = () => { const n = performance.now(); worst = Math.max(worst, n - last); last = n; if (on) setTimeout(beat, 0); };
  beat();
  const t0 = performance.now();
  const s = await PATHS[name]({ count, w, h });
  out.backend = s.backend;
  out.compile = Math.round(s.compileMs);
  stage.replaceChildren(s.canvas);
  s.set(0, 1 / 60);
  await s.timed(() => s.frame());
  out.ready = Math.round(performance.now() - t0);
  await new Promise((r) => setTimeout(r, 0));
  on = false;
  out.freeze = Math.round(worst);
  let t = 0;
  // Back to back, so the GPU keeps its clock up: this is the GPU time that counts.
  const total = [], sim = [];
  const until = performance.now() + 2500;
  while (performance.now() < until) { s.set((t += 1 / 60), 1 / 60); total.push(await s.timed(() => s.frame())); }
  const until2 = performance.now() + 600;
  while (performance.now() < until2) { s.set((t += 1 / 60), 1 / 60); sim.push(await s.timed(() => s.sim())); }
  // Paced by the screen, as in the app.
  const gaps = [];
  await new Promise((done) => {
    let prev = 0; const end = performance.now() + 1500;
    const f = (now) => { if (prev) gaps.push(now - prev); prev = now; s.set((t += 1 / 60), 1 / 60); s.frame(); now < end ? requestAnimationFrame(f) : done(); };
    requestAnimationFrame(f); setTimeout(done, 4000);
  });
  Object.assign(out, { gpu: med(total.slice(3)), gpu95: med(total.slice(3), 0.95), sim: med(sim), gap: med(gaps.slice(3)), n: total.length });
  out.still = await new Promise((r) => s.canvas.toBlob((b) => r(b?.size ?? 0), "image/jpeg")); // drawn just now? 0 or tiny = blank
  s.dispose();
  return out;
}

async function all() {
  try {
    const a = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" });
    results.adapter = a ? { vendor: a.info.vendor, arch: a.info.architecture, device: a.info.device, fallback: a.info.isFallbackAdapter, timestamps: a.features.has("timestamp-query"), float32filter: a.features.has("float32-filterable"), f16: a.features.has("shader-f16"), maxBuffer: a.limits.maxStorageBufferBindingSize } : null;
  } catch (e) { results.adapter = String(e); }
  await invoke(`adapter ${JSON.stringify(results.adapter)} secure=${results.secure}`);
  row(["path", "particles", "size", "GPU ms", "P95", "sim ms", "frame gap", "ready ms", "longest freeze"], "th");
  for (const size of SIZES) for (const name of Object.keys(PATHS).slice(0, 3)) {
    say(`Measuring ${name}, ${size[0].toLocaleString("en")} particles, ${size[1]} × ${size[2]}…`);
    let r;
    try { r = await run(name, size); } catch (e) { r = { path: name, count: size[0], w: size[1], h: size[2], error: String(e).slice(0, 200) }; }
    results.runs.push(r);
    row([r.path, r.count.toLocaleString("en"), `${r.w} × ${r.h}`, r.error ?? r.gpu, r.gpu95, r.sim, r.gap, r.ready, r.freeze]);
    await invoke(JSON.stringify(r));
  }
  // Steady load at 4K: the three paths, then the whole film chain.
  for (const name of [...Object.keys(PATHS).slice(0, 3), ...Object.keys(PATHS).filter((n) => n.includes("film"))]) {
    say(`Measuring ${name} under steady load at 3840 × 2160…`);
    const r = await window.__steady(name, 262144, 3840, 2160).catch((e) => ({ name, w: 3840, h: 2160, count: 262144, error: String(e).slice(0, 200) }));
    r.steady = true;
    results.runs.push(r);
    row([`${name}, steady`, "262,144", "3840 × 2160", r.error ?? r.gpu, r.p95, null, r.perFrame]);
    await invoke(JSON.stringify(r));
  }
  results.done = true;
  await invoke("finished");
  say("Finished. Press Copy results and paste them to Claude.");
  const b = document.getElementById("copy");
  b.hidden = false;
  b.onclick = async () => { await navigator.clipboard.writeText(JSON.stringify(results)); b.textContent = "Copied"; };
}
if (!location.hash.includes("manual")) void all();
