import { createServer } from "node:http"; import { readFileSync } from "node:fs"; import { join, extname } from "node:path"; import { chromium } from "playwright-core";
const dist = join(import.meta.dirname, "dist"), types = { ".html": "text/html", ".js": "text/javascript" };
const srv = createServer((q, r) => { try { const p = q.url.split("?")[0] === "/" ? "/index.html" : q.url.split("?")[0]; r.setHeader("content-type", types[extname(p)]); r.end(readFileSync(join(dist, p))); } catch { r.statusCode = 404; r.end(); } }).listen(0, "127.0.0.1");
await new Promise((r) => srv.once("listening", r));
const [name, w, h, frames, pace] = process.argv.slice(2);
const b = await chromium.launch({ channel: "msedge" }); const page = await b.newPage(); page.on("crash", () => console.log("CRASH")); page.on("console", (m) => m.text().includes("powerPref") || console.log(m.type(), m.text().slice(0, 300)));
await page.goto(`http://127.0.0.1:${srv.address().port}/#manual`);
console.log(name, pace, JSON.stringify(await page.evaluate(async ([name, w, h, frames, pace]) => {
  const s = await window.__paths[name]({ count: 262144, w: +w, h: +h }); const g = [], heap = [];
  for (let i = 0; i < +frames; i++) { s.set(i / 60, 1 / 60); if (pace === "raf") await new Promise((r) => requestAnimationFrame(r)); if (pace === "task") await new Promise((r) => setTimeout(r)); g.push(await s.timed(() => s.frame())); if (i % 50 === 0) heap.push(Math.round(performance.memory.usedJSHeapSize / 1e6)); }
  g.sort((a, b) => a - b); return { p50: g[g.length >> 1], n: g.length, heap };
}, [name, w, h, frames, pace]).catch((e) => String(e).slice(0, 200))));
await b.close(); srv.close();
