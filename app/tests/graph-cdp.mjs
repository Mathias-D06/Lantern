// The graph styles in the packaged app (docs/plans/phase-10.md, "Tests"): what only the real app can show. Its own
// security policy with the layout worker, the launch flags, a restart, a page thrown with the real pointer,
// a lost graphics device, the log file, and frame and GPU times on 1,500 pages.
// Only temporary copies of the fixtures are opened, never vault/.
//   npm run tauri build -- --no-bundle && node tests/graph-cdp.mjs [--part behaviour|speed] [--shots <dir>] [--times <file.json>]
// "behaviour" can run beside other tests; "speed" measures frame times and needs the computer to itself.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { launchApp } from "./launch-app.mjs";

const APP = fileURLToPath(new URL("..", import.meta.url));
const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null);
const [shots, times, part] = [arg("--shots"), arg("--times"), arg("--part")];
if (shots) mkdirSync(shots, { recursive: true });
const FLOOR_MS = 33; // the slowest median frame gap that still counts as usable (30 fps)

let failures = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
};

const work = mkdtempSync(join(tmpdir(), "lantern-graph-"));
const small = join(work, "small");
const medium = join(work, "medium");
cpSync(join(APP, "fixtures", "vault"), small, { recursive: true });
for (const dir of ["wiki", "graph", "raw", "extracted"]) mkdirSync(join(medium, dir), { recursive: true });
const graph = readFileSync(join(APP, "fixtures", "graphs", "graph-medium.json"), "utf-8");
writeFileSync(join(medium, "graph", "graph.json"), graph);
for (const n of JSON.parse(graph).nodes) writeFileSync(join(medium, "wiki", `${n.id}.md`), `---\ntype: ${n.type}\n---\n\n# ${n.title}\n\nInvented.\n`);

const LOG = join(process.env.LOCALAPPDATA, "local.lantern.viewer", "logs", "lantern.log");
const logSize = existsSync(LOG) ? statSync(LOG).size : 0;
const newLog = () => (existsSync(LOG) ? readFileSync(LOG).subarray(logSize).toString("utf-8") : "");

async function start(vaultDir, extraArgs = [], profile = "webview", testMode = true) {
  const app = await launchApp({ vaultDir, userDataDir: join(work, profile), extraArgs, testMode });
  app.errors = [];
  app.page.on("console", (m) => ["error", "warning"].includes(m.type()) && app.errors.push(m.text().slice(0, 300)));
  app.page.on("pageerror", (e) => app.errors.push(String(e).slice(0, 300)));
  await app.page.getByRole("button", { name: "Graph", exact: true }).click();
  await ready(app.page);
  return app;
}
const stage = (page) => page.locator(".graph-canvas").evaluate((e) => ({ ...e.dataset }));
const ready = (page, style) => page.waitForFunction((style) => {
  const d = document.querySelector(".graph-canvas")?.dataset;
  return d?.state === "failed" || (d?.state === "ready" && (!style || d.style === style));
}, style, { timeout: 20000 });
async function choose(page, id) {
  if (!(await page.locator(".graph-panel").count())) await page.getByRole("button", { name: "Graph style", exact: true }).click();
  await page.locator(`input[name=graph-style][value=${id}]`).check();
  await ready(page, id);
}

/** Frame gaps while the camera turns, which is when slow frames show. */
const frames = (page, ms) => page.evaluate(async (ms) => {
  const gaps = [];
  let last = performance.now();
  const end = last + ms;
  await new Promise((done) => {
    const step = (now) => {
      gaps.push(now - last);
      last = now;
      window.__lanternGraph.key("ArrowRight");
      if (now < end) requestAnimationFrame(step);
      else done();
    };
    requestAnimationFrame(step);
    setTimeout(done, ms + 3000); // a hidden window gets no frames
  });
  const s = gaps.slice(2).sort((a, b) => a - b);
  const at = (q) => Number((s[Math.floor(s.length * q)] ?? NaN).toFixed(1));
  return { frames: s.length, p50: at(0.5), p95: at(0.95) };
}, ms);

async function styles(page) {
  await page.getByRole("button", { name: "Graph style", exact: true }).click();
  return page.locator("input[name=graph-style]").evaluateAll((els) => els.map((e) => e.value));
}

