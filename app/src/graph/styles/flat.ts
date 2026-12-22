// Flat map: plain dots and lines on Canvas 2D. No WebGL and no motion of its own, so it's both the calmest view and
// what the graph falls back to when 3D can't start (E4).
import type { Quality, StyleAdapter, StyleContext, StyleStats, Tokens, ViewState } from "../types";

const MAX_DPR: Record<Quality, number> = { low: 1, medium: 1.5, high: 2, ultra: 3 };
const PICK_PX = 14;

export class FlatStyle implements StyleAdapter {
  readonly animated = false;
  private el = document.createElement("canvas");
  private g: CanvasRenderingContext2D | null = null;
  private ctx!: StyleContext;
  private pos: Float32Array = new Float32Array(0);
  private w = 1;
  private h = 1;
  private dpr = 1;
  private ratio = 1;
  /** The layout point in the middle of the canvas, and pixels per layout unit. */
  private view = { x: 0, y: 0, k: 1 };
  private home = { x: 0, y: 0, k: 1 };
  private fly: { from: { x: number; y: number; k: number }; to: { x: number; y: number; k: number }; t0: number; ms: number } | null = null;
  private stop = new AbortController();

  async mount(container: HTMLElement, ctx: StyleContext) {
    this.ctx = ctx;
    this.g = this.el.getContext("2d");
    if (!this.g) throw new Error("Canvas 2D isn't available");
    this.el.setAttribute("aria-hidden", "true");
    this.pos = await ctx.layout(2);
    container.appendChild(this.el);
    this.resize(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight), devicePixelRatio);
    this.goHome(0);
    this.listen();
  }

  private listen() {
    const on = { signal: this.stop.signal };
    let last: [number, number] | null = null;
    this.el.addEventListener("pointerdown", (e) => {
      last = [e.clientX, e.clientY];
      this.fly = null;
      this.el.setPointerCapture(e.pointerId);
    }, on);
    this.el.addEventListener("pointermove", (e) => {
      if (!last) return;
      this.view.x -= (e.clientX - last[0]) / this.view.k;
      this.view.y -= (e.clientY - last[1]) / this.view.k;
      last = [e.clientX, e.clientY];
    }, on);
    for (const name of ["pointerup", "pointercancel"] as const) this.el.addEventListener(name, () => (last = null), on);
    this.el.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.fly = null;
      // Zoom towards the pointer: the layout point under it stays put.
      const [px, py] = [e.offsetX - this.w / 2, e.offsetY - this.h / 2];
      const [x, y] = [this.view.x + px / this.view.k, this.view.y + py / this.view.k];
      const k = this.clamp(this.view.k * Math.exp(-e.deltaY * 0.0015));
      this.view = { k, x: x - px / k, y: y - py / k };
    }, { ...on, passive: false });
  }

  private clamp(k: number) {
    return Math.min(Math.max(k, this.home.k / 4), Math.max(this.home.k * 40, 8));
  }

  setState(state: ViewState) {
    this.ctx.state = state;
  }

  setTokens(tokens: Tokens) {
    this.ctx.tokens = tokens;
  }

  setQuality(q: Quality) {
    this.ctx.quality = q;
    this.resize(this.w, this.h, this.dpr);
  }

  private radius(i: number) {
    const zoom = Math.min(2.2, Math.max(0.75, Math.sqrt(this.view.k / this.home.k)));
    return (3 + 1.6 * Math.sqrt(this.ctx.data.nodes[i].links_in)) * zoom;
  }

  update() {
    const g = this.g!;
    if (this.fly) {
      const s = Math.min(1, (performance.now() - this.fly.t0) / this.fly.ms);
      const e = 1 - (1 - s) ** 3;
      const mix = (a: number, b: number) => a + (b - a) * e;
      const { from, to } = this.fly;
      this.view = { x: mix(from.x, to.x), y: mix(from.y, to.y), k: from.k * (to.k / from.k) ** e };
      if (s >= 1) this.fly = null;
    }
    const { data, tokens: t, state } = this.ctx;
    const X = (i: number) => (this.pos[3 * i] - this.view.x) * this.view.k + this.w / 2;
    const Y = (i: number) => (this.pos[3 * i + 1] - this.view.y) * this.view.k + this.h / 2;
    const centre = state.hover ?? state.selected;
    const any = state.focus.size > 0;
    g.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    g.globalAlpha = 1;
    g.fillStyle = t.bg;
    g.fillRect(0, 0, this.w, this.h);

    const lines = (hot: boolean) => {
      g.beginPath();
      for (let k = 0; k < state.shownLinks; k++) {
        const [a, b] = [data.pairs[2 * k], data.pairs[2 * k + 1]];
        if ((a === centre || b === centre) !== hot) continue;
        g.moveTo(X(a), Y(a));
        g.lineTo(X(b), Y(b));
      }
      g.stroke();
    };
    g.lineWidth = 1;
    g.strokeStyle = t.link;
    g.globalAlpha = t.linkAlpha * (any ? 0.35 : 1);
    lines(false);
    if (centre !== null) {
      g.lineWidth = 1.75;
      g.strokeStyle = t.accent;
      g.globalAlpha = 1;
      lines(true);
    }

    const pal = state.colourMode === "group" ? t.groups : t.palette;
    const of = state.colourMode === "group" ? data.groupOf : data.clusterOf;
    for (let i = 0; i < state.shownNodes; i++) {
      const main = i === state.selected || i === state.hover;
      g.globalAlpha = any && !state.focus.has(i) && !main ? 0.25 : 1;
      g.fillStyle = main ? t.selected : pal[((of[i] % 8) + 8) % 8];
      g.beginPath();
      g.arc(X(i), Y(i), this.radius(i) * (main ? 1.4 : 1), 0, 2 * Math.PI);
      g.fill();
      if (main) {
        g.lineWidth = 2;
        g.strokeStyle = t.accent;
        g.stroke();
      }
    }
  }

  resize(w: number, h: number, dpr: number) {
    [this.w, this.h, this.dpr] = [w, h, dpr];
    this.ratio = Math.min(dpr, MAX_DPR[this.ctx.quality]);
    this.el.width = Math.round(w * this.ratio);
    this.el.height = Math.round(h * this.ratio);
    this.el.style.width = `${w}px`;
    this.el.style.height = `${h}px`;
  }

  pick(x: number, y: number) {
    let best: number | null = null;
    let bestD = Infinity;
    for (let i = 0; i < this.ctx.state.shownNodes; i++) {
      const p = this.project(i);
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestD && d <= Math.max(PICK_PX, this.radius(i))) [best, bestD] = [i, d];
    }
    return best;
  }

  project(i: number) {
    return {
      x: (this.pos[3 * i] - this.view.x) * this.view.k + this.w / 2,
      y: (this.pos[3 * i + 1] - this.view.y) * this.view.k + this.h / 2,
      r: this.radius(i),
    };
  }

  private moveTo(to: { x: number; y: number; k: number }, ms: number) {
    this.fly = ms > 0 ? { from: { ...this.view }, to, t0: performance.now(), ms } : null;
    if (ms <= 0) this.view = to;
  }

  flyTo(i: number, ms: number) {
    this.moveTo({ x: this.pos[3 * i], y: this.pos[3 * i + 1], k: Math.max(this.view.k, this.clamp(this.home.k * 2)) }, ms);
  }

  goHome(ms: number) {
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < this.pos.length; i += 3) {
      [x0, x1] = [Math.min(x0, this.pos[i]), Math.max(x1, this.pos[i])];
      [y0, y1] = [Math.min(y0, this.pos[i + 1]), Math.max(y1, this.pos[i + 1])];
    }
    const k = Math.min(this.w / (x1 - x0 + 60), this.h / (y1 - y0 + 60), 6);
    this.home = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, k };
    this.moveTo({ ...this.home }, ms);
  }

  zoomBy(factor: number, ms: number) {
    const from = this.fly?.to ?? this.view;
    this.moveTo({ ...from, k: this.clamp(from.k / factor) }, ms);
  }

  turn(dx: number, dy: number) {
    this.moveTo({ ...this.view, x: this.view.x + (dx * this.w) / this.view.k, y: this.view.y + (dy * this.h) / this.view.k }, 0);
  }

  moving() {
    return this.fly !== null;
  }

  getStats(): StyleStats {
    return { drawCalls: 0, triangles: 0, points: this.ctx.state.shownNodes, lines: this.ctx.state.shownLinks, geometries: 0, textures: 0, programs: 0 };
  }

  canvas() {
    return this.el;
  }

  dispose() {
    this.stop.abort();
    this.el.remove();
  }
}
