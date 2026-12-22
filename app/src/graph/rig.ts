// The camera (docs/plans/phase-10.md, "Camera and image"): it circles a target, has mass, and flies along curves.
// Whatever takes over, input or the next flight, starts from the speed it already has, so nothing jumps.
// No three.js in here.

export interface View {
  target: [number, number, number];
  dist: number;
  /** Round the vertical axis, and down from it. */
  theta: number;
  phi: number;
}
type Kind = "flight" | "opening" | "film";
type V3 = [number, number, number];

/** A critically damped spring towards a goal, solved exactly, so it's stable at any frame rate. */
export class Smooth {
  v = 0;
  constructor(public x: number) {}
  to(goal: number, rate: number, dt: number) {
    const off = this.x - goal;
    const j = this.v + rate * off;
    const e = Math.exp(-rate * dt);
    this.x = goal + (off + j * dt) * e;
    this.v = (this.v - j * rate * dt) * e;
    return this.x;
  }
}

const wrap = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

export class Rig {
  /** How fast it follows: high is light and quick, low is heavy. */
  rate = 18;
  near = 4;
  far = 1e5;
  phi: [number, number] = [0.05, Math.PI - 0.05];
  /** It never goes further round than this, either way. */
  round = Infinity;
  /** The camera never goes below this height. */
  floor = -Infinity;
  /** Nor below this land: its height at (x, z). */
  ground: ((x: number, z: number) => number) | null = null;
  /** A flat chart: turning pans instead. */
  flat = false;
  /** Height over width of the view at distance 1: 2 tan(fov / 2). */
  tall = 2 * Math.tan((25 * Math.PI) / 180);

  private s = [0, 0, 0, 100, 0, Math.PI / 2].map((v) => new Smooth(v)); // target, log distance, theta, phi
  private goal = [0, 0, 0, Math.log(100), 0, Math.PI / 2];
  private flight: { kind: Kind; from: number[]; v: number[]; to: number[]; time: number; age: number; rise: number; swing: number; follow?: () => V3 } | null = null;

  constructor() {
    this.s[3].x = Math.log(100);
  }

  get view(): View {
    const [x, y, z, d, theta, phi] = this.s.map((s) => s.x);
    return { target: [x, y, z], dist: Math.exp(d), theta, phi };
  }
  get dist() {
    return Math.exp(this.s[3].x);
  }
  get target(): V3 {
    return [this.s[0].x, this.s[1].x, this.s[2].x];
  }
  position(): V3 {
    const { target: t, dist, theta, phi } = this.view;
    return [t[0] + dist * Math.sin(phi) * Math.sin(theta), t[1] + dist * Math.cos(phi), t[2] + dist * Math.sin(phi) * Math.cos(theta)];
  }
  get flying(): Kind | null {
    return this.flight?.kind ?? null;
  }
  moving() {
    return this.flight !== null || this.s.some((s, i) => Math.abs(s.v) > 2e-4 * (i < 3 ? this.dist : 1) || Math.abs(s.x - this.goal[i]) > 2e-4 * (i < 3 ? this.dist : 1));
  }

  private limit(g: number[]) {
    g[3] = Math.min(Math.max(g[3], Math.log(this.near)), Math.log(this.far));
    g[4] = Math.min(Math.max(g[4], -this.round), this.round);
    g[5] = Math.min(Math.max(g[5], this.phi[0]), this.phi[1]);
    const d = Math.exp(g[3]);
    if (Number.isFinite(this.floor)) {
      g[1] = Math.max(g[1], this.floor);
      if (g[1] + d * Math.cos(g[5]) < this.floor) g[5] = Math.acos(Math.min(1, (this.floor - g[1]) / d));
    }
    // Hills change under the camera as it's lifted, so it's lifted in two goes.
    for (let k = 0; this.ground && k < 2; k++) {
      const need = this.ground(g[0] + d * Math.sin(g[5]) * Math.sin(g[4]), g[2] + d * Math.sin(g[5]) * Math.cos(g[4]));
      if (g[1] + d * Math.cos(g[5]) < need) g[5] = Math.acos(Math.min(1, (need - g[1]) / d));
    }
    return g;
  }

  private numbers(v: View) {
    const theta = this.s[4].x + wrap(v.theta - this.s[4].x); // the short way round
    return this.limit([...v.target, Math.log(v.dist), theta, v.phi]);
  }

  /** There at once: the first frame, Reduce motion, a new window shape. */
  jump(v: View) {
    this.flight = null;
    this.goal = this.numbers(v);
    this.s.forEach((s, i) => {
      s.x = this.goal[i];
      s.v = 0;
    });
  }