/** A page is taken with the pointer, thrown, and comes home. */
async function throws(page) {
  await page.waitForFunction(() => document.querySelector(".graph-canvas").dataset.graphQuality === "extreme" && !window.__lanternGraph.adapter.rig.flying, null, { timeout: 15000 }); // its opening shot is over
  await page.waitForTimeout(1500);
  const box = await page.locator(".graph-canvas").boundingBox();
  const at = () => page.evaluate(() => { const p = window.__lanternGraph.adapter.project(0); return [p.x, p.y]; });
  const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const from = await at();
  const [x, y] = [box.x + from[0], box.y + from[1]];
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let k = 1; k <= 10; k++) {
    await page.mouse.move(x + (from[0] > box.width / 2 ? -12 : 12) * k, y + 4 * k);
    await page.waitForTimeout(16);
  }
  const held = far(await at(), from);
  await page.mouse.up();
  await page.waitForTimeout(6000);
  const home = far(await at(), from);
  check("a page is taken with the pointer and comes home after a throw", held > 60 && home < 12, `${held.toFixed(0)} px away, ${home.toFixed(1)} px after 6 s`);
}

/** At Extreme in focus mode the camera films by itself, and a key stops it. */
async function films(page) {
  const kind = () => page.evaluate(() => window.__lanternGraph.adapter.rig.flying);
  await page.locator(".graph-canvas").focus();
  await page.keyboard.press("f");
  let seen = null;
  for (let k = 0; k < 24 && seen !== "film"; k++) {
    await page.waitForTimeout(500);
    seen = await kind();
  }
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(200);
  const after = await kind();
  await page.keyboard.press("Escape");
  check("the film camera starts by itself in focus mode and stops on a key", seen === "film" && after !== "film", `${seen}, then ${after}`);
}

/** The graphics device goes away, as when a driver restarts. */
async function losing(page) {
  await page.evaluate(() => {
    const { renderer } = window.__lanternGraph.adapter.stage;
    window.__lost = renderer;
    renderer.onDeviceLost({ message: "lost by the test" });
  });
  await page.waitForFunction(() => window.__lanternGraph.adapter?.stage?.renderer !== window.__lost && document.querySelector(".graph-canvas").dataset.state === "ready", null, { timeout: 20000 });
  check("a lost graphics device is replaced", (await stage(page)).style === "constellation", JSON.stringify(await stage(page)));
}

