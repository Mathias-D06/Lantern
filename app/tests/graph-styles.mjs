// Every graph style in a real browser (docs/plans/phase-9.md, "Tests"): the built app in headless Edge, with the
// Tauri calls answered from fixtures and the packaged app's own CSP, so the layout worker is tested too.
//   npm run build && node tests/graph-styles.mjs [--shots <dir>]
import { createServer } from "node:http";
import { mkdirSync, readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const APP = join(fileURLToPath(import.meta.url), "..", "..");
const at = process.argv.indexOf("--shots");
const shots = at > 0 ? process.argv[at + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });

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
const small = (nodes, links) => ({
  version: 1, nodes, links: links.map(([source, target]) => ({ source, target, weight: 1 })),
  clusters: [...new Set(nodes.map((n) => n.cluster))].map((id) => ({ id, name: `cluster ${id}`, size: nodes.filter((n) => n.cluster === id).length })),
  groups: [{ name: "g", size: nodes.length }],
});
const GRAPHS = {
  1: small([node("a", 0, 0)], []),
  3: small([node("a", 0, 1), node("b", 3, 0), node("c", 9, 0, 1)], [["b", "a"]]),
  15: json("fixtures/vault/graph/graph.json"),
  1500: json("fixtures/graphs/graph-medium.json"),
};

let failures = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failures++;
  if (!ok || process.argv.includes("--verbose")) console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
  return ok;
};

const browser = await chromium.launch({ channel: "msedge" });

async function open(graph, { info = {}, appearance = {}, noWebgl = false } = {}, state = "ready") {
  const context = await browser.newContext({ viewport: { width: 1400, height: 860 } });
  const page = await context.newPage();
  page.errors = [];
  page.logged = [];
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && page.errors.push(m.text().slice(0, 300)));
  page.on("pageerror", (e) => page.errors.push(String(e).slice(0, 300)));
  await page.exposeFunction("__log", (text) => page.logged.push(text));
  await page.addInitScript(({ graph, info, appearance, noWebgl }) => {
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
    HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
      if (noWebgl && /webgl/.test(kind)) return null;
      const c = real.call(this, kind, ...rest);
      if (c && /webgl/.test(kind) && !window.__contexts.includes(c)) window.__contexts.push(c);
      return c;
    };
  }, { graph, info, appearance: { theme: "classic", mode: "dark", ...appearance }, noWebgl });
  await page.goto(URL_);
  await page.getByRole("button", { name: "Graph", exact: true }).click();
  if (state === "ready") await ready(page);
  else await page.locator(`.graph-canvas[data-state=${state}]`).waitFor();
  return page;
}

const stage = (page) => page.locator(".graph-canvas");
async function ready(page, style) {
  await page.waitForFunction((style) => {
    const d = document.querySelector(".graph-canvas")?.dataset;
    return d?.state === "failed" || (d?.state === "ready" && (!style || d.style === style));
  }, style, { timeout: 20000 });
}
async function choose(page, id) {
  if (!(await page.locator(".graph-panel").count())) await page.getByRole("button", { name: "Graph style", exact: true }).click();
  await page.locator(`input[name=graph-style][value=${id}]`).check();
  await ready(page, id);
}
const lit = (page) => page.evaluate(async () => {
  // How many distinct colours the canvas holds, read in the frame that drew it.
  const src = document.querySelector(".graph-canvas canvas");
  const [w, h] = [src.width, src.height]; // full size: one small dot would vanish in a thumbnail
  const c = Object.assign(document.createElement("canvas"), { width: w, height: h });
  const g = c.getContext("2d");
  window.__lanternGraph.setStats(false);
  await new Promise((r) => requestAnimationFrame(() => r(g.drawImage(src, 0, 0))));
  const px = new Uint32Array(g.getImageData(0, 0, w, h).data.buffer);
  return new Set(px).size;
});

