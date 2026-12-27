// Pictures of one graph style, on the tests' own clock so that two runs give the same frames:
//   npm run build && node tests/graph-look.mjs --style lantern --out <dir> [--pages 3,15,1500] [--quality extreme]
//     [--mode dark,light] [--at home,close,low,under,down,mouth,way,throw,pulse,<ms>] [--size 1920x1080] [--ratio 1] [--theme classic]
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { close, GRAPHS, open } from "./graph-page.mjs";

const arg = (name, fallback) => (process.argv.includes(`--${name}`) ? process.argv[process.argv.indexOf(`--${name}`) + 1] : fallback);
const list = (name, fallback) => arg(name, fallback).split(",");
const out = arg("out");
mkdirSync(out, { recursive: true });
const style = arg("style", "lantern");
const [width, height] = arg("size", "1920x1080").split("x").map(Number);

/** What the camera does before the picture. */
const MOVES = {
  home: () => {},
  close: () => {
    const e = window.__lanternGraph;
    const best = e.data.nodes.map((n, i) => [n.links_in, i]).sort((a, b) => b[0] - a[0])[0][1];
    e.select(e.data.nodes[best].id); // opened, as a click does
    e.adapter.flyTo(best, 0);
  },
  low: () => {
    const a = window.__lanternGraph.adapter;
    const v = a.view();
    a.setView({ ...v, target: [v.target[0], v.target[1] * 0.7, v.target[2]], dist: v.dist * 0.45, phi: 1.55 });
  },
  under: () => {
    const e = window.__lanternGraph;
    const best = e.data.nodes.map((n, i) => [n.links_in, i]).sort((a, b) => b[0] - a[0])[0][1];
    e.adapter.flyTo(best, 0);
    const v = e.adapter.view();
    e.adapter.setView({ ...v, dist: v.dist * 0.85, phi: 2.05, theta: v.theta + 0.5 });
  },
  mouth: () => {
    const e = window.__lanternGraph;
    const best = e.data.nodes.map((n, i) => [n.links_in, i]).sort((a, b) => b[0] - a[0])[0][1];
    e.adapter.flyTo(best, 0);
    const v = e.adapter.view();
    e.adapter.setView({ ...v, target: [v.target[0], v.target[1] - 2, v.target[2]], dist: v.dist * 0.55, phi: 2.5 });
  },
  // Topographic: over the sea part of the best linked page's longest route.
  way: () => {
    const e = window.__lanternGraph;
    const best = e.data.nodes.map((n, i) => [n.links_in, i]).sort((a, b) => b[0] - a[0])[0][1];
    e.select(e.data.nodes[best].id);
    window.__lantern.step(17);
    const { roads, points } = e.adapter.ways;
    const row = e.data.neighbours[best].map((_, k) => k).sort((a, b) => roads.array[4 * b + 2] - roads.array[4 * a + 2])[0];
    const sea = Array.from({ length: 64 }, (_, k) => [...points.image.data.slice(4 * (64 * row + k), 4 * (64 * row + k) + 4)]).filter((p) => p[3]);
    const [x, , z] = sea[sea.length >> 1];
    e.adapter.setView({ target: [x, 0, z], dist: 16 * e.adapter.big, phi: 1.2, theta: 0.6 });
  },
  // Takes the best linked page, pulls it across a third of the picture in half a second and lets go; follow with <ms>.
  throw: () => {
    const e = window.__lanternGraph;
    const best = e.data.nodes.map((n, i) => [n.links_in, i]).sort((a, b) => b[0] - a[0])[0][1];
    const p = e.adapter.project(best);
    e.adapter.grab(best, p.x, p.y);
    for (let k = 1; k <= 30; k++) {
      e.adapter.drag(p.x - (k / 30) ** 2 * innerWidth * 0.33, p.y + (k / 30) ** 2 * innerHeight * 0.12);
      window.__lantern.step(17);
    }
    e.adapter.release(-innerWidth * 1.3, innerHeight * 0.45);
  },
  pulse: () => window.__lanternGraph.pulse(window.innerWidth / 2, window.innerHeight / 2),
  down: () => {
    const a = window.__lanternGraph.adapter;
    a.setView({ ...a.view(), phi: 0.95 });
  },
};

for (const mode of list("mode", "dark")) for (const pages of list("pages", "15")) for (const quality of list("quality", "extreme")) {
  const page = await open(GRAPHS[pages], {
    viewport: { width, height }, ratio: Number(arg("ratio", "1")),
    info: { graph_style: style, quality }, appearance: { theme: arg("theme", "classic"), mode },
  });
  await page.addStyleTag({ content: ".topbar, .graph-toolbar, .graph-legend, .graph-zoom, .graph-side { visibility: hidden }" });
  await page.locator(".graph-canvas").focus();
  await page.keyboard.press("f"); // focus mode: the whole window is the map
  await page.waitForTimeout(500);
  const t0 = Date.now();
  await page.evaluate(() => {
    window.__lantern.step(17);
    window.__lanternGraph.adapter.goHome(0);
    window.__lanternGraph.adapter.touched?.();
  });
  for (const [k, at] of list("at", "home").entries()) {
    if (MOVES[at]) await page.evaluate(MOVES[at]);
    if (!["throw", "pulse"].includes(at)) for (let k = 0; k < 6; k++) await page.evaluate((ms) => window.__lantern.step(ms), at in MOVES ? 250 : Number(at) / 6);
    await page.screenshot({ path: join(out, `${style}-${mode}-${pages}-${quality}-${at in MOVES ? at : `${k}-${at}`}.jpg`), quality: 90, type: "jpeg" });
  }
  const d = await page.evaluate(() => ({ ...document.querySelector(".graph-canvas").dataset, gpu: window.__lanternGraph.adapter.gpuMs?.() }));
  console.log(`${mode} ${pages} ${quality}: ${d.style} on ${d.graphBackend ?? "webgl"}, ${d.gpu?.toFixed?.(1)} ms GPU, ${Date.now() - t0} ms${page.errors.length ? `\n  ${[...new Set(page.errors)].slice(0, 6).join("\n  ")}` : ""}`);
  await page.context().close();
}
await close();