let app = null;
async function behaviour() {
  // 1. Every style on 15 pages under the app's own security policy.
  app = await start(small);
  check("starts on the default style", (await stage(app.page)).style === "neural", JSON.stringify(await stage(app.page)));
  const ids = await styles(app.page);
  for (const id of ids) {
    await choose(app.page, id);
    const d = await stage(app.page);
    check(`${id}: drawn, without errors`, d.style === id && app.errors.length === 0, app.errors.join(" | "));
    app.errors.length = 0;
  }
  await choose(app.page, "constellation");
  await app.page.locator("input[name=graph-quality][value=extreme]").check();
  await throws(app.page);
  await films(app.page);
  await losing(app.page);
  app.errors.length = 0; // the device was taken away on purpose
  await app.close();
  app = null;

  // 2. A restart brings back style and quality; flags win for one run and aren't saved.
  app = await start(small);
  let d = await stage(app.page);
  check("a restart keeps style and quality", d.style === "constellation" && d.quality === "extreme", JSON.stringify(d));
  await app.close();
  app = await start(small, ["--graph-style", "topographic", "--quality", "low"]);
  d = await stage(app.page);
  check("--graph-style and --quality apply", d.style === "topographic" && d.quality === "low", JSON.stringify(d));
  await app.close();
  app = await start(small, ["--graph-style", "nonsense"]);
  d = await stage(app.page);
  check("flags aren't saved, and an unknown one is ignored", d.style === "constellation" && d.quality === "extreme", JSON.stringify(d));
  await app.close();
  app = null;

  // 3. `--demo`, without --test-mode and with a folder it has to ignore: an invented vault in both shapes, no folder opened, and nothing saved is touched.
  const SETTINGS = join(process.env.APPDATA, "local.lantern.viewer", "settings.json");
  const settings = () => (existsSync(SETTINGS) ? `${statSync(SETTINGS).mtimeMs} ${readFileSync(SETTINGS, "utf-8")}` : null);
  const kept = settings();
  const logged = newLog().length;
  app = await start(medium, ["--demo", "1500", "--graph-style", "neural", "--quality", "high"], "webview", false);
  d = await stage(app.page);
  check("--demo 1500 is a brain", d.graphShape === "brain" && Number(d.nodes) > 1000, JSON.stringify(d));
  check("and opens no folder", (await app.page.evaluate(() => window.__TAURI_INTERNALS__.invoke("vault_path"))).path === null);
  const refused = await app.page.evaluate(() => window.__TAURI_INTERNALS__.invoke("read_vault").then(() => "read", String));
  check("and can't read one", refused !== "read", refused);
  const real = () => app.page.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([k]) => !k.includes("test")).sort()));
  const mine = await real();
  await choose(app.page, "constellation");
  await app.page.locator("input[name=graph-quality][value=medium]").check();
  await ready(app.page, "constellation");
  d = await stage(app.page);
  check("its clusters are constellations", /^[1-9]\d*\/\d+\/\d+$/.test(d.graphFigures ?? ""), JSON.stringify(d));
  if (shots) await app.page.screenshot({ path: join(shots, "app-demo-constellation.png") });
  check("choosing a style there leaves the saved settings alone", (await real()) === mine && settings() === kept);
  check("the demo ran without errors", app.errors.length === 0, app.errors.join(" | "));
  await app.close();
  app = null;
  check("the log says no vault was opened", /vault None/.test(newLog().slice(logged)), newLog().slice(logged, logged + 300));

  // 4. The log names each style as it's drawn.
  const log = newLog();
  check("the log has every style", ids.every((id) => log.includes(`graph: ${id}, `)), log.slice(-300));
  check("the log has the lost device", /lost/i.test(log));
  check("the log has the flags", /graph_style: Some\("topographic"\)/.test(log));
}

async function speed() {
  // 5. 1,500 pages: how long a read of the vault takes once the files are known, and frame times at High.
  app = await start(medium, ["--quality", "high"], "webview-medium");
  const readMs = await app.page.evaluate(async () => {
    const t = performance.now();
    await window.__TAURI_INTERNALS__.invoke("read_vault");
    return Math.round(performance.now() - t);
  });
  check("reads 1,500 pages again in under a second", readMs < 1000, `${readMs} ms`);
  const measured = {};
  for (const id of await styles(app.page)) {
    await choose(app.page, id);
    await app.page.waitForTimeout(800);
    const f = await frames(app.page, 2000);
    const { quality, nodes } = await stage(app.page);
    const gpu = await app.page.evaluate(() => window.__lanternGraph.gpuMs());
    measured[id] = { ...f, gpu: gpu && Number(gpu.toFixed(1)), quality, nodes: Number(nodes) };
    if (f.frames < 10) check(`${id} on 1,500 pages`, false, "not measured: the window got no frames; is it hidden, or the screen locked?");
    else check(`${id} on 1,500 pages`, f.p50 <= FLOOR_MS && quality === "high", `P50 ${f.p50} ms, P95 ${f.p95} ms, GPU ${gpu?.toFixed(1) ?? "-"} ms, ${f.frames} frames, ${quality}`);
    if (shots) await app.page.screenshot({ path: join(shots, `app-${id}-1500.png`) });
  }
  check("no errors on 1,500 pages", app.errors.length === 0, app.errors.join(" | "));
  if (times) writeFileSync(times, `${JSON.stringify({ date: new Date().toISOString().slice(0, 10), quality: "high", pages: 1500, styles: measured }, null, 1)}\n`);
  await app.close();
  app = null;
}

try {
  if (part !== "speed") await behaviour();
  if (part !== "behaviour") await speed();
} catch (e) {
  check("ran to the end", false, String(e).slice(0, 600));
} finally {
  await app?.close();
  try {
    rmSync(work, { recursive: true, force: true });
  } catch {
    // WebView2 can hold its files a moment longer
  }
}
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
