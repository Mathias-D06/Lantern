// Smoke checks for every style on the built one-file page, in headless Edge (playwright-core, no browser
// download): it loads with no console or page errors; one live WebGL context after every switch (nothing left
// behind); a canvas that isn't blank; pick() returns the node under its own projected point; reduce motion lets the
// loop sleep; and gallery screenshots in dark and light. Fixture data only. Fps from here is NOT a measurement
// (headless, background): real numbers come from the bench in the foreground (F5).
// Usage: npm run build && node tests/smoke.mjs [--shots <dir>]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const page_ = pathToFileURL(join(here, "..", "dist", "lantern-graph-styles.html")).href;
const shotsArg = process.argv.indexOf("--shots");
const shots = shotsArg > 0 ? resolve(process.argv[shotsArg + 1]) : null;
if (shots) mkdirSync(shots, { recursive: true });

const failures = [];
const check = (ok, what) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${what}`);
  if (!ok) failures.push(what);
};

const browser = await chromium.launch({ channel: "msedge", headless: true, args: ["--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto(`${page_}?size=medium`);
await page.waitForFunction(() => document.documentElement.dataset.ready === "true", null, { timeout: 120000 });
const info = await page.evaluate(() => ({ styles: window.__proto.styles, sizes: window.__proto.sizes }));
check(info.sizes.join() === "small,medium,large", `all three fixture sizes are in the file (${info.sizes.join(", ")})`);

// Distinct colours in the frame just drawn (read in the same task, so the drawing buffer is still there).
const colours = () => page.evaluate(() => {
  const a = window.__proto.adapter();
  a.update(0.016, performance.now() / 1000);
  const c = a.canvas();
  const gl = c.getContext("webgl2");
  const px = new Uint8Array(4);
  const seen = new Set();
  for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) {
    gl.readPixels(Math.floor((x + 0.5) * c.width / 24), Math.floor((y + 0.5) * c.height / 24), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    seen.add(`${px[0] >> 3},${px[1] >> 3},${px[2] >> 3}`);
  }
  return seen.size;
});
await page.evaluate(() => { document.getElementById("hud").checked = false; });

for (const style of info.styles) {
  await page.evaluate((s) => window.__proto.setStyle(s), style);
  await page.waitForTimeout(1500);
  const r = await page.evaluate(() => {
    const p = window.__proto;
    const a = p.adapter();
    const d = p.data();
    const hub = d.graph.nodes.reduce((b, n, i) => (n.links_in > d.graph.nodes[b].links_in ? i : b), 0);
    const xy = a.project(hub);
    const picked = xy ? a.pick(xy.x, xy.y) : null;
    const q = picked === null ? null : a.project(picked);
    return { contexts: p.contexts(), hub, picked, off: xy && q ? Math.hypot(xy.x - q.x, xy.y - q.y) : null, dark: a.darkOnly };
  });
  check(r.contexts === 1, `${style}: one live WebGL context (${r.contexts})`);
  check(r.picked !== null && r.off !== null && r.off < 1, `${style}: pick() at the hub's projected point returns it (or one drawn on the same spot)`);
  for (const mode of r.dark ? ["dark"] : ["dark", "light"]) {
    await page.evaluate((m) => window.__proto.setMode(m), mode);
    await page.waitForTimeout(900);
    const n = await colours();
    check(n >= 4, `${style} ${mode}: canvas isn't blank (${n} distinct colours on a 24x24 grid)`);
    if (shots) await page.locator("#stage").screenshot({ path: join(shots, `${style}-${mode}.jpg`), type: "jpeg", quality: 85 });
  }
  await page.evaluate(() => window.__proto.setMode("dark"));
}

// Reduce motion: with nothing touched for 2 s the loop sleeps, so no new frames are drawn.
await page.evaluate(() => window.__proto.setStyle("neural"));
await page.evaluate(() => window.__proto.setReducedMotion(true));
await page.waitForTimeout(3500);
const f0 = await page.evaluate(() => window.__proto.frames());
await page.waitForTimeout(1500);
const f1 = await page.evaluate(() => window.__proto.frames());
check(f1 === f0, `reduce motion: the loop sleeps when idle (${f1 - f0} frames in 1.5 s)`);
await page.evaluate(() => window.__proto.setReducedMotion(false));

// The bench changes hover from inside the frame hook: that must not start a second loop (one update per screen frame).
const loop = await page.evaluate(async () => {
  const p = window.__proto;
  const seen = new Set();
  let calls = 0;
  p.stayAwake(true);
  p.onFrame((now) => { calls++; seen.add(now); if (seen.size <= 20) p.hover(calls % 10); });
  await new Promise((r) => setTimeout(r, 1500));
  p.onFrame(null);
  p.stayAwake(false);
  p.hover(null);
  return { calls, screenFrames: seen.size };
});
check(loop.calls > 0 && loop.calls === loop.screenFrames, `hovering inside the frame hook keeps one loop (${loop.calls} updates in ${loop.screenFrames} screen frames)`);

// The large fixture builds for every style (layout timed; no fps claims from headless).
await page.evaluate(() => window.__proto.setSize("large"));
for (const style of info.styles) {
  await page.evaluate((s) => window.__proto.setStyle(s), style);
  const ctx = await page.evaluate(() => window.__proto.contexts());
  check(ctx === 1, `${style} at 10,000 nodes builds, one context`);
}
const lay = await page.evaluate(() => window.__proto.layoutTimes);
console.log("layout ms (headless):", JSON.stringify(lay));
check(errors.length === 0, `no console or page errors${errors.length ? `: ${errors.slice(0, 3).join(" | ")}` : ""}`);
await browser.close();
console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL SMOKE CHECKS PASSED");
process.exit(failures.length ? 1 : 0);
