// After `vite build`: fold dist/index.html's script and stylesheet into the page itself, so the bench is one
// self-contained file that opens from disk on a machine with no repo or Node (P4). Fixtures and the layout worker
// are already inlined by the build (inlineDynamicImports, ?worker&inline).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dist = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");
let html = readFileSync(join(dist, "index.html"), "utf8");
const read = (src) => readFileSync(join(dist, src.replace(/^\.\//, "")), "utf8");

const scripts = [...html.matchAll(/<script type="module" crossorigin src="([^"]+)"><\/script>/g)];
const styles = [...html.matchAll(/<link rel="stylesheet" crossorigin href="([^"]+)">/g)];
if (scripts.length !== 1) throw new Error(`expected one module script in dist/index.html, found ${scripts.length}`);
for (const [tag, href] of styles) html = html.replace(tag, () => `<style>${read(href)}</style>`);
// The script goes at the end of <body>: inline module scripts run in order, and the page's elements must exist.
html = html.replace(scripts[0][0], "");
const js = read(scripts[0][1]).replace(/<\/script/gi, "<\\/script");
html = html.replace("</body>", () => `<script type="module">${js}</script>\n</body>`);
const out = join(dist, "lantern-graph-styles.html");
writeFileSync(out, html);
console.log(`${out}: ${(html.length / 1048576).toFixed(1)} MB`);