async function everyStyle(size) {
  const page = await open(GRAPHS[size]);
  const ids = await page.evaluate(() => document.querySelector(".graph-toolbar") && 1) && await (async () => {
    await page.getByRole("button", { name: "Graph style", exact: true }).click();
    return page.locator("input[name=graph-style]").evaluateAll((els) => els.map((e) => e.value));
  })();
  const picked = GRAPHS[size].nodes[0].id;
  for (const id of ids) {
    const name = `${id} at ${size}`;
    await choose(page, id);
    await page.waitForTimeout(350);
    if (size < 1500) {
      const outside = await page.evaluate(() => {
        const e = window.__lanternGraph;
        const { clientWidth: w, clientHeight: h } = document.querySelector(".graph-canvas");
        return e.data.nodes.filter((n) => {
          const p = e.where(n.id);
          return !p || p.x < 0 || p.y < 0 || p.x > w || p.y > h;
        }).map((n) => n.id);
      });
      check(`${name}: the whole graph fits beside the style panel`, outside.length === 0, outside.join());
    }
    check(`${name}: drew something`, (await lit(page)) > 3, `${await lit(page)} colours`);
    const live = await page.evaluate(() => [document.querySelectorAll(".graph-canvas canvas").length,
      window.__contexts.filter((c) => !c.isContextLost()).length]);
    check(`${name}: one canvas, at most one live context`, live[0] === 1 && live[1] === (id === "flat" ? 0 : 1), live.join());
    if (shots) {
      await page.getByRole("button", { name: "Close graph style" }).click();
      await page.waitForTimeout(size === 1500 ? 700 : 400);
      await page.screenshot({ path: join(shots, `${id}-${size}.png`) });
    }
    // The note under the pointer opens: fly to it, then pick at the place it's drawn.
    const found = await page.evaluate((slug) => {
      const e = window.__lanternGraph;
      e.adapter.flyTo(e.data.index.get(slug), 0);
      e.adapter.update(0, performance.now() / 1000);
      const p = e.where(slug);
      return p && { ...p, hit: e.what(p.x, p.y) };
    }, picked);
    if (size === 1500) {
      // Zoomed in on the least linked page, far from the 160 best linked ones: whatever is in view has a name.
      const named = await page.evaluate(async () => {
        const e = window.__lanternGraph;
        const far = e.byLinks.at(-1);
        e.adapter.flyTo(far, 0);
        e.zoom(0.5);
        await new Promise((r) => setTimeout(r, 400));
        return [...document.querySelectorAll(".graph-label")].filter((l) => !l.hidden).length;
      });
      check(`${name}: names the pages it's zoomed in on`, named > 0, `${named} names`);
    }
    check(`${name}: picks the note where it's drawn`, found?.hit === picked, JSON.stringify(found));
    check(`${name}: no errors`, page.errors.length === 0, page.errors.join(" | "));
    page.errors.length = 0;
  }
  await page.context().close();
}

