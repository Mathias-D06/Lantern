// Every graph style in a real browser (docs/plans/phase-9.md, "Tests"): the built app in headless Edge, with the
// Tauri calls answered from fixtures and the packaged app's own CSP, so the layout worker is tested too.
//   npm run build && node tests/graph-styles.mjs [--shots <dir>]
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { choose, close, GRAPHS, open, ready, small, stage } from "./graph-page.mjs";

const at = process.argv.indexOf("--shots");
const shots = at > 0 ? process.argv[at + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });

let failures = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failures++;
  if (!ok || process.argv.includes("--verbose")) console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
  return ok;
};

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
    const live = await page.evaluate(() => [document.querySelectorAll(".graph-canvas canvas").length, window.__live()]);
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

/** Waits until the camera has come to rest (at most 12 s). On a busy computer a flight takes longer, and one look without
 *  movement can be a late frame, so it takes three. */
const rests = (page, id) => page.evaluate(async (id) => {
  let last = window.__lanternGraph.where(id);
  for (let k = 0, still = 0; k < 60 && still < 3; k++) {
    await new Promise((done) => setTimeout(done, 200));
    const now = window.__lanternGraph.where(id);
    still = Math.hypot(now.x - last.x, now.y - last.y) < 1 ? still + 1 : 0;
    last = now;
  }
}, id);

async function features() {
  const page = await open(GRAPHS[15]);
  const data = () => stage(page).evaluate((e) => ({ ...e.dataset }));

  // Search, the list and the map all lead to the page, and the camera goes to its node.
  await page.getByLabel("Search").fill("wicks");
  await page.keyboard.press("Enter");
  await page.locator(".page-panel").waitFor();
  await page.waitForTimeout(1500);
  await rests(page, "wicks");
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
  await rests(page, "garden-plan");
  const spot = await page.evaluate(() => window.__lanternGraph.where("garden-plan"));
  const box = await stage(page).boundingBox();
  await page.mouse.move(box.x + spot.x, box.y + spot.y);
  check("the pointed-at note is named", await page.locator(".graph-label-main:visible", { hasText: "Garden plan" }).waitFor({ timeout: 2000 }).then(() => true, () => false));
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
  check("no context is left behind the list", await page.waitForFunction(() => window.__live() === 0, null, { timeout: 5000 }).then(() => true, () => false));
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
  await page.waitForFunction(() => ((d) => d.quality === "low" && d.state === "ready")(document.querySelector(".graph-canvas").dataset), null, { timeout: 5000 }).catch(() => {});
  check("quality applies live", (await data()).quality === "low");
  await choose(page, "constellation");
  await page.reload();
  await page.getByRole("button", { name: "Graph", exact: true }).click();
  await ready(page);
  const kept = await data();
  check("style and quality survive a restart", kept.style === "constellation" && kept.quality === "low", JSON.stringify(kept));

  // A lost context is rebuilt once; twice in a minute goes 2D and says so.
  const lose = () => page.evaluate(loseDevice);
  await lose();
  await page.waitForTimeout(1500);
  await ready(page, "constellation");
  check("a lost context is rebuilt", (await data()).state === "ready" && (await data()).style === "constellation");
  await lose();
  await ready(page, "flat");
  check("lost twice: the flat map, with a notice", await page.getByText("3D graphics couldn't start").isVisible());
  check("the features ran without errors", page.errors.filter((e) => !/context|device|buffer was unmapped/i.test(e)).length === 0, page.errors.join(" | "));
  await page.context().close();
}

/** The graphics device goes away, as when a driver restarts. */
const loseDevice = () => {
  if (!window.__devices.length) return window.__contexts.at(-1).getExtension("WEBGL_lose_context").loseContext();
  const { renderer } = window.__lanternGraph.adapter.stage;
  window.__devices.at(-1).device.destroy();
  renderer.onDeviceLost({ message: "lost by the test" }); // three.js keeps quiet about a device that was destroyed on purpose
};

