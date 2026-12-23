// Everything the styles share at run time: one render loop with idle sleep, input, picking, labels, the keyboard,
// the timeline's cut, the quality governor and the fall back to 2D. No React, and no style is named here.
import { effectiveReduceMotion, getAppearance, shownMode, THEME_EVENT } from "../theme";
import { logLine } from "../vault";
import { shownAt } from "./data";
import { FEATURES } from "./features";
import { Governor } from "./governor";
import { layout } from "./layout";
import { FALLBACK_STYLE, styleInfo, type StyleInfo } from "./registry";
import type { View } from "./rig";
import type { Stage } from "./stage";
import { readTokens } from "./tokens";
import { QUALITIES, type Data, type Quality, type StyleAdapter, type ViewState } from "./types";

const SLEEP_MS = 2000; // nothing moves and nothing was touched for this long: stop drawing
const CALM_MS = 20_000; // no input for this long: a style that moves by itself drops to 30 fps (E10)
const FLY_MS = 1100;
const LABELS = 18;
const LABEL_TRIES = 2000; // enough to name what is in view when zoomed in on a corner of a big graph
const LABELS_MS = 250; // how often the choice of names is made again; their places follow every frame
const FILM_MS = 6000; // no input for this long in focus mode: the film camera starts
const PULSE_MS = 400; // at most one pulse in this time, so nothing flashes more than three times a second
const PRESS_PX = 4; // further than this, a press is a drag
const THROW_MS = 80;

