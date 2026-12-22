// The shared layer (docs/plans/phase-8.md step 3): data, input, search, view state, labels, the render loop with
// idle sleep (P5), and test hooks. Styles only draw.
import "./page.css";
import { countContexts } from "./common/contexts";
import { availableSizes, layout, layoutTimes, loadGraph, prepare, type Size } from "./common/data";
import { applyMode, readTokens } from "./common/tokens";
import type { Data, Mode, Quality, StyleAdapter, StyleContext, Tokens, ViewState } from "./common/types";
import { setupBench } from "./bench";
import { record } from "./record";
import { STYLES } from "./styles";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const stage = $<HTMLElement>("stage");
const labelsBox = $<HTMLElement>("labels");
const hud = $<HTMLPreElement>("hudbox");
const info = $<HTMLElement>("info");
const status = $<HTMLElement>("status");

// Token sets for both modes, read once; dark-only styles always get the dark set.
applyMode("dark");
const darkTokens = readTokens();
applyMode("light");
const lightTokens = readTokens();

const params = new URLSearchParams(location.search);
let mode: Mode = params.get("mode") === "light" ? "light" : "dark";
let quality = (params.get("quality") as Quality) || "high";
let size: Size = (params.get("size") as Size) || "medium";
let styleId = params.get("style") || STYLES[0].id;
const state: ViewState = {
  hover: null,
  selected: null,
  focus: new Set(),
  colourMode: "cluster",
  mode,
  reducedMotion: params.has("reduced") || matchMedia("(prefers-reduced-motion: reduce)").matches,
};

let data: Data | null = null;
let adapter: StyleAdapter | null = null;
let raf = 0;
let last = performance.now();
let lastInput = performance.now();
let frames = 0;
let fpsEma = 0;
let keepAwake = false; // the bench and the recorder hold the loop awake
let frameHook: ((now: number, cpuMs: number) => void) | null = null;
let switchSeq = 0;
let lastLayoutKey: string | null = null;

const tokensFor = (a: StyleAdapter): Tokens => (a.darkOnly || mode === "dark" ? darkTokens : lightTokens);

function ctx(a: StyleAdapter): StyleContext {
  return {
    data: data!,
    tokens: { ...tokensFor(a) },
    state: { ...state, mode: a.darkOnly ? "dark" : mode },
    quality,
    layout: (dims) => {
      lastLayoutKey = `${size}-${dims}`;
      return layout(data!, size, dims);
    },
  };
}

async function loadData() {
  status.textContent = `Loading ${size}…`;
  data = prepare(await loadGraph(size));
  const list = $<HTMLDataListElement>("titles");
  list.replaceChildren(...data.graph.nodes.map((n) => Object.assign(document.createElement("option"), { value: n.title })));
}

async function setStyle(id: string) {
  const seq = ++switchSeq;
  const def = STYLES.find((s) => s.id === id) ?? STYLES[0];
  styleId = def.id;
  $<HTMLSelectElement>("style").value = styleId;
  adapter?.dispose();
  adapter = null;
  lastLayoutKey = null;
  const a = def.make();
  status.textContent = `Building ${def.name}…`;
  await a.mount(stage, ctx(a));
  if (seq !== switchSeq) {
    a.dispose();
    return;
  }
  adapter = a;
  sizeToStage();
  pushState();
  status.textContent = a.darkOnly && mode === "light" ? `${a.name} is dark-only` : "";
  wake();
}

async function setSize(s: Size) {
  const seq = ++switchSeq;
  size = s;
  $<HTMLSelectElement>("size").value = s;
  state.hover = state.selected = null;
  lastLayoutKey = null;
  await loadData();
  if (seq !== switchSeq) return;
  if (adapter) {
    status.textContent = `Building ${adapter.name}…`;
    await adapter.setData(ctx(adapter));
    if (seq !== switchSeq) return;
    pushState();
    status.textContent = "";
  }
  wake();
}

function setQuality(q: Quality) {
  quality = q;
  $<HTMLSelectElement>("quality").value = q;
  adapter?.setQuality(q);
  wake();
}

function setMode(m: Mode) {
  mode = m;
  $<HTMLSelectElement>("mode").value = m;
  applyMode(m);
  if (adapter) {
    adapter.setTokens({ ...tokensFor(adapter) });
    status.textContent = adapter.darkOnly && m === "light" ? `${adapter.name} is dark-only` : "";
  }
  pushState();
}

