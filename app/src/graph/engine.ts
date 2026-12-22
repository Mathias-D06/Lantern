// Everything the styles share at run time: one render loop with idle sleep, input, picking, labels, the keyboard,
// the timeline's cut, the quality governor and the fall back to 2D. No React, and no style is named here.
import { effectiveReduceMotion, getAppearance, shownMode, THEME_EVENT } from "../theme";
import { logLine } from "../vault";
import { shownAt } from "./data";
import { Governor } from "./governor";
import { layout } from "./layout";
import { FALLBACK_STYLE, styleInfo, type StyleInfo } from "./registry";
import { readTokens } from "./tokens";
import { QUALITIES, type Data, type Quality, type StyleAdapter, type ViewState } from "./types";

const SLEEP_MS = 2000; // nothing moves and nothing was touched for this long: stop drawing
const CALM_MS = 20_000; // no input for this long: a style that moves by itself drops to 30 fps (E10)
const FLY_MS = 1100;
const LABELS = 18;
const LABEL_TRIES = 2000; // enough to name what is in view when zoomed in on a corner of a big graph

export interface EngineEvents {
  /** A node was clicked, or Enter was pressed on it. */
  onOpen(id: string): void;
  /** The keyboard moved to this node, or off the last one. */
  onPoint(id: string | null): void;
  /** Frames are too slow at this preset; `to` is the next one down. */
  onSlow(from: Quality, to: Quality): void;
  /** 3D couldn't be drawn, so the 2D fallback is showing. */
  onFallback(): void;
  onStats(text: string): void;
}

/** How this screen paces frames when nothing is drawn, measured once per run before the first style starts. */
let refresh: Promise<number[]> | null = null;
function measureRefresh(): Promise<number[]> {
  refresh ??= new Promise((resolve) => {
    const gaps: number[] = [];
    let last = 0;
    const step = (now: number) => {
      if (last) gaps.push(now - last);
      last = now;
      if (gaps.length < 10) requestAnimationFrame(step);
      else resolve(gaps);
    };
    requestAnimationFrame(step);
    setTimeout(() => {
      if (!gaps.length) refresh = null; // a hidden window gets no frames: measure again with the next style
      resolve(gaps);
    }, 400);
  });
  return refresh;
}

export class GraphEngine {
  private data: Data | null = null;
  private byLinks: number[] = [];
  private info: StyleInfo;
  private adapter: StyleAdapter | null = null;
  private building: StyleAdapter | null = null;
  private seq = 0; // the newest build; an older one finishing late is thrown away
  private fallback = false;
  private lostAt = -Infinity;
  private quality: Quality = "high";
  private slowLimit: number | null = null;
  private governor = new Governor();
  private state: ViewState = {
    hover: null, selected: null, focus: new Set(), colourMode: "cluster", mode: "dark", reducedMotion: false,
    shownNodes: 0, shownLinks: 0,
  };
  private selectedId: string | null = null;
  private homed = true; // the camera hasn't been moved, so a new window shape may frame the graph again
  private day: string | null = null;
  private raf = 0;
  private last = 0;
  private lastInput = 0;
  private stats = { on: false, frames: 0, since: 0 };
  private pool: HTMLElement[] = [];
  private size: [number, number] = [0, 0];
  private stop = new AbortController();
  private stopLost = new AbortController();
  private observer: ResizeObserver | null = null;

  constructor(private stage: HTMLElement, private labels: HTMLElement, style: string, private events: EngineEvents) {
    this.info = styleInfo(style);
    this.readTheme();
    this.listen();
  }

  // --- What the view sets ---

  setData(data: Data) {
    this.data = data;
    this.byLinks = [...data.nodes.keys()].sort((a, b) => data.nodes[b].links_in - data.nodes[a].links_in || a - b);
    this.state.hover = null;
    void this.rebuild();
  }

  setStyle(id: string) {
    const info = styleInfo(id);
    if (info === this.info && !this.fallback) return;
    this.info = info;
    this.fallback = false; // choosing a style is also "try 3D again"
    void this.rebuild();
  }

  /** `slowLimit`: the median frame gap in ms above which onSlow fires; null never fires it. */
  setQuality(quality: Quality, slowLimit: number | null) {
    if (slowLimit !== this.slowLimit) this.governor.reset();
    this.slowLimit = slowLimit;
    if (quality === this.quality) return;
    this.quality = quality;
    this.stage.dataset.quality = quality;
    this.governor.reset();
    this.adapter?.setQuality(quality);
    this.wake();
  }

  setColourMode(mode: ViewState["colourMode"]) {
    this.state.colourMode = mode;
    this.push();
  }