async function fallback() {
  const page = await open(GRAPHS[15], { noWebgl: true });
  check("no WebGL: the flat map", (await stage(page).getAttribute("data-style")) === "flat");
  check("no WebGL: it's in the log", page.logged.some((l) => /neural failed/.test(l)), page.logged.join(" | "));
  await page.context().close();
  const staged = await open(GRAPHS[15], { noWebgl: true, info: { graph_style: "lantern" } });
  check("no WebGPU and no WebGL2: the flat map, and it's in the log", (await stage(staged).getAttribute("data-style")) === "flat" && staged.logged.some((l) => /lantern failed/.test(l)), staged.logged.join(" | "));
  await staged.context().close();
}

/** The rebuilt styles at every preset, on both ways of drawing, and what happens when the device goes away. */
const arg = (name, all) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1].split(",") : all);
const STAGED = arg("--staged", ["lantern", "neural", "blackhole", "galaxy", "topographic", "constellation"]); // a share of them, to run shares side by side
const unasked = (e) => !/WebGPU is not available, running under WebGL2/.test(e); // not three.js saying what was asked for
async function presets(noWebgpu) {
  const on = noWebgpu ? "webgl2" : "webgpu";
  const page = await open(GRAPHS[15], { noWebgpu });
  for (const id of STAGED) {
    await choose(page, id);
    for (const q of ["low", "medium", "high", "ultra", "extreme"]) {
      await page.locator(`input[name=graph-quality][value=${q}]`).check();
      await page.waitForFunction((q) => ((d) => d.quality === q && d.state === "ready")(document.querySelector(".graph-canvas").dataset), q, { timeout: 20000 });
      await page.waitForTimeout(300);
      const d = await stage(page).evaluate((e) => ({ ...e.dataset }));
      const name = `${id} at ${q} on ${on}`;
      check(`${name}: runs there`, d.graphBackend === on && d.style === id, JSON.stringify(d));
      check(`${name}: drew something`, (await lit(page)) > 200);
      check(`${name}: one live context`, (await page.evaluate(() => window.__live())) === 1);
      const errors = page.errors.filter(unasked);
      check(`${name}: no errors`, errors.length === 0, errors.join(" | "));
      page.errors.length = 0;
    }
    const lose = () => page.evaluate(loseDevice);
    if (noWebgpu) {
      await page.evaluate(() => (window.__lanternGraph.lostAt = -Infinity)); // the last style's loss doesn't count
      await lose();
      await page.waitForTimeout(1500);
      await ready(page, id);
      check(`${id} on ${on}: a lost context is rebuilt`, (await lit(page)) > 200);
      if (id === STAGED.at(-1)) {
        await lose();
        await ready(page, "flat");
        check("lost twice in a minute: the flat map", (await stage(page).getAttribute("data-style")) === "flat");
      }
    }
  }
  await page.context().close();
}

/** A click on a page that's on its way somewhere opens that page. */
async function moving() {
  const page = await open(GRAPHS[15], { info: { quality: "extreme" } });
  for (const id of [...STAGED, "flat"]) {
    await choose(page, id);
    await page.getByRole("button", { name: "Close graph style" }).click();
    await page.waitForTimeout(600);
    const spot = await page.evaluate(async () => {
      const e = window.__lanternGraph;
      const a = e.adapter;
      const ids = e.data.nodes.map((n) => n.id);
      for (let i = 0; i < ids.length; i++) a.push(i, i % 2 ? 0.5 : -0.5, 0.2);
      const was = ids.map((id) => e.where(id));
      await new Promise((r) => setTimeout(r, 120));
      const all = ids.map((id, i) => ({ id, i, p: e.where(id) })).filter(({ id, p }) => e.what(p.x, p.y) === id);
      const { i, p } = all[0];
      return { title: e.data.nodes[i].title, x: p.x, y: p.y, went: Math.hypot(p.x - was[i].x, p.y - was[i].y) };
    });
    const box = await stage(page).boundingBox();
    await page.mouse.click(box.x + spot.x, box.y + spot.y);
    const opened = await page.locator(".page-panel h1, .page-panel h2").first().innerText({ timeout: 3000 }).catch(() => "nothing");
    check(`${id}: a click on a moving page opens it`, spot.went > 0.5 && opened === spot.title, `${spot.title} had moved ${spot.went.toFixed(1)} px; opened ${opened}`);
    await page.getByRole("button", { name: "Close page" }).click().catch(() => {});
  }
  await page.context().close();
}

