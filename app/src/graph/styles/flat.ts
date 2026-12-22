// Flat map: plain dots and lines on Canvas 2D. No 3D graphics and no motion of its own, so it's both the calmest view
// and what the graph falls back to when 3D can't start (E4). Its pages can be grabbed and thrown, and it pans smoothly.
import { FEATURES } from "../features";
import { World, type Feel } from "../physics";
import { Smooth } from "../rig";
import type { Quality, StyleAdapter, StyleContext, StyleStats, Tokens, ViewState } from "../types";

const PICK_PX = 14;
const FEEL: Feel = { homeHz: 0.55, homeDamping: 0.5, linkHz: 0.8, drag: 0.2, gap: 0.3, most: 220, flat: true };

export class FlatStyle implements StyleAdapter {
  readonly animated = false;
  private el = document.createElement("canvas");
  private g: CanvasRenderingContext2D | null = null;
  private ctx!: StyleContext;
  private world!: World;
  private w = 1;
  private h = 1;
  private dpr = 1;
  private ratio = 1;
  /** The layout point in the middle of the canvas, and pixels per layout unit; it glides to `goal`. */
  private at = { x: 0, y: 0, k: 1 };
  private goal = { x: 0, y: 0, k: 1 };
  private home = { x: 0, y: 0, k: 1 };
  private glide = [new Smooth(0), new Smooth(0), new Smooth(0)];
  private rate = 14;
  private hold = { dx: 0, dy: 0 };

  async mount(container: HTMLElement, ctx: StyleContext) {
    this.ctx = ctx;
    this.g = this.el.getContext("2d");
    if (!this.g) throw new Error("Canvas 2D isn't available");
    this.el.setAttribute("aria-hidden", "true");
    const home = await ctx.layout(2);
    const radius = Float32Array.from(ctx.data.nodes, (n) => 1 + 0.4 * Math.sqrt(n.links_in));
    this.world = new World({ home, radius, mass: radius, pairs: ctx.data.pairs }, FEEL, { ...FEATURES[ctx.quality], field: false });
    this.world.shown = ctx.state.shownNodes;
    container.appendChild(this.el);
    this.resize(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight), devicePixelRatio);
    this.goHome(0);
  }

  private clamp(k: number) {
    return Math.min(Math.max(k, this.home.k / 4), Math.max(this.home.k * 40, 8));
  }

  setState(state: ViewState) {
    if (state.shownNodes !== this.ctx.state.shownNodes) this.world.wake();
    this.ctx.state = state;
    this.world.shown = state.shownNodes;
  }

  setTokens(tokens: Tokens) {
    this.ctx.tokens = tokens;
  }

  setQuality(q: Quality) {
    this.ctx.quality = q;
    this.resize(this.w, this.h, this.dpr);
  }

  private radius(i: number) {
    const zoom = Math.min(2.2, Math.max(0.75, Math.sqrt(this.at.k / this.home.k)));
    return (3 + 1.6 * Math.sqrt(this.ctx.data.nodes[i].links_in)) * zoom;
  }

  private get pos() {
    return this.world.pos;
  }

  update(dt: number) {
    const g = this.g!;
    if (this.ctx.state.reducedMotion) this.world.still();
    else this.world.step(dt);
    const [x, y, k] = this.glide;
    const s = this.ctx.state.reducedMotion ? 10 : dt;
    const zoom = Math.exp(k.to(Math.log(this.goal.k), this.rate, s));
    this.at = { x: x.to(this.goal.x, this.rate, s), y: y.to(this.goal.y, this.rate, s), k: zoom };
    const { data, tokens: t, state } = this.ctx;
    const X = (i: number) => (this.pos[3 * i] - this.at.x) * this.at.k + this.w / 2;
    const Y = (i: number) => (this.pos[3 * i + 1] - this.at.y) * this.at.k + this.h / 2;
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
    this.ratio = Math.min(dpr, Math.sqrt((FEATURES[this.ctx.quality].canvas * 1e6) / (w * h)));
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
      x: (this.pos[3 * i] - this.at.x) * this.at.k + this.w / 2,
      y: (this.pos[3 * i + 1] - this.at.y) * this.at.k + this.h / 2,
      r: this.radius(i),
    };
  }

  private moveTo(to: { x: number; y: number; k: number }, ms: number) {
    this.goal = to;
    this.rate = ms > 500 ? 6 : 14;
    if (ms > 0) return;
    this.at = { ...to };
    [to.x, to.y, Math.log(to.k)].forEach((v, i) => {
      this.glide[i].x = v;
      this.glide[i].v = 0;
    });
  }

  flyTo(i: number, ms: number) {
    this.moveTo({ x: this.pos[3 * i], y: this.pos[3 * i + 1], k: Math.max(this.goal.k, this.clamp(this.home.k * 2)) }, ms);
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

  zoomBy(factor: number) {
    this.zoomAt(factor, this.w / 2, this.h / 2);
  }

  /** The layout point under the pointer stays put. */
  zoomAt(factor: number, px: number, py: number) {
    const [dx, dy] = [px - this.w / 2, py - this.h / 2];
    const k = this.clamp(this.goal.k / factor);
    const by = 1 / this.goal.k - 1 / k;
    this.moveTo({ k, x: this.goal.x + dx * by, y: this.goal.y + dy * by }, 1);
  }

  turn(dx: number, dy: number) {
    this.moveTo({ ...this.goal, x: this.goal.x + (dx * this.w) / this.goal.k, y: this.goal.y + (dy * this.h) / this.goal.k }, 1);
  }

  dragBy(dx: number, dy: number) {
    this.moveTo({ ...this.goal, x: this.goal.x - dx / this.at.k, y: this.goal.y - dy / this.at.k }, 1);
    this.rate = 30; // close behind the hand
  }

  grab(i: number, x: number, y: number) {
    const p = this.project(i);
    this.hold = { dx: p.x - x, dy: p.y - y };
    this.world.grab(i);
  }

  drag(x: number, y: number) {
    this.world.drag((x + this.hold.dx - this.w / 2) / this.at.k + this.at.x, (y + this.hold.dy - this.h / 2) / this.at.k + this.at.y, 0);
  }

  release(vx: number, vy: number) {
    this.world.release(vx / this.at.k, vy / this.at.k);
  }

  push(i: number, dx: number, dy: number) {
    this.world.push(i, (dx * 0.5 * this.h) / this.at.k, (dy * 0.5 * this.h) / this.at.k, 0);
  }

  settled() {
    return this.world.settled;
  }

  moving() {
    const { at, goal } = this;
    return !this.world.settled || Math.hypot(at.x - goal.x, at.y - goal.y) * at.k > 0.1 || Math.abs(Math.log(at.k / goal.k)) > 1e-3;
  }

  getStats(): StyleStats {
    return { drawCalls: 0, triangles: 0, points: this.ctx.state.shownNodes, lines: this.ctx.state.shownLinks, geometries: 0, textures: 0, programs: 0 };
  }

  canvas() {
    return this.el;
  }

  dispose() {
    this.el.remove();
  }
}