export interface EngineEvents {
  /** A node was clicked, or Enter was pressed on it. */
  onOpen(id: string): void;
  /** The keyboard moved to this node, or off the last one. */
  onPoint(id: string | null): void;
  /** Frames are too slow at this preset; `to` is the next one down. */
  onSlow(from: Quality, to: Quality): void;
  /** 3D couldn't be drawn, so the 2D fallback is showing. */
  onFallback(): void;
  /** The styles run on the older graphics interface. */
  onPlain(): void;
  /** A style is being made ready (its name), or it has arrived (null). */
  onBuilding(name: string | null): void;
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
  private step_ = 0; // which of the preset's resolution steps is in use
  private lowest = new Map<string, number>(); // and the lowest one each style and preset have needed in this run
  private raised = 0;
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
  private named: { i: number; main: boolean }[] = [];
  private namedAt = -Infinity;
  private filming = false;
  private pulsedAt = -Infinity;
  private stepped: number | null = null; // the tests' own clock, once they've taken it
  private screen: Promise<Stage> | null = null;
  private saidPlain = false;
  private press: { x: number; y: number; hit: number | null; mode: "press" | "hold" | "camera"; slide: boolean; id: number } | null = null;
  private trail: [number, number, number][] = [];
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
    // Only pages were hidden or shown, and this style keeps them in place: so the camera stays.
    const view = this.data?.whole === data.whole && this.adapter?.steady && !this.homed ? this.adapter.view?.() : undefined;
    this.data = data;
    this.byLinks = [...data.nodes.keys()].sort((a, b) => data.nodes[b].links_in - data.nodes[a].links_in || a - b);
    this.state.hover = null;
    this.letGo();
    void this.rebuild(false, view); // what's on screen has other pages, so it can't stay
  }

  setStyle(id: string) {
    const info = styleInfo(id);
    if (info === this.info && !this.fallback) return;
    this.info = info;
    this.fallback = false; // choosing a style is also "try 3D again"
    this.freshStep();
    void this.rebuild(true);
  }

  /** `slowLimit`: the median frame gap in ms above which onSlow fires; null never fires it. */
  setQuality(quality: Quality, slowLimit: number | null) {
    if (slowLimit !== this.slowLimit) this.governor.reset();
    this.slowLimit = slowLimit;
    if (quality === this.quality) return;
    this.quality = quality;
    this.governor.reset();
    this.freshStep();
    if (this.adapter?.staged || this.building?.staged) return void this.rebuild(true);
    Object.assign(this.stage.dataset, { quality, graphQuality: quality });
    this.adapter?.setQuality(quality);
    this.wake();
  }

  /** A preset that's kept although it was slow starts where it ended; one chosen afresh, or another style, at its best. */
  private freshStep() {
    this.setStep(this.slowLimit === null ? this.lowest.get(`${this.info.id} ${this.quality}`) ?? 0 : 0);
    this.raised = 0;
  }

  setColourMode(mode: ViewState["colourMode"]) {
    this.state.colourMode = mode;
    this.push();
  }

  /** The open page: the camera flies to it. */
  select(id: string | null) {
    this.selectedId = id;
    if (id !== null) this.state.hover = null; // the keyboard's place moves on to the page just opened
    const before = this.state.selected;
    this.push();
    const now = this.state.selected;
    if (now === null) return;
    this.fly(now, this.ms(FLY_MS));
    if (now !== before && !this.state.reducedMotion) this.adapter?.wave?.(now);
  }

  /** The timeline: only what existed by the end of `day`; null shows everything. */
  setDay(day: string | null) {
    this.day = day;
    const before = this.state.selected;
    this.push();
    if (this.press?.mode === "hold" && this.press.hit! >= this.state.shownNodes) this.letGo(); // it doesn't exist yet on that day
    // The open page was still to come on that day; now it's there to fly to.
    if (day === null && before === null && this.state.selected !== null) this.fly(this.state.selected, this.ms(FLY_MS));
  }

  /** Focus mode: after a while without input, a style may move the camera by itself. */
  setFilm(on: boolean) {
    this.filming = on;
    this.wake();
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
  key(key: string, shift = false): boolean {
    const a = this.adapter;
    if (!a) return false;
    a.touched?.();
    if (key === "Escape" && this.press?.mode === "hold") {
      this.letGo();
      return true;
    }
    const turns: Record<string, [number, number]> = {
      ArrowLeft: [-0.06, 0], ArrowRight: [0.06, 0], ArrowUp: [0, -0.05], ArrowDown: [0, 0.05],
    };
    const open = this.state.hover ?? this.state.selected;
    if (turns[key] && shift) {
      if (open === null || this.state.reducedMotion) return true;
      a.push?.(open, Math.sign(turns[key][0]), Math.sign(turns[key][1]));
    }
    else if (turns[key]) {
      this.homed = false;
      a.turn(...turns[key]);
    }
    else if (key.toLowerCase() === "b") this.pulse(open ?? { x: this.size[0] / 2, y: this.size[1] / 2 });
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

  private pulse(at: number | { x: number; y: number }) {
    const now = this.now();
    if (this.state.reducedMotion || now - this.pulsedAt < PULSE_MS) return;
    this.pulsedAt = now;
    this.adapter?.pulse?.(at);
    this.wake();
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

  /** `keep`: the style on screen stays, and stays alive, until the new one is ready to take its place. */
  private async rebuild(keep: boolean, kept?: View) {
    const seq = ++this.seq;
    this.building?.dispose(); // a slow layout must not keep its graphics context until it's done
    this.building = null;
    if (!keep) this.drop();
    Object.assign(this.stage.dataset, { state: "building", graphReady: "" });
    const gaps = await measureRefresh(); // also lets every setting of this turn land first, so they share one build
    if (seq !== this.seq) return;
    if (gaps.length) this.governor.setRefresh(gaps);
    if (!this.data?.nodes.length) {
      this.drop();
      this.events.onBuilding(null);
      this.stage.dataset.state = "empty";
      this.drawLabels();
      return;
    }
    const data = this.data;
    const info = this.fallback ? styleInfo(FALLBACK_STYLE) : this.info;
    const a = (this.building = info.make());
    const quality = this.quality;
    this.events.onBuilding(info.name);
    const settled = async (dims: 2 | 3) => {
      const p = await layout(data, dims);
      if (seq !== this.seq) throw new Error("another style was chosen meanwhile"); // drop() has disposed this one
      return p;
    };
    this.readTheme(info);
    this.refreshState();
    try {
      await a.mount(this.stage, {
        data, tokens: readTokens(info.darkOnly), state: { ...this.state }, quality, layout: settled, stage: () => this.screenFor(info), step: this.step_,
      });
    } catch (e) {
      a.dispose();
      if (seq === this.seq) this.cantDraw(info, e);
      return;
    }
    if (seq !== this.seq) return a.dispose();
    this.building = null;
    // The same style in another preset or mode: the camera stays where it is. At home it goes home again, which may be the first time
    // this preset can show the opening.
    const homed = this.homed;
    const same = a.staged && this.adapter?.staged && this.stage.dataset.style === info.id;
    const view: View | undefined = same ? (homed ? undefined : this.adapter!.view?.()) : a.steady ? kept : undefined;
    this.letGo();
    this.drop();
    this.adapter = a;
    if (a.staged) this.holdScreen(info);
    else {
      this.closeScreen();
      a.canvas().addEventListener("webglcontextlost", (e) => {
        e.preventDefault();
        this.lost(info);
      }, { signal: this.stopLost.signal });
    }
    this.governor.reset();
    this.readTheme(info); // the theme may have changed during the build
    a.setTokens(readTokens(info.darkOnly));
    if (!a.staged) a.setQuality(this.quality);
    a.setStep?.(this.step_);
    this.homed = !view || homed;
    this.resize();
    if (view) a.setView?.(view);
    this.push();
    if (this.state.selected !== null && !view) this.fly(this.state.selected, 0);
    a.update(0, this.now() / 1000); // ready means that it has been drawn
    const facts = a.facts?.() ?? {};
    Object.assign(this.stage.dataset, {
      state: "ready", style: info.id, quality, graphQuality: quality, graphReady: info.id,
      graphShape: facts.shape ?? "", graphFigures: facts.figures ?? "",
    });
    this.events.onBuilding(null);
    logLine(`graph: ${info.id}, ${quality}, ${data.nodes.length} pages${Object.entries(facts).map(([k, v]) => `, ${k} ${v}`).join("")}`);
  }

  // --- The shared renderer: it lives across styles and presets, and goes when a style doesn't draw on it (X15) ---

  private async screenFor(info: StyleInfo): Promise<Stage> {
    this.screen ??= import("./stage").then((m) => m.Stage.start());
    try {
      const s = await this.screen;
      if (!s.webgpu && !this.saidPlain) {
        this.saidPlain = true;
        this.events.onPlain();
      }
      this.stage.dataset.graphBackend = s.webgpu ? "webgpu" : "webgl2";
      s.onLost = (why) => {
        logLine(`graph: the graphics device was lost: ${why}`);
        this.lost(info);
      };
      return s;
    } catch (e) {
      this.screen = null;
      throw e;
    }
  }

  private holdScreen(info: StyleInfo) {
    void this.screen?.then((s) => (s.onLost = (why) => {
      logLine(`graph: the graphics device was lost: ${why}`);
      this.lost(info);
    }));
  }

  private closeScreen() {
    void this.screen?.then((s) => s.dispose(), () => {});
    this.screen = null;
    delete this.stage.dataset.graphBackend;
  }

  private setStep(k: number) {
    this.step_ = k;
    this.adapter?.setStep?.(k);
    this.stage.dataset.graphScale = FEATURES[this.quality].steps[k].join("x");
  }

  private drop() {
    this.stopLost.abort(); // before dispose(), which ends the context on purpose
    this.stopLost = new AbortController();
    this.adapter?.dispose();
    this.adapter = null;
  }

  private cantDraw(info: StyleInfo, error: unknown) {
    logLine(`graph: ${info.id} failed: ${error instanceof Error ? error.message : String(error)}`);
    this.drop();
    this.closeScreen();
    this.building = null;
    if (this.fallback) {
      this.events.onBuilding(null);
      this.stage.dataset.state = "failed";
      return;
    }
    this.fallback = true;
    this.events.onFallback();
    void this.rebuild(false);
  }

  /** The graphics driver dropped the canvas (sleep, a driver update): once is rebuilt, twice in a minute goes 2D. */
  private lost(info: StyleInfo) {
    const again = performance.now() - this.lostAt < 60_000;
    this.lostAt = performance.now();
    const view = this.adapter?.view?.();
    this.letGo();
    this.drop();
    this.closeScreen();
    if (again) return this.cantDraw(info, new Error("the graphics context was lost twice"));
    logLine(`graph: ${info.id} lost its graphics context, starting again`);
    void this.rebuild(false).then(() => {
      if (view && this.adapter?.staged) this.adapter.setView?.(view);
    });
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
    this.namedAt = -Infinity;
    this.wake();
  }

  private point(i: number | null) {
    if (i === this.state.hover) return;
    this.state.hover = i;
    this.stage.style.cursor = this.press?.mode === "hold" ? "grabbing" : i === null ? "" : "pointer";
    this.push();
  }

  // --- The loop ---

  private now() {
    return this.stepped ?? performance.now();
  }

  /** For the tests: from the first call on, time moves only when it's told to, in steps of 1/60 s. */
  step = (ms: number) => {
    this.stepped ??= performance.now();
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    for (let left = ms; left > 1; left -= 1000 / 60) { // 17 ms is one frame, not two
      this.stepped += 1000 / 60;
      if (this.filming && !this.state.reducedMotion && this.stepped - this.lastInput > FILM_MS) this.adapter?.film?.();
      this.adapter?.update(1 / 60, this.stepped / 1000);
      this.drawLabels();
    }
  };

  private wake = () => {
    this.lastInput = this.now();
    if (this.raf || !this.adapter || document.hidden || this.stepped !== null) return;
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
    if (this.filming && alive && idle > FILM_MS) a.film?.();
    const gap = now - this.last;
    if (!(calm && gap < 30)) {
      this.last = now;
      a.update(Math.min(Math.max(gap, 0), 100) / 1000, now / 1000);
      this.drawLabels();
      this.count(now, a);
      if (!calm && !this.building && this.slowLimit !== null && document.hasFocus()) this.judge(gap, a, this.slowLimit);
    }
    if (!alive && idle > SLEEP_MS && !a.moving()) return;
    if (!this.raf && this.adapter) this.raf = requestAnimationFrame(this.frame);
  };

  /** Resolution goes first, one step at a time, then the preset. It comes back up on the GPU's own time only (X16). */
  private judge(gap: number, a: StyleAdapter, limit: number) {
    if (this.governor.tooSlow(gap, limit)) {
      if (!a.setStep || this.step_ >= FEATURES[this.quality].steps.length - 1) return this.slower();
      this.setStep(this.step_ + 1);
      const key = `${this.info.id} ${this.quality}`;
      this.lowest.set(key, Math.max(this.step_, this.lowest.get(key) ?? 0));
      this.governor.reset();
      logLine(`graph: frames too slow at ${this.quality}, now drawn at ${this.stage.dataset.graphScale}`);
    } else if (this.step_ > 0 && this.raised < 2 && this.governor.roomy(gap, a.gpuMs?.() ?? null, limit)) {
      this.raised++;
      this.setStep(this.step_ - 1);
      this.governor.reset();
      logLine(`graph: room to spare at ${this.quality}, now drawn at ${this.stage.dataset.graphScale}`);
    }
  }

  private slower() {
    const to = QUALITIES[QUALITIES.indexOf(this.quality) - 1];
    if (!to) return;
    logLine(`graph: frames too slow at ${this.quality}, now ${to}`);
    this.events.onSlow(this.quality, to);
  }

  private count(now: number, a: StyleAdapter) {
    this.stats.frames++;
    this.stage.dataset.graphPhysics = a.settled?.() ?? true ? "settled" : "awake";
    if (!this.stats.on || now - this.stats.since < 500) return;
    const s = a.getStats();
    const fps = (this.stats.frames * 1000) / (now - this.stats.since);
    this.events.onStats(
      `${fps.toFixed(0)} fps · ${a.gpuMs?.() ? `${a.gpuMs()!.toFixed(1)} ms GPU · ` : ""}${this.quality} · ${s.drawCalls} draws · ${(s.triangles / 1000).toFixed(0)}k triangles · ` +
      `${s.geometries} geometries · ${s.textures} textures`,
    );
    this.stats.frames = 0;
    this.stats.since = now;
  }

  /** The open and pointed-at pages with their neighbours; otherwise the best-linked pages in view that fit, so
   *  zooming in brings up deeper ones. */
  private chooseLabels(a: StyleAdapter, data: Data) {
    const { hover, selected, shownNodes } = this.state;
    this.named = [];
    let looks = 60; // a page behind another one isn't named; asking costs a little, so only this often
    {
      const main = [hover, selected].filter((i, k, all): i is number => i !== null && all.indexOf(i) === k);
      const centre = hover ?? selected;
      const rest = centre === null ? this.byLinks.slice(0, LABEL_TRIES) : data.neighbours[centre];
      const [w, h] = this.size;
      const taken: [number, number, number][] = []; // x, y, half width
      for (const i of [...main, ...rest]) {
        if (this.named.length >= LABELS) break;
        if (i >= shownNodes) continue;
        const p = a.project(i);
        if (!p || p.x < 0 || p.y < 0 || p.x > w || p.y > h - 24) continue;
        const title = data.nodes[i].title;
        const half = Math.min(title.length * 3.6 + 8, 120);
        const isMain = main.includes(i);
        if (!isMain && taken.some(([x, y, r]) => Math.abs(x - p.x) < r + half && Math.abs(y - p.y) < 22)) continue;
        if (!isMain && a.staged && looks-- > 0 && a.pick(p.x, p.y) !== i) continue;
        taken.push([p.x, p.y, half]);
        this.named.push({ i, main: isMain });
      }
      // Names of places go where the pages' names leave room.
      const rows = this.named.map(({ i }, k): [number, number, number] => [taken[k][0], this.under(a.project(i)!), taken[k][2]]);
      this.placed.clear();
      a.captions?.().forEach((p) => {
        const half = p.text.length * 3.9 + 8;
        const side = p.y.findIndex((y) => p.x > half && p.x < w - half && y > 0 && y < h - 24 && !rows.some(([rx, ry, r]) => Math.abs(rx - p.x) < r + half && Math.abs(ry - y) < 20));
        if (side < 0) return;
        rows.push([p.x, p.y[side], half]);
        this.placed.set(p.id, side);
      });
    }
  }
  /** Where a page's name stands. */
  private under(p: { y: number; r?: number }) {
    return p.y + Math.max(10, (p.r ?? 0) + 4);
  }
  private placed = new Map<number, number>(); // the places named now, and at which of their two heights

  private drawLabels() {
    const a = this.adapter;
    let used = 0;
    if (a && this.data) {
      if (this.now() - this.namedAt > LABELS_MS) {
        this.namedAt = this.now();
        this.chooseLabels(a, this.data);
      }
      for (const { i, main: isMain } of this.named) {
        const p = a.project(i);
        if (!p) continue;
        this.write(used++, this.data.nodes[i].title, isMain ? "graph-label graph-label-main" : "graph-label", p.x, this.under(p));
      }
      if (this.placed.size) for (const p of a.captions?.() ?? []) {
        const side = this.placed.get(p.id);
        if (side !== undefined) this.write(used++, p.text, "graph-label graph-label-place", p.x, p.y[side]);
      }
    }
    for (let k = used; k < this.pool.length; k++) if (!this.pool[k].hidden) this.pool[k].hidden = true;
  }

  private write(k: number, text: string, cls: string, x: number, y: number) {
    const el = this.pool[k] ?? this.newLabel();
    if (el.textContent !== text) el.textContent = text; // text, never HTML: titles come from the vault
    el.className = cls;
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translateX(-50%)`;
    el.hidden = false;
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
    this.namedAt = -Infinity;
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
    let seen: [number, number, number] | null = null; // the pointer's last place and time over the scene
    const touches = new Map<number, [number, number]>();
    this.stage.addEventListener("pointermove", (e) => {
      this.wake();
      const [x, y] = at(e);
      if (e.movementX || e.movementY) this.adapter?.touched?.();
      if (touches.has(e.pointerId) && touches.size === 2) return this.pinch(touches, e.pointerId, x, y);
      if (e.buttons) {
        seen = null;
        this.homed = false; // dragging the camera
        this.dragging(x, y, e.timeStamp);
        return;
      }
      if (seen && this.adapter?.pointer && !this.state.reducedMotion) {
        const dt = Math.max(4, e.timeStamp - seen[2]) / 1000;
        if (dt < 0.2) this.adapter.pointer(x, y, (x - seen[0]) / dt, (y - seen[1]) / dt);
      }
      seen = [x, y, e.timeStamp];
      if (!pending) {
        requestAnimationFrame(() => {
          if (pending && this.adapter) this.point(this.adapter.pick(...pending));
          pending = null;
        });
      }
      pending = at(e);
    }, on);
    this.stage.addEventListener("pointerleave", () => {
      pending = seen = null;
      this.point(null);
    }, on);
    // Capture: the camera controls listen on the canvas and must not hide these.
    this.stage.addEventListener("pointerdown", (e) => {
      const [x, y] = at(e);
      this.adapter?.touched?.();
      if (e.pointerType === "touch") touches.set(e.pointerId, [x, y]);
      if (touches.size > 1) this.letGo();
      else {
        const hit = e.button === 0 ? this.adapter?.pick(x, y) ?? null : null;
        this.press = { x, y, hit, mode: "press", slide: e.button !== 0 || e.shiftKey, id: e.pointerId };
      }
      // Styles with camera controls of their own capture the pointer themselves.
      if (this.adapter?.dragBy) this.stage.setPointerCapture?.(e.pointerId);
      this.wake();
    }, { ...on, capture: true });
    this.stage.addEventListener("pointerup", (e) => {
      touches.delete(e.pointerId);
      const p = this.press;
      if (!p) return;
      const [x, y] = at(e);
      if (p.mode === "hold") return this.letGo(this.speed(e.timeStamp));
      this.press = null;
      if (e.button !== 0 || !this.adapter || Math.hypot(x - p.x, y - p.y) > PRESS_PX) return;
      const hit = this.adapter.pick(x, y) ?? p.hit; // a page that drifted off in the meantime was still the one pressed
      if (hit !== null) this.events.onOpen(this.data!.nodes[hit].id);
    }, { ...on, capture: true });
    const stopped = (e: PointerEvent) => {
      touches.delete(e.pointerId);
      if (this.press?.id === e.pointerId) this.letGo();
    };
    this.stage.addEventListener("pointercancel", stopped, on);
    this.stage.addEventListener("lostpointercapture", (e) => e.target === this.stage && stopped(e), on);
    window.addEventListener("blur", () => this.letGo(), on);
    window.addEventListener("keydown", (e) => {
      this.adapter?.touched?.();
      if (e.key !== "Escape" || this.press?.mode !== "hold") return;
      e.stopPropagation(); // let go first; focus mode and the open page can wait for the next Esc
      this.letGo();
    }, { signal: this.stop.signal, capture: true });
    this.stage.addEventListener("dblclick", (e) => {
      const [x, y] = at(e);
      if (this.adapter && this.adapter.pick(x, y) === null) this.pulse({ x, y });
    }, on);
    this.stage.addEventListener("contextmenu", (e) => this.adapter?.dragBy && e.preventDefault(), { signal: this.stop.signal });
    this.stage.addEventListener("wheel", (e) => {
      this.homed = false;
      this.adapter?.touched?.();
      if (this.adapter?.zoomAt) {
        e.preventDefault();
        this.adapter.zoomAt(Math.exp(Math.max(-120, Math.min(120, e.deltaY)) * 0.0015), ...at(e));
      }
      this.wake();
    }, { signal: this.stop.signal, passive: false, capture: true });
    document.addEventListener("visibilitychange", this.wake, on);
    window.addEventListener(THEME_EVENT, () => {
      const info = this.fallback ? styleInfo(FALLBACK_STYLE) : this.info;
      const before = this.state.mode;
      this.readTheme(info);
      if (this.adapter?.staged && this.state.mode !== before) return void this.rebuild(true); // night and day are two scenes
      this.adapter?.setTokens(readTokens(info.darkOnly));
      this.push();
    }, on);
    if (typeof ResizeObserver !== "undefined") {
      this.observer = new ResizeObserver(() => this.resize());
      this.observer.observe(this.stage);
    }
  }

  /** A press that has become a drag: of the page it began on, or of the camera. */
  private dragging(x: number, y: number, t: number) {
    const p = this.press;
    const a = this.adapter;
    if (!p || !a) return;
    if (p.mode === "press") {
      if (Math.hypot(x - p.x, y - p.y) <= PRESS_PX) return;
      const page = p.hit !== null && !!a.grab && !this.state.reducedMotion;
      p.mode = page ? "hold" : "camera";
      if (page) {
        a.grab!(p.hit!, p.x, p.y);
        this.stage.style.cursor = "grabbing";
        this.trail = [];
      }
    }
    if (p.mode === "hold") {
      a.drag?.(x, y);
      this.trail.push([t, x, y]);
      while (this.trail.length > 2 && t - this.trail[0][0] > THROW_MS) this.trail.shift();
    } else a.dragBy?.(x - p.x, y - p.y, p.slide);
    [p.x, p.y] = [x, y];
  }

  /** The pointer's speed over its last moments, in px a second; none if it had stopped. */
  private speed(t: number): [number, number] {
    const [a, b] = [this.trail[0], this.trail.at(-1)];
    if (!a || !b || a === b || t - b[0] > THROW_MS) return [0, 0];
    const dt = Math.max(8, b[0] - a[0]) / 1000;
    return [(b[1] - a[1]) / dt, (b[2] - a[2]) / dt];
  }

  private letGo(v: [number, number] = [0, 0]) {
    if (this.press?.mode === "hold") {
      this.adapter?.release?.(...v);
      this.stage.style.cursor = "";
      this.wake();
    }
    this.press = null;
  }

  /** Two fingers: closer, further and sideways. */
  private pinch(touches: Map<number, [number, number]>, id: number, x: number, y: number) {
    const other = [...touches].find(([k]) => k !== id)![1];
    const was = touches.get(id)!;
    const [before, now] = [Math.hypot(was[0] - other[0], was[1] - other[1]), Math.hypot(x - other[0], y - other[1])];
    this.homed = false;
    this.adapter?.zoomAt?.(before / Math.max(1, now), (x + other[0]) / 2, (y + other[1]) / 2);
    this.adapter?.dragBy?.((x - was[0]) / 2, (y - was[1]) / 2, true);
    touches.set(id, [x, y]);
  }

  /** For the browser tests: where a page's node is on the canvas, and what's under a point. */
  where = (id: string) => {
    const i = this.data?.index.get(id);
    return i === undefined ? null : this.adapter?.project(i) ?? null;
  };
  what = (x: number, y: number) => {
    const i = this.adapter?.pick(x, y) ?? null;
    return i === null ? null : this.data!.nodes[i].id;
  };
  awake = () => this.raf !== 0;
  gpuMs = () => this.adapter?.gpuMs?.() ?? null;

  dispose() {
    this.seq++;
    this.stop.abort();
    this.observer?.disconnect();
    cancelAnimationFrame(this.raf);
    this.building?.dispose();
    this.building = null;
    this.drop();
    this.closeScreen();
    this.labels.replaceChildren();
  }
}