/** Twenty switches: one renderer, and nothing piles up in it. With few pages, and with enough of them for the brain. */
async function switches(demo = null, appearance = {}) {
  const page = await open(GRAPHS[15], { info: { quality: "extreme", ...(demo && { path: null, demo }) }, appearance });
  const memory = () => page.evaluate(() => {
    const { renderer } = window.__lanternGraph.adapter.stage;
    window.__first ??= renderer;
    return { same: renderer === window.__first, ...renderer.info.memory };
  });
  const seen = [];
  for (let k = 0; k < 4; k++) {
    for (const id of STAGED) {
      await choose(page, id);
      await page.waitForTimeout(150);
    }
    seen.push(await memory());
  }
  const [, before, , after] = seen;
  const more = (after) => Object.keys(after).filter((k) => after[k] > before[k] * 1.02 + 1);
  const grown = more(after);
  check(`${4 * STAGED.length} switches with ${demo ?? 15} pages: one renderer, steady memory`, after.same && grown.length === 0, grown.map((k) => `${k} ${before[k]} to ${after[k]}`).join());
  // The same, but most are given up at some point of their build.
  await page.evaluate(async (ids) => {
    for (let k = 0; k < 24; k++) {
      window.__lanternGraph.setStyle(ids[k % ids.length]);
      await new Promise((r) => setTimeout(r, 20 + ((k * 67) % 240)));
    }
  }, STAGED);
  await choose(page, STAGED[0]);
  await choose(page, STAGED.at(-1));
  await page.waitForTimeout(500);
  const last = await memory();
  const left = more(last);
  check(`switches given up halfway with ${demo ?? 15} pages leave nothing behind`, last.same && left.length === 0 && page.errors.length === 0, `${left.map((k) => `${k} ${before[k]} to ${last[k]}`).join()} ${page.errors.join(" | ")}`);
  await page.context().close();
}

/** Each cluster's page has its legend colour, within 12 degrees of hue. What counts as the page is what turns when
 *  the page is painted grey, so rock or water behind it doesn't. */
