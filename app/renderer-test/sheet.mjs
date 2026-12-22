// node sheet.mjs <out.jpg> <cols> <img…>: a labelled contact sheet.
import { chromium } from "playwright-core"; import { readFileSync } from "node:fs"; import { basename } from "node:path";
const [out, cols, ...f] = process.argv.slice(2); const b = await chromium.launch({ channel: "msedge" }); const p = await b.newPage({ viewport: { width: 1800, height: 600 } });
await p.setContent(`<style>body{margin:0;background:#444;color:#fff;font:14px sans-serif;display:grid;grid-template-columns:repeat(${cols},1fr);gap:4px}img{width:100%;display:block}figure{margin:0}</style>` + f.map((x) => `<figure><img src="data:image/${x.endsWith("png") ? "png" : "jpeg"};base64,${readFileSync(x).toString("base64")}"><figcaption>${basename(x)}</figcaption></figure>`).join(""));
await p.screenshot({ path: out, fullPage: true, type: "jpeg", quality: 85 }); await b.close();