  /** The open page: the camera flies to it. */
  select(id: string | null) {
    this.selectedId = id;
    if (id !== null) this.state.hover = null; // the keyboard's place moves on to the page just opened
    this.push();
    if (this.state.selected !== null) this.fly(this.state.selected, this.ms(FLY_MS));
  }

  /** The timeline: only what existed by the end of `day`; null shows everything. */
  setDay(day: string | null) {
    this.day = day;
    const before = this.state.selected;
    this.push();
    // The open page was still to come on that day; now it's there to fly to.
    if (day === null && before === null && this.state.selected !== null) this.fly(this.state.selected, this.ms(FLY_MS));
  }

  setStats(on: boolean) {
    this.stats = { on, frames: 0, since: performance.now() };
    if (!on) this.events.onStats("");
    this.wake();
  }

  private fly(i: number, ms: number) {
    this.homed = false;
    this.adapter?.flyTo(i, ms);
  }

  zoom(factor: number) {
    this.homed = false;
    this.adapter?.zoomBy(factor, this.ms(220));
    this.wake();
  }

  home() {
    this.homed = true;
    this.adapter?.goHome(this.ms(700));
    this.wake();
  }

  /** A key pressed while the map has focus. True when it was used. */
  key(key: string): boolean {
    const a = this.adapter;
    if (!a) return false;
    const turns: Record<string, [number, number]> = {
      ArrowLeft: [-0.06, 0], ArrowRight: [0.06, 0], ArrowUp: [0, -0.05], ArrowDown: [0, 0.05],
    };
    if (turns[key]) {
      this.homed = false;
      a.turn(...turns[key]);
    }
    else if (key === "+" || key === "=") this.zoom(0.75);
    else if (key === "-") this.zoom(1 / 0.75);
    else if (key === "0") this.home();
    else if (key.toLowerCase() === "n") this.walk(1);
    else if (key.toLowerCase() === "p") this.walk(-1);
    else if (key === "Enter" && this.state.hover !== null) this.events.onOpen(this.data!.nodes[this.state.hover].id);
    else if (key === "Escape" && this.state.hover !== null) {
      this.point(null);
      this.events.onPoint(null);
    }
    else return false;
    this.wake();
    return true;
  }

  /** The next or previous page linked to the open one, or by number of links when none is open. */
  private walk(step: 1 | -1) {
    const { selected, hover, shownNodes } = this.state;
    const linked = selected === null ? [] : this.data!.neighbours[selected].filter((i) => i < shownNodes);
    const list = linked.length ? linked : this.byLinks.filter((i) => i < shownNodes);
    if (!list.length) return;
    const at = hover === null ? -1 : list.indexOf(hover);
    const next = list[at === -1 ? (step === 1 ? 0 : list.length - 1) : (at + step + list.length) % list.length];
    this.point(next);
    const p = this.adapter!.project(next);
    const inView = p && p.x > 0 && p.y > 0 && p.x < this.size[0] && p.y < this.size[1];
    if (!inView) this.fly(next, this.ms(FLY_MS));
    this.events.onPoint(this.data!.nodes[next].id);
  }

  // --- Building a style ---

  private async rebuild() {
    const seq = ++this.seq;
    this.stage.dataset.state = "building";
    const gaps = await measureRefresh(); // also lets every setting of this turn land first, so they share one build
    if (seq !== this.seq) return;
    this.governor.setRefresh(gaps);
    this.drop();
    if (!this.data?.nodes.length) {
      this.stage.dataset.state = "empty";
      this.drawLabels();
      return;
    }
    const data = this.data;
    const info = this.fallback ? styleInfo(FALLBACK_STYLE) : this.info;
    const a = (this.building = info.make());
    const settled = async (dims: 2 | 3) => {
      const p = await layout(data, dims);
      if (seq !== this.seq) throw new Error("another style was chosen meanwhile"); // drop() has disposed this one
      return p;
    };
    this.readTheme(info);
    this.refreshState();
    try {
      await a.mount(this.stage, {
        data, tokens: readTokens(info.darkOnly), state: { ...this.state }, quality: this.quality, layout: settled,
      });
    } catch (e) {
      a.dispose();
      if (seq === this.seq) this.cantDraw(info, e);
      return;
    }
    if (seq !== this.seq) return a.dispose();
    this.building = null;
    this.adapter = a;
    a.canvas().addEventListener("webglcontextlost", (e) => this.lost(e, info), { signal: this.stopLost.signal });
    this.governor.reset();
    this.readTheme(info); // the theme may have changed during the build
    a.setTokens(readTokens(info.darkOnly));
    a.setQuality(this.quality);
    this.homed = true;
    this.resize();
    this.push();
    if (this.state.selected !== null) this.fly(this.state.selected, 0);
    Object.assign(this.stage.dataset, { state: "ready", style: info.id, quality: this.quality });
    logLine(`graph: ${info.id}, ${this.quality}, ${data.nodes.length} pages`);
  }