async function features() {
  const page = await open(GRAPHS[15]);
  const data = () => stage(page).evaluate((e) => ({ ...e.dataset }));

  // Search, the list and the map all lead to the page, and the camera goes to its node.
  await page.getByLabel("Search").fill("wicks");
  await page.keyboard.press("Enter");
  await page.locator(".page-panel").waitFor();
  await page.waitForTimeout(1500);
  const centred = await page.evaluate(() => {
    const p = window.__lanternGraph.where("wicks");
    const r = document.querySelector(".graph-canvas").getBoundingClientRect();
    return Math.hypot(p.x - r.width / 2, p.y - r.height / 2);
  });
  check("search flies to the note", centred < 30, `${centred.toFixed(0)} px off`);
  await page.getByRole("button", { name: "Close page" }).click();
  await page.waitForTimeout(100);
  await page.getByRole("button", { name: "Reset view" }).click();
  await page.waitForTimeout(900);
  const spot = await page.evaluate(() => window.__lanternGraph.where("garden-plan"));
  const box = await stage(page).boundingBox();
  await page.mouse.move(box.x + spot.x, box.y + spot.y);
  await page.waitForTimeout(120);
  check("the pointed-at note is named", (await page.locator(".graph-label-main:visible").allTextContents()).includes("Garden plan"));
  await page.mouse.down();
  await page.mouse.up();
  check("a click opens the note", await page.getByRole("complementary", { name: "Garden plan" }).waitFor({ timeout: 2000 }).then(() => true, () => false));
  await page.getByRole("button", { name: "Close page" }).click();

  // Keyboard.
  await stage(page).focus();
  await page.keyboard.press("n");
  await page.keyboard.press("Enter");
  check("N then Enter opens a page", await page.locator(".page-panel").waitFor({ timeout: 2000 }).then(() => true, () => false));
  await page.getByRole("button", { name: "Close page" }).click();

  // Focus mode: F in, Esc out.
  await stage(page).focus();
  await page.keyboard.press("f");
  check("focus mode hides the bars", !(await page.locator(".topbar").isVisible()) && !(await page.locator(".graph-toolbar").count()));
  if (shots) await page.screenshot({ path: join(shots, "ui-focus.png") });
  await page.keyboard.press("Escape");
  check("Esc leaves focus mode", await page.locator(".topbar").isVisible());

  // Timeline, start to end.
  await page.getByRole("button", { name: "Timeline", exact: true }).click();
  const all = Number((await data()).nodes);
  await page.getByRole("slider", { name: "Day" }).fill("0");
  const first = Number((await data()).nodes);
  await page.getByRole("button", { name: "Play" }).click();
  const seen = [];
  for (let k = 0; k < 40 && seen.at(-1) !== all; k++) {
    seen.push(Number((await data()).nodes));
    await page.waitForTimeout(60);
  }
  check("the timeline grows from the first page to all", first === 1 && seen.at(-1) === all && seen.every((n, i) => !i || n >= seen[i - 1]), `${first}: ${seen.join()}`);
  if (shots) await page.screenshot({ path: join(shots, "ui-timeline.png") });
  await page.getByRole("button", { name: "Close timeline" }).click();

  // List view shows the same pages and frees the context.
  await page.getByRole("button", { name: "List", exact: true }).click();
  check("the list has every page on the map", (await page.locator(".graph-list tbody tr").count()) === all);
  check("no context is left behind the list", (await page.evaluate(() => window.__contexts.filter((c) => !c.isContextLost()).length)) === 0);
  await page.waitForTimeout(250); // the buttons fade between states
  if (shots) await page.screenshot({ path: join(shots, "ui-list.png") });
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await ready(page);

  // A focus reload with the same vault doesn't restart the graph.
  await page.evaluate(() => (window.__same = document.querySelector(".graph-canvas canvas")));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.waitForTimeout(500);
  check("reading the same vault again keeps the graph", await page.evaluate(() => window.__same === document.querySelector(".graph-canvas canvas")));

  // Reduce motion: the loop stops.
  await page.getByRole("button", { name: "Graph style", exact: true }).click();
  await page.waitForTimeout(200);
  const [map, panel] = [await stage(page).boundingBox(), await page.locator(".graph-panel").boundingBox()];
  check("the style panel stands beside the map", map.x + map.width <= panel.x, `${map.x + map.width} and ${panel.x}`);
  const outside = await page.evaluate(({ width, height }) => {
    const e = window.__lanternGraph;
    return e.data.nodes.filter((n) => {
      const p = e.where(n.id);
      return !p || p.x < 0 || p.y < 0 || p.x > width || p.y > height;
    }).length;
  }, map);
  check("and the whole graph still fits in it", outside === 0, `${outside} outside`);
  if (shots) await page.screenshot({ path: join(shots, "ui-panel.png") });
  await page.getByLabel("Reduce motion").check();
  await page.waitForTimeout(2600);
  check("reduce motion lets the loop sleep", !(await page.evaluate(() => window.__lanternGraph.awake())));

  // Quality, saved with the style across a restart.
  await page.locator("input[name=graph-quality][value=low]").check();
  check("quality applies live", (await data()).quality === "low");
  await choose(page, "constellation");
  await page.reload();
  await page.getByRole("button", { name: "Graph", exact: true }).click();
  await ready(page);
  const kept = await data();
  check("style and quality survive a restart", kept.style === "constellation" && kept.quality === "low", JSON.stringify(kept));

  // A lost context is rebuilt once; twice in a minute goes 2D and says so.
  const lose = () => page.evaluate(() => window.__contexts.at(-1).getExtension("WEBGL_lose_context").loseContext());
  await lose();
  await page.waitForTimeout(800);
  check("a lost context is rebuilt", (await data()).state === "ready" && (await data()).style === "constellation");
  await lose();
  await ready(page, "flat");
  check("lost twice: the flat map, with a notice", await page.getByText("3D graphics couldn't start").isVisible());
  check("the features ran without errors", page.errors.filter((e) => !/context/i.test(e)).length === 0, page.errors.join(" | "));
  await page.context().close();
}

async function fallback() {
  const page = await open(GRAPHS[15], { noWebgl: true });
  check("no WebGL: the flat map", (await stage(page).getAttribute("data-style")) === "flat");
  check("no WebGL: it's in the log", page.logged.some((l) => /neural failed/.test(l)), page.logged.join(" | "));
  await page.context().close();
}