async function hue() {
  const jobs = STAGED.flatMap((id) => (id === "galaxy" || id === "blackhole" ? [[id, "dark"]] : [[id, "dark"], [id, "light"]]));
  for (const [id, mode] of jobs) {
    const page = await open(GRAPHS[1500], { info: { graph_style: id, quality: "extreme" }, appearance: { mode }, viewport: { width: 1280, height: 720 } });
    const off = await page.evaluate(() => {
      const e = window.__lanternGraph;
      const a = e.adapter;
      const src = document.querySelector(".graph-canvas canvas");
      const g = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      const hueOf = ([r, g, b]) => (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI;
      const strong = (c) => (Math.max(...c) - Math.min(...c)) / (Math.max(...c) + 20);
      const out = [];
      for (let k = 0; k < 8; k++) {
        const all = e.data.nodes.map((n, i) => [n.links_in, i]).filter(([, i]) => ((e.data.clusterOf[i] % 8) + 8) % 8 === k).sort((x, y) => y[0] - x[0]);
        if (!all.length) continue;
        const i = all[Math.min(2, all.length - 1)][1];
        const want = a.ctx.tokens.palette[k].match(/[0-9a-f]{2}/gi).map((h) => parseInt(h, 16));
        if (Math.max(...want) - Math.min(...want) < 25) continue; // grey has no hue
        a.flyTo(i, 0);
        const shot = () => {
          for (let q = 0; q < 16; q++) window.__lantern.step(33);
          Object.assign(g.canvas, { width: src.width, height: src.height });
          window.__lantern.step(17);
          g.drawImage(src, 0, 0);
          const s = src.width / src.clientWidth;
          const p = a.project(i);
          const R = Math.round(Math.min(p.r, 160) * 0.45 * s);
          return g.getImageData(Math.round(p.x * s) - R, Math.round(p.y * s) - R, 2 * R + 1, 2 * R + 1).data;
        };
        const d = shot();
        const at = a.pages.slot(i, 4); // TINT
        const tint = a.pages.data.slice(at, at + 3);
        a.pages.data.fill(tint.reduce((t, v) => t + v, 0) / 3, at, at + 3);
        const grey = shot();
        a.pages.data.set(tint, at);
        const px = [];
        for (let q = 0; q < d.length; q += 4) px.push({ c: [d[q], d[q + 1], d[q + 2]], by: Math.max(...[0, 1, 2].map((k) => Math.abs(d[q + k] - grey[q + k]))) });
        px.sort((x, y) => y.by - x.by);
        const own = px.filter((x) => x.by > 0.4 * px[0].by).map((x) => x.c);
        own.sort((x, y) => strong(y) - strong(x));
        const top = own.slice(Math.ceil(own.length * 0.02), Math.ceil(own.length / 3) + 1); // the third with the most colour
        const seen = [0, 1, 2].map((c) => top.reduce((t, x) => t + x[c], 0) / top.length);
        if (px[0].by < 20) out.push(999); // painting it grey changes nothing: this isn't measuring the page
        out.push(Math.round(((hueOf(seen) - hueOf(want) + 540) % 360) - 180));
      }
      return out;
    });
    check(`${id} ${mode}: hues match the legend`, off.length > 5 && off.every((x) => Math.abs(x) <= 12), off.join());
    await page.context().close();
  }
}

/** Every style, preset and page count: 140 pictures. */
async function matrix() {
  for (const size of [1, 3, 15, 1500]) {
    const page = await open(GRAPHS[size]);
    for (const id of [...STAGED, "flat"]) {
      await choose(page, id);
      for (const q of ["low", "medium", "high", "ultra", "extreme"]) {
        await page.locator(`input[name=graph-quality][value=${q}]`).check();
        await page.waitForFunction((q) => ((d) => d.quality === q && d.state === "ready")(document.querySelector(".graph-canvas").dataset), q, { timeout: 20000 });
        await page.waitForTimeout(250);
        const d = await stage(page).evaluate((e) => ({ ...e.dataset }));
        check(`${id} at ${q}, ${size} pages`, d.style === id && Number(d.nodes) === GRAPHS[size].nodes.filter((n) => n.type !== "source-summary").length && (await lit(page)) > 3 && page.errors.length === 0, page.errors.join(" | "));
        page.errors.length = 0;
      }
    }
    await page.context().close();
  }
}

/** The rebuilt styles with 10,000 pages, the timeline, and reduced motion. */
async function stagedMore() {
  for (const id of STAGED) {
    const big = await open(GRAPHS[10000], { info: { graph_style: id, quality: "extreme" } });
    await big.waitForTimeout(500);
    const d = await stage(big).evaluate((e) => ({ ...e.dataset }));
    check(`${id}: 10,000 pages open`, d.style === id && (await lit(big)) > 200 && big.errors.length === 0, `${JSON.stringify(d)} ${big.errors.join(" | ")}`);
    await big.context().close();

    const page = await open(GRAPHS[15], { info: { graph_style: id, quality: "extreme" } });
    await page.getByRole("button", { name: "Timeline", exact: true }).click();
    const seen = () => page.evaluate(() => window.__lanternGraph.adapter.world.pos.length && Number(document.querySelector(".graph-canvas").dataset.nodes));
    const all = await seen();
    await page.getByRole("slider", { name: "Day" }).fill("0");
    const first = await seen();
    await page.getByRole("button", { name: "Play" }).click();
    let now = first;
    for (let k = 0; k < 80 && now !== all; k++) {
      await page.waitForTimeout(100);
      now = await seen();
    }
    check(`${id}: the timeline grows from the first page to all`, first === 1 && now === all, `${first} to ${now} of ${all}`);
    await page.getByRole("button", { name: "Close timeline" }).click();
    await page.getByRole("button", { name: "Graph style", exact: true }).click();
    await page.getByLabel("Reduce motion").check();
    await page.waitForTimeout(2600);
    check(`${id}: reduce motion lets the loop sleep`, !(await page.evaluate(() => window.__lanternGraph.awake())));
    const picture = () => page.locator(".graph-canvas canvas").screenshot();
    const one = await picture();
    await page.waitForTimeout(1000);
    check(`${id}: two pictures a second apart are the same`, one.equals(await picture()));
    check(`${id}: and still draws`, (await lit(page)) > 200);
    await page.getByLabel("Reduce motion").uncheck();
    await page.locator("input[name=graph-quality][value=low]").check();
    await page.waitForFunction(() => ((d) => d.quality === "low" && d.state === "ready")(document.querySelector(".graph-canvas").dataset), null, { timeout: 20000 });
    await page.waitForTimeout(3500);
    check(`${id}: at Low it's still moving after a rest`, await page.evaluate(() => window.__lanternGraph.awake()));
    check(`${id}: no errors on the way`, page.errors.length === 0, page.errors.join(" | "));
    await page.context().close();
  }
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

async function bench() {
  const page = await open(GRAPHS[1], { info: { path: null, graph_bench: true, graph_style: "lantern", quality: "low" } });
  await page.getByRole("button", { name: "Copy results" }).waitFor({ timeout: 40000 });
  const cells = await page.locator(".graph-bench-results tbody td").allInnerTexts();
  check("bench: one row, with a GPU time and a frame gap", cells.length === 6 && Number(cells[2]) > 0 && Number(cells[3]) > 0, cells.join(" | "));
  check("bench: no errors", page.errors.length === 0, page.errors.join(" | "));
  await page.context().close();
}

/** The brain and the constellations (Phase 11) on invented vaults: hiding pages moves none of the others, hidden stars
 *  can't be picked, the forming shot is shown once, and any key ends it. */
async function shapes() {
  const demo = (id, quality, pages, more = {}) => open(GRAPHS[1], { info: { graph_style: id, quality, path: null, demo: pages }, ...more });
  const places = (page) => page.evaluate(() => {
    const { adapter: a, data } = window.__lanternGraph;
    return { at: Object.fromEntries(data.nodes.map((n, i) => [n.id, [0, 1, 2].map((k) => +a.world.home[3 * i + k].toFixed(3)).join()])), ...a.facts() };
  });
  const toggle = async (page) => {
    const before = (await places(page)).at;
    await page.getByRole("button", { name: "Show summaries", exact: true }).click();
    await page.waitForFunction((n) => { const e = window.__lanternGraph; return document.querySelector(".graph-canvas").dataset.state === "ready" && e.data.nodes.length !== n && e.adapter?.world.n === e.data.nodes.length; }, Object.keys(before).length, { timeout: 20000 });
  };
  for (const id of STAGED.filter((s) => s === "neural" || s === "constellation")) {
    for (const noWebgpu of [false, true]) for (const q of ["low", "medium", "high", "ultra", "extreme"]) {
      const page = await demo(id, q, "400,12", { noWebgpu });
      const name = `${id} at ${q}, ${noWebgpu ? "WebGL2" : "WebGPU"}`;
      const was = await places(page);
      if (id === "constellation") {
        const wrong = await page.evaluate(() => {
          const { adapter: a, data } = window.__lanternGraph;
          const v = a.camera.position.clone();
          return a.ghosts.length === 0 ? "no hidden stars, so none" : a.ghosts.filter((_, k) => {
            const s = a.spots.subarray(3 * (data.nodes.length + k));
            v.set(s[0], s[1], s[2]).project(a.camera);
            const [x, y] = [((v.x + 1) / 2) * a.size.w, ((1 - v.y) / 2) * a.size.h];
            const hit = a.pick(x, y);
            if (hit === null) return false;
            const p = a.project(hit);
            return Math.hypot(p.x - x, p.y - y) > Math.max(14, p.r * 1.7); // it may only find a real page close by
          }).length;
        });
        check(`${name}: hidden stars can't be picked`, wrong === 0, `${wrong} can`);
      }
      await toggle(page);
      const now = await places(page);
      const moved = Object.keys(was.at).filter((k) => was.at[k] !== now.at[k]).length;
      check(`${name}: summaries on, every page stays`, moved === 0 && Object.keys(now.at).length > Object.keys(was.at).length && was.shape === now.shape && was.figures === now.figures && (await lit(page)) > 100 && !page.errors.some(unasked), `${moved} moved; ${page.errors.join(" | ")}`);
      await page.context().close();
    }
  }
  if (STAGED.includes("constellation")) {
    const page = await demo("constellation", "low", "3600,400");
    const [real, chinese, invented] = (await places(page)).figures.split("/").map(Number);
    const rows = await page.locator(".graph-legend li").allInnerTexts();
    const marked = rows.filter((r) => / · invented$/.test(r)).length;
    check("400 clusters: the legend marks the invented figures, and only those", rows.length === 400 && invented > 50 && marked === invented && real + chinese > 200, `${marked} of ${invented}`);
    await page.context().close();
  }
  if (!STAGED.includes("neural")) return;
  for (const [pages, shape] of [["199,7", "cells"], ["200,7", "brain"]]) {
    const page = await demo("neural", "low", pages);
    const { shape: is } = await places(page);
    check(`${pages.split(",")[0]} pages are ${shape}`, is === shape && page.errors.length === 0, `${is} ${page.errors.join(" | ")}`);
    await page.context().close();
  }
  // Only one of 250 pages isn't hidden, and nothing links to anything.
  const alone = { ...GRAPHS[1], links: [], nodes: Array.from({ length: 250 }, (_, i) => ({ ...GRAPHS[1].nodes[0], id: `p${i}`, title: `Page ${i}`, type: i ? "source-summary" : "topic", links_in: 0, links_out: 0 })) };
  for (const q of ["low", "extreme"]) {
    const page = await open({ ...alone, clusters: [{ ...alone.clusters[0], size: 250 }] }, { info: { graph_style: "neural", quality: q } });
    const { shape: is } = await places(page);
    check(`one visible page of 250 without links at ${q} is still a brain`, is === "brain" && (await lit(page)) > 100 && !page.errors.some(unasked), `${is} ${page.errors.join(" | ")}`);
    await page.context().close();
  }
  const state = (page) => page.evaluate(() => { const { rig, form, world } = window.__lanternGraph.adapter; return { flying: rig.flying, form: form.value, off: Math.max(...world.home.map((v, i) => Math.abs(v - world.pos[i]))) }; });
  const page = await demo("neural", "ultra", "400,12");
  const first = await state(page);
  await page.locator(".graph-canvas").focus();
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(400);
  const after = await state(page);
  check("the brain forms from loose cells, and a key ends that", first.flying === "opening" && first.form < 1 && first.off > 10 && after.flying !== "opening" && after.form === 1 && after.off < 5, JSON.stringify([first, after]));
  await choose(page, "flat");
  // Given up while the brain is being worked out.
  await page.locator("input[name=graph-style][value=neural]").check();
  await page.waitForTimeout(150);
  await choose(page, "flat");
  await choose(page, "neural");
  const again = await state(page);
  check("it forms once a run", again.flying !== "opening" && again.form === 1, JSON.stringify(again));
  await page.context().close();
  const up = await demo("neural", "high", "400,12");
  const none = await state(up);
  await up.getByRole("button", { name: "Graph style", exact: true }).click();
  await up.locator("input[name=graph-quality][value=ultra]").check();
  await up.waitForFunction(() => document.querySelector(".graph-canvas").dataset.graphQuality === "ultra", null, { timeout: 20000 });
  const now = await state(up);
  check("going up to a preset with a forming shot shows it", none.form === 1 && now.flying === "opening" && now.form < 1, JSON.stringify([none, now]));
  await up.context().close();
  const still = await demo("neural", "ultra", "400,12", { appearance: { reduceMotion: true } });
  const calm = await state(still);
  check("reduce motion skips the forming shot", calm.flying !== "opening" && calm.form === 1 && calm.off < 5, JSON.stringify(calm));
  await still.context().close();
}

const t0 = Date.now();
const jobs = { shapes, bench, gpu: () => presets(false), gl: () => presets(true), matrix, moving, switches: () => switches(), switchesMany: () => switches("400,12"), switchesDay: () => switches("400,12", { mode: "light" }), hue, stagedMore, features, narrow, fallback, flagsAndEmpty, themes, s1: () => everyStyle(1), s3: () => everyStyle(3), s15: () => everyStyle(15), s1500: () => everyStyle(1500) };
const only = arg("--only", Object.keys(jobs));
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
await close();
console.log(failures ? `${failures} failed` : `all passed in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
process.exit(failures ? 1 : 0);