  private drop() {
    this.stopLost.abort(); // before dispose(), which ends the context on purpose
    this.stopLost = new AbortController();
    this.adapter?.dispose();
    this.building?.dispose(); // a slow layout must not keep its graphics context until it's done
    this.adapter = this.building = null;
  }

  private cantDraw(info: StyleInfo, error: unknown) {
    logLine(`graph: ${info.id} failed: ${error instanceof Error ? error.message : String(error)}`);
    if (this.fallback) {
      this.stage.dataset.state = "failed";
      return;
    }
    this.fallback = true;
    this.events.onFallback();
    void this.rebuild();
  }

  /** The graphics driver dropped the canvas (sleep, a driver update): once is rebuilt, twice in a minute goes 2D. */
  private lost(e: Event, info: StyleInfo) {
    e.preventDefault();
    const again = performance.now() - this.lostAt < 60_000;
    this.lostAt = performance.now();
    this.drop();
    if (again) return this.cantDraw(info, new Error("the graphics context was lost twice"));
    logLine(`graph: ${info.id} lost its graphics context, starting again`);
    void this.rebuild();
  }

  // --- State ---

  private ms(ms: number) {
    return this.state.reducedMotion ? 0 : ms;
  }

  private readTheme(info = this.info) {
    this.state.mode = info.darkOnly ? "dark" : shownMode();
    this.state.reducedMotion = effectiveReduceMotion(getAppearance());
    const t = readTokens(info.darkOnly);
    this.labels.style.setProperty("--label-fg", t.fg); // on a dark-only style's canvas, not the app's own text colour
    this.labels.style.setProperty("--label-bg", t.bg);
  }

  private refreshState() {
    const s = this.state;
    if (!this.data) return;
    const shown = shownAt(this.data, this.day);
    s.shownNodes = shown.nodes;
    s.shownLinks = shown.links;
    const i = this.selectedId === null ? undefined : this.data.index.get(this.selectedId);
    s.selected = i !== undefined && i < shown.nodes ? i : null;
    if (s.hover !== null && s.hover >= shown.nodes) s.hover = null;
    const centre = s.hover ?? s.selected;
    s.focus = new Set(centre === null ? [] : [centre, ...this.data.neighbours[centre].filter((j) => j < shown.nodes)]);
    Object.assign(this.stage.dataset, { nodes: String(shown.nodes), links: String(shown.links) });
  }

  private push() {
    this.refreshState();
    this.adapter?.setState({ ...this.state });
    this.wake();
  }

  private point(i: number | null) {
    if (i === this.state.hover) return;
    this.state.hover = i;
    this.stage.style.cursor = i === null ? "" : "pointer";
    this.push();
  }

  // --- The loop ---

  private wake = () => {
    this.lastInput = performance.now();
    if (this.raf || !this.adapter || document.hidden) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  };

  private frame = (now: number) => {
    this.raf = 0;
    const a = this.adapter;
    if (!a || document.hidden) return;
    const idle = now - this.lastInput;
    const alive = a.animated && !this.state.reducedMotion;
    const calm = alive && idle > CALM_MS && !a.moving();
    const gap = now - this.last;
    if (!(calm && gap < 30)) {
      this.last = now;
      a.update(Math.min(Math.max(gap, 0), 100) / 1000, now / 1000);
      this.drawLabels();
      this.count(now, a);
      if (!calm && this.slowLimit !== null && document.hasFocus() && this.governor.tooSlow(gap, this.slowLimit)) this.slower();
    }
    if (!alive && idle > SLEEP_MS && !a.moving()) return;
    if (!this.raf && this.adapter) this.raf = requestAnimationFrame(this.frame);
  };

  private slower() {
    const to = QUALITIES[QUALITIES.indexOf(this.quality) - 1];
    if (!to) return;
    logLine(`graph: frames too slow at ${this.quality}, now ${to}`);
    this.events.onSlow(this.quality, to);
  }

  private count(now: number, a: StyleAdapter) {
    this.stats.frames++;
    if (!this.stats.on || now - this.stats.since < 500) return;
    const s = a.getStats();
    const fps = (this.stats.frames * 1000) / (now - this.stats.since);
    this.events.onStats(
      `${fps.toFixed(0)} fps · ${this.quality} · ${s.drawCalls} draws · ${(s.triangles / 1000).toFixed(0)}k triangles · ` +
      `${s.geometries} geometries · ${s.textures} textures`,
    );
    this.stats.frames = 0;
    this.stats.since = now;
  }

