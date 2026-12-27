// The built app in headless Edge, for the graph's browser tests and pictures: the Tauri calls are answered from fixtures,
// with the packaged app's own CSP. Never a real vault.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const APP = join(fileURLToPath(import.meta.url), "..", "..");
const json = (path) => JSON.parse(readFileSync(join(APP, path), "utf-8"));
const CSP = json("src-tauri/tauri.conf.json").app.security.csp;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2" };
const server = createServer((req, res) => {
  const path = normalize(new URL(req.url, "http://x").pathname);
  if (path.endsWith("favicon.ico")) return void res.writeHead(204).end(); // browsers ask; the app has none
  try {
    const body = readFileSync(join(APP, "dist", path === "\\" || path === "/" ? "index.html" : path));
    res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "text/html", "content-security-policy": CSP });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const URL_ = `http://127.0.0.1:${server.address().port}/`;

const day = (k) => new Date(Date.UTC(2026, 10, 1 + k)).toISOString().slice(0, 10);
const node = (id, k, links_in, cluster = 0) =>
  ({ id, title: `Page ${id}`, type: "topic", group: "g", cluster, links_in, links_out: 0, sources: [], created: day(k), updated: day(k) });
export const small = (nodes, links) => ({
  version: 1, nodes, links: links.map(([source, target]) => ({ source, target, weight: 1 })),
  clusters: [...new Set(nodes.map((n) => n.cluster))].map((id) => ({ id, name: `cluster ${id}`, size: nodes.filter((n) => n.cluster === id).length })),
  groups: [{ name: "g", size: nodes.length }],
});
export const GRAPHS = {
  1: small([node("a", 0, 0)], []),
  3: small([node("a", 0, 1), node("b", 3, 0), node("c", 9, 0, 1)], [["b", "a"]]),
  15: json("fixtures/vault/graph/graph.json"),
  1500: json("fixtures/graphs/graph-medium.json"),
  10000: json("fixtures/graphs/graph-large.json"),
};

const browser = await chromium.launch({ channel: "msedge" });

export async function open(graph, { info = {}, appearance = {}, noWebgl = false, noWebgpu = noWebgl, viewport = { width: 1400, height: 860 }, ratio = 1, ...unknown } = {}, state = "ready") {
  if (Object.keys(unknown).length) throw new Error(`open() has no option ${Object.keys(unknown)}`); // or a script measures something else than it says
  const context = await browser.newContext({ viewport, deviceScaleFactor: ratio });
  const page = await context.newPage();
  page.errors = [];
  page.logged = [];
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && page.errors.push(m.text().slice(0, 900)));
  page.on("pageerror", (e) => page.errors.push(String(e).slice(0, 900)));
  await page.exposeFunction("__log", (text) => page.logged.push(text));
  await page.addInitScript(({ graph, info, appearance, noWebgl, noWebgpu }) => {
    localStorage.getItem("lantern.test.appearance") ?? localStorage.setItem("lantern.test.appearance", JSON.stringify(appearance));
    const answers = {
      vault_path: () => ({ path: "C:/fixture", test_mode: true, ...info }),
      read_vault: () => ({
        graph: JSON.stringify(graph), raw_files: [],
        pages: graph.nodes.map((n) => ({ slug: n.id, text: `---\ntype: topic\n---\n\n# ${n.title}\n\nText.` })),
      }),
      log_line: ({ text }) => window.__log(text),
    };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
      transformCallback: () => 0,
      invoke: async (cmd, args) => answers[cmd]?.(args) ?? null,
    };
    const real = HTMLCanvasElement.prototype.getContext;
    window.__contexts = [];
    window.__devices = []; // WebGPU's own kind of context
    window.__live = () => window.__contexts.filter((c) => !c.isContextLost()).length + window.__devices.filter((d) => !d.gone).length;
    if (noWebgpu) Object.defineProperty(navigator, "gpu", { value: undefined });
    else if (navigator.gpu) {
      const ask = GPUAdapter.prototype.requestDevice;
      GPUAdapter.prototype.requestDevice = async function (...args) {
        const d = { device: await ask.apply(this, args), gone: false };
        d.device.lost.then(() => (d.gone = true));
        window.__devices.push(d);
        return d.device;
      };
    }
    HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
      if (noWebgl && /webgl/.test(kind)) return null;
      const c = real.call(this, kind, ...rest);
      if (c && /webgl/.test(kind) && !window.__contexts.includes(c)) window.__contexts.push(c);
      return c;
    };
  }, { graph, info, appearance: { theme: "classic", mode: "dark", ...appearance }, noWebgl, noWebgpu });
  await page.goto(URL_);
  if (info.graph_bench) return page;
  await page.getByRole("button", { name: "Graph", exact: true }).click();
  if (state === "ready") await ready(page);
  else await page.locator(`.graph-canvas[data-state=${state}]`).waitFor();
  return page;
}

export const stage = (page) => page.locator(".graph-canvas");
export async function ready(page, style) {
  await page.waitForFunction((style) => {
    const d = document.querySelector(".graph-canvas")?.dataset;
    return d?.state === "failed" || (d?.state === "ready" && (!style || d.style === style));
  }, style, { timeout: 20000 });
}
export async function choose(page, id) {
  if (!(await page.locator(".graph-panel").count())) await page.getByRole("button", { name: "Graph style", exact: true }).click();
  await page.locator(`input[name=graph-style][value=${id}]`).check();
  await ready(page, id);
}

export async function close() {
  await browser.close();
  server.close();
}