async function flagsAndEmpty() {
  const page = await open(GRAPHS[3], { info: { graph_style: "galaxy", quality: "medium" } });
  const d = await stage(page).evaluate((e) => ({ ...e.dataset }));
  check("launch flags set the style and quality", d.style === "galaxy" && d.quality === "medium", JSON.stringify(d));
  check("launch flags aren't saved", !(await page.evaluate(() => localStorage.getItem("lantern.test.graph"))));
  await page.context().close();

  const empty = await open(small([], []), {}, "empty");
  check("no pages: says so", await empty.getByText("No pages to draw yet.").isVisible());
  await empty.context().close();
}

/** The smallest window (900 x 600): nothing over the map overlaps, and nothing is cut off. */
async function narrow() {
  const page = await open(GRAPHS[15]);
  await page.setViewportSize({ width: 900, height: 600 });
  const boxes = (selectors) => page.evaluate((selectors) => selectors.map((s) => {
    const el = document.querySelector(s);
    const r = el?.getBoundingClientRect();
    return r && r.width ? { s, l: r.left, t: r.top, r: r.right, b: r.bottom } : null;
  }).filter(Boolean), selectors);
  const clear = async (name, selectors) => {
    await page.waitForTimeout(250);
    const all = await boxes(selectors);
    const hits = [];
    all.forEach((a, i) => all.slice(i + 1).forEach((b) => {
      if (a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1) hits.push(`${a.s} on ${b.s}`);
    }));
    for (const a of all) if (a.l < -1 || a.r > 901 || a.b > 601) hits.push(`${a.s} is cut off`);
    if (shots) await page.screenshot({ path: join(shots, `narrow-${name}.png`) });
    check(`900 x 600, ${name}: nothing overlaps`, hits.length === 0, hits.join(", "));
  };
  const over = [".graph-legend", ".graph-zoom", ".graph-timeline", ".page-panel", ".graph-toolbar", ".graph-notice"];
  await page.getByRole("button", { name: "Timeline", exact: true }).click();
  await clear("timeline", over);
  await page.getByRole("button", { name: "Wicks", exact: true }).click();
  await page.locator(".page-panel").waitFor();
  await clear("timeline and a page", over);
  await page.getByRole("button", { name: "Close timeline" }).click();
  await page.getByRole("button", { name: "Graph style", exact: true }).click();
  await clear("style panel and a page", [".graph-panel", ".page-panel", ".graph-toolbar"]);
  await page.context().close();
}

async function themes() {
  const page = await open(GRAPHS[15]);
  for (const [theme, mode] of [["glass", "dark"], ["glass", "light"], ["neumorph", "light"], ["bauhaus", "light"], ["material", "light"], ["aurora", "dark"]]) {
    await page.evaluate(([theme, mode]) => localStorage.setItem("lantern.test.appearance", JSON.stringify({ theme, mode })), [theme, mode]);
    await page.reload();
    await page.getByRole("button", { name: "Graph", exact: true }).click();
    await ready(page);
    for (const id of mode === "light" ? ["neural", "lantern", "topographic", "constellation", "galaxy", "flat"] : ["lantern", "neural"]) {
      await choose(page, id);
      await page.getByRole("button", { name: "Close graph style" }).click();
      await page.waitForTimeout(300);
      if (shots) await page.screenshot({ path: join(shots, `theme-${theme}-${mode}-${id}.png`) });
      check(`${theme} ${mode} ${id}: drew`, (await lit(page)) > 3);
    }
  }
  check("themes: no errors", page.errors.length === 0, page.errors.join(" | "));
  await page.context().close();
}

const t0 = Date.now();
const jobs = { features, narrow, fallback, flagsAndEmpty, themes, s1: () => everyStyle(1), s3: () => everyStyle(3), s15: () => everyStyle(15), s1500: () => everyStyle(1500) };
const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1].split(",") : Object.keys(jobs);
const run = async (name) => {
  try {
    await jobs[name]();
  } catch (e) {
    check(`${name} ran to the end`, false, String(e).slice(0, 600));
  }
};
// Three at a time: they check behaviour, not speed, and more would only fight over the GPU.
const queue = [...only];
await Promise.all([1, 2, 3].map(async () => {
  while (queue.length) await run(queue.shift());
}));
await browser.close();
server.close();
console.log(failures ? `${failures} failed` : `all passed in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
process.exit(failures ? 1 : 0);