  /** The open and pointed-at pages with their neighbours; otherwise the best-linked pages in view that fit, so
   *  zooming in brings up deeper ones. */
  private drawLabels() {
    const { hover, selected, shownNodes } = this.state;
    const a = this.adapter;
    let used = 0;
    if (a && this.data) {
      const main = [hover, selected].filter((i, k, all): i is number => i !== null && all.indexOf(i) === k);
      const centre = hover ?? selected;
      const rest = centre === null ? this.byLinks.slice(0, LABEL_TRIES) : this.data.neighbours[centre];
      const [w, h] = this.size;
      const taken: [number, number, number][] = []; // x, y, half width
      for (const i of [...main, ...rest]) {
        if (used >= LABELS) break;
        if (i >= shownNodes) continue;
        const p = a.project(i);
        if (!p || p.x < 0 || p.y < 0 || p.x > w || p.y > h - 24) continue;
        const title = this.data.nodes[i].title;
        const half = Math.min(title.length * 3.6 + 8, 120);
        const isMain = main.includes(i);
        if (!isMain && taken.some(([x, y, r]) => Math.abs(x - p.x) < r + half && Math.abs(y - p.y) < 22)) continue;
        taken.push([p.x, p.y, half]);
        const el = this.pool[used] ?? this.newLabel();
        used++;
        if (el.textContent !== title) el.textContent = title; // text, never HTML: titles come from the vault
        el.className = isMain ? "graph-label graph-label-main" : "graph-label";
        el.style.transform = `translate(${p.x.toFixed(1)}px, ${(p.y + Math.max(10, (p.r ?? 0) + 4)).toFixed(1)}px) translateX(-50%)`;
        el.hidden = false;
      }
    }
    for (let k = used; k < this.pool.length; k++) this.pool[k].hidden = true;
  }

  private newLabel() {
    const el = this.labels.appendChild(document.createElement("div"));
    this.pool.push(el);
    return el;
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.stage;
    this.size = [w, h];
    if (w > 0 && h > 0 && this.adapter) {
      this.adapter.resize(w, h, devicePixelRatio);
      if (this.homed) this.adapter.goHome(0);
    }
    this.wake();
  }

  // --- Input ---

  private listen() {
    const on = { signal: this.stop.signal, passive: true };
    const at = (e: PointerEvent | MouseEvent): [number, number] => {
      const r = this.stage.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    let pending: [number, number] | null = null;
    let down: [number, number] | null = null;
    this.stage.addEventListener("pointermove", (e) => {
      this.wake();
      if (e.buttons) {
        this.homed = false; // dragging the camera
        return;
      }
      if (!pending) {
        requestAnimationFrame(() => {
          if (pending && this.adapter) this.point(this.adapter.pick(...pending));
          pending = null;
        });
      }
      pending = at(e);
    }, on);
    this.stage.addEventListener("pointerleave", () => {
      pending = null;
      this.point(null);
    }, on);
    // Capture: the camera controls listen on the canvas and must not hide these.
    this.stage.addEventListener("pointerdown", (e) => {
      down = e.button === 0 ? [e.clientX, e.clientY] : null;
      this.wake();
    }, { ...on, capture: true });
    this.stage.addEventListener("pointerup", (e) => {
      if (down && this.adapter && Math.hypot(e.clientX - down[0], e.clientY - down[1]) <= 4) {
        const hit = this.adapter.pick(...at(e));
        if (hit !== null) this.events.onOpen(this.data!.nodes[hit].id);
      }
      down = null;
    }, { ...on, capture: true });
    this.stage.addEventListener("wheel", () => {
      this.homed = false;
      this.wake();
    }, { ...on, capture: true });
    document.addEventListener("visibilitychange", this.wake, on);
    window.addEventListener(THEME_EVENT, () => {
      const info = this.fallback ? styleInfo(FALLBACK_STYLE) : this.info;
      this.readTheme(info);
      this.adapter?.setTokens(readTokens(info.darkOnly));
      this.push();
    }, on);
    if (typeof ResizeObserver !== "undefined") {
      this.observer = new ResizeObserver(() => this.resize());
      this.observer.observe(this.stage);
    }
  }

  /** For the browser tests: where a page's node is on the canvas, and what's under a point. */
  where = (id: string) => this.adapter?.project(this.data?.index.get(id) ?? -1) ?? null;
  what = (x: number, y: number) => {
    const i = this.adapter?.pick(x, y) ?? null;
    return i === null ? null : this.data!.nodes[i].id;
  };
  awake = () => this.raf !== 0;

  dispose() {
    this.seq++;
    this.stop.abort();
    this.observer?.disconnect();
    cancelAnimationFrame(this.raf);
    this.drop();
    this.labels.replaceChildren();
  }
}