function setReducedMotion(on: boolean) {
  state.reducedMotion = on;
  $<HTMLInputElement>("motion").checked = on;
  pushState();
}

function pushState() {
  const centre = state.hover ?? state.selected;
  state.focus = new Set(centre === null || !data ? [] : [centre, ...data.neighbours[centre]]);
  state.mode = mode;
  if (adapter) adapter.setState({ ...state, mode: adapter.darkOnly ? "dark" : mode, focus: state.focus });
  showInfo();
  wake();
}

function select(i: number | null, fly = true) {
  state.selected = i;
  pushState();
  if (i !== null && fly) adapter?.flyTo(i, state.reducedMotion ? 0 : 1200);
}

function showInfo() {
  if (state.selected === null || !data) return info.replaceChildren();
  const n = data.graph.nodes[state.selected];
  const cluster = data.graph.clusters[n.cluster]?.name ?? n.cluster;
  const h = Object.assign(document.createElement("h3"), { textContent: n.title });
  const p = Object.assign(document.createElement("p"), {
    textContent: `${n.type} · ${n.group} · cluster ${cluster} · ${n.links_in} in, ${n.links_out} out · created ${n.created}`,
  });
  info.replaceChildren(h, p);
}

// Labels: the open note, the pointed-at note and its nearest neighbours (semantic zoom is Phase 9's).
const pool: HTMLElement[] = [];
function drawLabels() {
  if (!adapter || !data) return;
  const want: [number, string][] = [];
  if (state.selected !== null) want.push([state.selected, "label main"]);
  if (state.hover !== null && state.hover !== state.selected) want.push([state.hover, "label main"]);
  const centre = state.hover ?? state.selected;
  if (centre !== null) for (const j of data.neighbours[centre].slice(0, 12)) want.push([j, "label"]);
  while (pool.length < want.length) pool.push(labelsBox.appendChild(document.createElement("div")));
  const top = stage.getBoundingClientRect().top;
  const taken: [number, number][] = []; // label anchors already used: a label too close to one is skipped
  pool.forEach((el, k) => {
    const w = want[k];
    const p = w && adapter!.project(w[0]);
    if (!w || !p || taken.some(([x, y]) => Math.abs(x - p.x) < 110 && Math.abs(y - p.y) < 18)) {
      return void (el.style.display = "none");
    }
    taken.push([p.x, p.y]);
    el.style.display = "";
    el.className = w[1];
    el.textContent = data!.graph.nodes[w[0]].title;
    el.style.left = `${p.x}px`;
    el.style.top = `${p.y + top}px`;
  });
}

function drawHud(dt: number) {
  if (!$<HTMLInputElement>("hud").checked || !adapter) return void (hud.textContent = "");
  fpsEma = fpsEma ? fpsEma * 0.92 + (1000 / Math.max(1, dt)) * 0.08 : 1000 / Math.max(1, dt);
  if (frames % 10) return;
  const s = adapter.getStats();
  const lay = Object.entries(layoutTimes).map(([k, v]) => `${k} ${v.toFixed(0)}ms`).join(", ");
  hud.textContent =
    `${fpsEma.toFixed(0)} fps · ${s.drawCalls} draws · ${(s.triangles / 1000).toFixed(0)}k tris · ${s.points} pts\n` +
    `${s.programs} programs · ${s.geometries} geometries · ${s.textures} textures · ${countContexts()} contexts\n` +
    `layout: ${lay || "none"}`;
}

function frame(now: number) {
  raf = 0;
  if (document.hidden || !adapter) return;
  const rawDt = now - last;
  const dt = Math.min(Math.max(rawDt, 0), 100);
  last = now;
  const c0 = performance.now();
  adapter.update(dt / 1000, now / 1000);
  const cpu = performance.now() - c0;
  frames++;
  frameHook?.(now, cpu);
  drawLabels();
  drawHud(rawDt);
  const still = (state.reducedMotion || !adapter.animated) && now - lastInput > 2000 && !adapter.moving();
  if (still && !keepAwake) return; // idle sleep (P5): nothing moves and nothing was touched for 2 s
  if (!raf) raf = requestAnimationFrame(frame); // the frame hook may have called wake() already
}

