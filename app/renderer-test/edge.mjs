// Debug run in Edge (headless unless --headed): serves dist/ and prints the results. The app run is run.mjs.
import { createServer } from "node:http"; import { readFileSync, writeFileSync } from "node:fs"; import { join, extname } from "node:path"; import { chromium } from "playwright-core";
const dist = join(import.meta.dirname, "dist"), types = { ".html": "text/html", ".js": "text/javascript" };
const srv = createServer((q, r) => { try { const p = q.url.split("?")[0] === "/" ? "/index.html" : q.url.split("?")[0]; r.setHeader("content-type", types[extname(p)]); r.end(readFileSync(join(dist, p))); } catch { r.statusCode = 404; r.end(); } }).listen(0, "127.0.0.1");
await new Promise((r) => srv.once("listening", r));
const b = await chromium.launch({ channel: "msedge", headless: !process.argv.includes("--headed") });
const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
page.on("console", (m) => console.log("console", m.type(), m.text().slice(0, 700)));
page.on("pageerror", (e) => console.log("pageerror", String(e).slice(0, 700)));
await page.goto(`http://127.0.0.1:${srv.address().port}/#manual`);
const only = process.argv[2]?.startsWith("--") ? null : process.argv[2];
console.log(JSON.stringify(await page.evaluate(async () => { const a = await navigator.gpu?.requestAdapter(); return a ? { v: a.info.vendor, a: a.info.architecture, fb: a.info.isFallbackAdapter, ts: a.features.has("timestamp-query") } : null; })));
for (const name of only ? [only] : ["webgpu", "three webgl2", "own webgl2"]) {
  const r = await page.evaluate(async (name) => {
    const s = await window.__paths[name]({ count: 131072, w: 1280, h: 720 });
    document.getElementById("stage").replaceChildren(s.canvas);
    const g = [];
    for (let i = 0; i < 90; i++) { s.set(i / 60, 1 / 60); g.push(await s.timed(() => s.frame())); }
    s.set(1.5, 1 / 60); s.frame();
    const url = s.canvas.toDataURL("image/png");
    return { backend: s.backend, compile: s.compileMs, gpu: g.slice(-5), url };
  }, name).catch((e) => ({ error: String(e).slice(0, 900) }));
  if (r.url) writeFileSync(join(process.env.TEMP, `rt-${name.replace(" ", "-")}.png`), Buffer.from(r.url.split(",")[1], "base64"));
  delete r.url; console.log(name, JSON.stringify(r));
}
await b.close(); srv.close();