  /** Flies there along a curve. `ms` left out: by distance, 0.9 to 2.2 s. `follow` keeps a moving target in sight. */
  fly(v: View, opts: { ms?: number; kind?: Kind; follow?: () => V3; curve?: number } = {}) {
    const to = this.numbers(v);
    const from = this.s.map((s) => s.x);
    const { dist } = this;
    const across = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) / Math.min(dist, v.dist);
    const far = across + Math.abs(to[3] - from[3]) + Math.abs(to[4] - from[4]) + Math.abs(to[5] - from[5]);
    const ms = opts.ms ?? Math.min(2200, 900 + 260 * far);
    if (ms <= 0) return this.jump(v);
    const curve = (opts.curve ?? 1) * Math.min(1, across / 3);
    this.flight = {
      kind: opts.kind ?? "flight", from, v: this.s.map((s) => s.v), to, time: ms / 1000, age: 0, follow: opts.follow,
      rise: 0.28 * curve, // backs off on the way, as a crane shot does
      swing: this.flat ? 0 : 0.22 * curve * (to[4] >= from[4] ? 1 : -1),
    };
    this.goal = [...to];
  }

  /** Input takes over: an opening shot is skipped to its end, anything else stops where its own speed carries it. */
  take() {
    if (!this.flight) return;
    if (this.flight.kind !== "opening") this.goal = this.limit(this.s.map((s) => s.x + s.v / this.rate));
    this.flight = null;
  }

  turn(dTheta: number, dPhi: number) {
    this.take();
    this.goal[4] += dTheta;
    this.goal[5] += dPhi;
    this.limit(this.goal);
  }

  /** Slides the target across the view, by fractions of the view's height. */
  pan(dx: number, dy: number) {
    this.take();
    const span = this.tall * Math.exp(this.goal[3]);
    const [st, ct, sp, cp] = [Math.sin(this.goal[4]), Math.cos(this.goal[4]), Math.sin(this.goal[5]), Math.cos(this.goal[5])];
    this.goal[0] += span * (dx * ct - dy * cp * st);
    this.goal[1] += span * dy * sp;
    this.goal[2] += span * (-dx * st - dy * cp * ct);
    this.limit(this.goal);
  }

  /** Closer (factor < 1) or further, keeping `at` (a place in the world) under the pointer. */
  zoom(factor: number, at?: V3) {
    this.take();
    const before = this.goal[3];
    this.goal[3] += Math.log(factor);
    this.limit(this.goal);
    const real = Math.exp(this.goal[3] - before);
    if (at) for (let a = 0; a < 3; a++) this.goal[a] = at[a] + (this.goal[a] - at[a]) * real;
    this.limit(this.goal);
  }

  step(dt: number) {
    const f = this.flight;
    if (!f) {
      this.s.forEach((s, i) => s.to(this.goal[i], this.rate, dt));
      this.keepAbove();
      return;
    }
    f.age += dt;
    const T = f.time;
    const s = Math.min(1, f.age / T);
    const end = f.follow?.();
    if (end && end.every(Number.isFinite)) for (let a = 0; a < 3; a++) f.to[a] = this.goal[a] = end[a];
    // From here at this speed, to there at rest, with no kick at either end.
    const h = s * s * s * (s * (6 * s - 15) + 10);
    const h1 = s - s * s * s * (6 - s * (8 - 3 * s));
    const dh = 30 * s * s * (s - 1) * (s - 1);
    const dh1 = 1 - s * s * (18 - s * (32 - 15 * s));
    const b = 16 * s * s * (1 - s) * (1 - s);
    const db = 32 * s * (1 - s) * (1 - 2 * s);
    this.s.forEach((q, i) => {
      const curve = i === 3 ? f.rise : i === 4 ? f.swing : i === 5 ? -0.3 * f.rise : 0;
      const by = f.to[i] - f.from[i];
      q.x = f.from[i] + by * h + f.v[i] * T * h1 + curve * b;
      q.v = (by * dh + curve * db) / T + f.v[i] * dh1;
    });
    this.keepAbove();
    if (s >= 1) {
      this.goal = this.s.map((q) => q.x);
      this.flight = null;
    }
  }

  private keepAbove() {
    if (!Number.isFinite(this.floor) && !this.ground) return;
    const g = this.limit(this.s.map((q) => q.x));
    this.s.forEach((q, i) => {
      if (i !== 3 && q.x !== g[i]) q.x = g[i];
    });
  }
}