function wake() {
  lastInput = performance.now();
  if (!raf) {
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
}

function sizeToStage() {
  adapter?.resize(stage.clientWidth, stage.clientHeight, devicePixelRatio);
  wake();
}

// Input: picking on pointer move (once per frame at most), select on click, wake on anything.
let pendingPick: [number, number] | null = null;
stage.addEventListener("pointermove", (e) => {
  const r = stage.getBoundingClientRect();
  if (!pendingPick) requestAnimationFrame(() => {
    if (!pendingPick || !adapter) return;
    const hit = adapter.pick(pendingPick[0], pendingPick[1]);
    pendingPick = null;
    if (hit !== state.hover) {
      state.hover = hit;
      pushState();
    }
  });
  pendingPick = [e.clientX - r.left, e.clientY - r.top];
  wake();
});
stage.addEventListener("pointerleave", () => {
  pendingPick = null;
  if (state.hover !== null) {
    state.hover = null;
    pushState();
  }
});
let down: [number, number] | null = null;
stage.addEventListener("pointerdown", (e) => ((down = [e.clientX, e.clientY]), wake()));
stage.addEventListener("pointerup", (e) => {
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4 || !adapter) return;
  const r = stage.getBoundingClientRect();
  select(adapter.pick(e.clientX - r.left, e.clientY - r.top));
});
stage.addEventListener("wheel", wake, { passive: true });
addEventListener("keydown", (e) => {
  wake();
  if (e.key === "Escape") select(null, false);
});
document.addEventListener("visibilitychange", () => !document.hidden && wake());
new ResizeObserver(sizeToStage).observe(stage);

$<HTMLFormElement>("search-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = $<HTMLInputElement>("search").value.trim().toLowerCase();
  if (!q || !data) return;
  const nodes = data.graph.nodes;
  const i = nodes.findIndex((n) => n.title.toLowerCase() === q);
  const j = i >= 0 ? i : nodes.findIndex((n) => n.title.toLowerCase().includes(q));
  if (j >= 0) select(j);
  else status.textContent = `No note matches “${q}”`;
});

// Controls.
const styleSel = $<HTMLSelectElement>("style");
for (const s of STYLES) styleSel.append(new Option(`${s.name}${s.darkOnly ? " (dark)" : ""}`, s.id));
const sizeSel = $<HTMLSelectElement>("size");
const counts: Record<Size, string> = { small: "150", medium: "1,500", large: "10,000" };
for (const s of availableSizes()) sizeSel.append(new Option(`${s} (${counts[s]})`, s));
styleSel.onchange = () => void setStyle(styleSel.value);
sizeSel.onchange = () => void setSize(sizeSel.value as Size);
$<HTMLSelectElement>("quality").onchange = (e) => setQuality((e.target as HTMLSelectElement).value as Quality);
$<HTMLSelectElement>("mode").onchange = (e) => setMode((e.target as HTMLSelectElement).value as Mode);
$<HTMLInputElement>("motion").onchange = (e) => setReducedMotion((e.target as HTMLInputElement).checked);
$<HTMLInputElement>("bygroup").onchange = (e) => {
  state.colourMode = (e.target as HTMLInputElement).checked ? "group" : "cluster";
  pushState();
};
$<HTMLInputElement>("hud").onchange = () => wake();

const api = {
  styles: STYLES.map((s) => s.id),
  sizes: availableSizes(),
  setStyle,
  setSize,
  setQuality,
  setMode,
  setReducedMotion,
  select,
  hover(i: number | null) {
    state.hover = i;
    pushState();
  },
  adapter: () => adapter,
  data: () => data,
  frames: () => frames,
  contexts: countContexts,
  stayAwake(on: boolean) {
    keepAwake = on;
    if (on) wake();
  },
  onFrame(hook: ((now: number, cpuMs: number) => void) | null) {
    frameHook = hook;
  },
  current: () => ({ style: styleId, size, quality, mode, reducedMotion: state.reducedMotion }),
  layoutTimes,
  lastLayoutKey: () => lastLayoutKey,
  setStatus(text: string) {
    status.textContent = text;
  },
};
export type Api = typeof api;
(window as unknown as { __proto: Api }).__proto = api;

$<HTMLButtonElement>("record").onclick = () => void record(api, status);
setupBench(api);

async function start() {
  $<HTMLSelectElement>("quality").value = quality;
  setMode(mode);
  setReducedMotion(state.reducedMotion);
  if (!availableSizes().includes(size)) size = availableSizes()[0];
  sizeSel.value = size;
  await loadData();
  await setStyle(styleId);
  document.documentElement.dataset.ready = "true";
}
start().catch((e) => {
  status.textContent = `Failed: ${e instanceof Error ? e.message : String(e)}`;
  console.error(e);
});
