// The solver for pages and the cords between them (docs/plans/phase-10.md, "Physics"). Fixed steps split into small
// sub-steps with one solve each (Macklin and others, "Small Steps in Physics Simulation", 2019; written from the idea).
// No three.js, no DOM and no style in here: a style passes its numbers in as a Feel.
import type { Features } from "./features";

export const STEP = 1 / 60;
const MOST_STEPS = 2; // caught up per frame; a longer frame just loses the rest
const REST_S = 0.5;
const MANY = 3000; // above this many pages, sub-steps fall to 2 and only pages near the camera bump into each other
export const CORD_POINTS = 24;

/** The wind (or current) at a place, written into out. */
export type Field = (x: number, y: number, z: number, t: number, out: Float64Array) => void;

export interface Feel {
  /** The spring home: swings per second for a page of mass 1, and its damping (1 = no swing). */
  homeHz: number;
  homeDamping: number;
  /** The spring that keeps a link at the length it has at home. */
  linkHz: number;
  /** How quickly a page takes on the wind's speed, per second. */
  drag: number;
  /** Room kept between two pages, in units. */
  gap: number;
  /** Speed limit for a thrown page. */
  most: number;
  /** Pages never go below this. */
  floor?: number;
  /** Nor below the land. */
  ground?: (x: number, z: number) => number;
  /** Nor nearer to the middle than this. */
  core?: number;
  /** Everything stays at z = 0. */
  flat?: boolean;
  /** Pages hang like pendulums: swings per second, damping, and radians of lean per unit of speed they're dragged at. */
  tilt?: { hz: number; damping: number; lean: number };
  /** A cord's length as a multiple of the distance it spans, its weight and its drag. */
  cord?: { slack: number; gravity: number; drag: number };
  field?: Field;
  /** Moving homes (orbits): writes page i's home at time t. */
  home?: (i: number, t: number, out: Float64Array) => void;
}

export interface Bodies {
  home: Float32Array;
  radius: Float32Array;
  mass: Float32Array;
  pairs: Uint32Array;
  /** Where cords are tied, this far below a page's middle along its own axis. */
  tie?: Float32Array;
}

interface Gust {
  o: [number, number, number];
  d: [number, number, number] | null; // along a ray; null = a ring growing from o
  v: [number, number, number];
  reach: number;
  age: number;
  power: number;
}

/** How far a cord of this length sags in the middle when it spans d. */
export const sagOf = (length: number, d: number) => d * Math.sqrt(Math.max(0, 0.375 * (length / Math.max(d, 1e-6) - 1)));

/** Moves places apart until no two pages touch, keeping axes with weight 0 as they are. Same input, same result. */
export function separate(at: Float32Array, radius: Float32Array, gap: number, axes: readonly [number, number, number]) {
  const n = radius.length;
  const grid = new Grid(n);
  const pairs: number[] = [];
  for (let round = 0; round < 60; round++) {
    pairs.length = 0;
    grid.pairs(at, radius, gap, n, null, pairs);
    let moved = false;
    for (let k = 0; k < pairs.length; k += 2) {
      const [i, j] = [pairs[k], pairs[k + 1]];
      const need = radius[i] + radius[j] + gap;
      const d = [0, 1, 2].map((a) => at[3 * j + a] - at[3 * i + a]);
      const all = Math.hypot(...d);
      if (all >= need - 1e-3) continue;
      // Along the axes that may move, far enough that the whole distance is right.
      const fixed = Math.hypot(...d.map((v, a) => (axes[a] ? 0 : v)));
      const free = Math.hypot(...d.map((v, a) => v * axes[a]));
      const want = Math.sqrt(Math.max(0, need * need - fixed * fixed)) + 1e-3;
      const push = (want - free) / 2;
      const turn = i * 2.39996 + j; // exactly on top of each other: any fixed direction will do
      const dir = free > 1e-4 ? d.map((v, a) => (v * axes[a]) / free) : [axes[0] ? Math.cos(turn) : 0, axes[0] ? 0 : 1, axes[2] ? Math.sin(turn) : 0];
      const unit = Math.hypot(...dir) || 1;
      for (let a = 0; a < 3; a++) {
        at[3 * i + a] -= (dir[a] / unit) * push;
        at[3 * j + a] += (dir[a] / unit) * push;
      }
      moved = true;
    }
    if (!moved) return;
  }
}

/** A hashed grid that lists pages close enough to touch soon. */
class Grid {
  private head: Int32Array;
  private next: Int32Array;
  private cell: Int32Array;
  private mask: number;
  constructor(n: number) {
    const size = 2 ** Math.ceil(Math.log2(Math.max(16, 2 * n)));
    this.mask = size - 1;
    this.head = new Int32Array(size);
    this.next = new Int32Array(n);
    this.cell = new Int32Array(3 * n);
  }
  private slot(x: number, y: number, z: number) {
    return (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & this.mask;
  }
  pairs(at: ArrayLike<number>, radius: Float32Array, room: number, n: number, near: { x: number; y: number; z: number; r: number } | null, out: number[]) {
    let most = 0;
    for (let i = 0; i < n; i++) most = Math.max(most, radius[i]);
    const size = 2 * most + room || 1;
    const { head, next, cell } = this;
    head.fill(-1);
    for (let i = 0; i < n; i++) {
      const [x, y, z] = [at[3 * i], at[3 * i + 1], at[3 * i + 2]];
      if (near && (x - near.x) ** 2 + (y - near.y) ** 2 + (z - near.z) ** 2 > near.r * near.r) continue;
      const cx = (cell[3 * i] = Math.floor(x / size));
      const cy = (cell[3 * i + 1] = Math.floor(y / size));
      const cz = (cell[3 * i + 2] = Math.floor(z / size));
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
        for (let j = head[this.slot(cx + a, cy + b, cz + c)]; j !== -1; j = next[j]) {
          if (cell[3 * j] !== cx + a || cell[3 * j + 1] !== cy + b || cell[3 * j + 2] !== cz + c) continue;
          const need = radius[i] + radius[j] + room;
          if ((at[3 * j] - x) ** 2 + (at[3 * j + 1] - y) ** 2 + (at[3 * j + 2] - z) ** 2 < need * need) out.push(j, i);
        }
      }
      const s = this.slot(cx, cy, cz);
      next[i] = head[s];
      head[s] = i;
    }
  }
}

export class World {
  /** What's drawn: between the last two steps, so 90 and 165 Hz screens move smoothly. */
  readonly pos: Float32Array;
  /** Lean of each page as (x, z) radians, when the feel has a tilt. */
  readonly tilt: Float32Array;
  /** Simulated cords: CORD_POINTS places per slot, and the pair each slot holds (-1 = empty). */
  readonly cords: Float32Array;
  readonly cordPair: Int32Array;
  settled = false;
  time = 0;
  /** How many pages exist so far (the timeline). */
  shown: number;
  readonly n: number;

  private x: Float64Array;
  private was: Float64Array;
  private v: Float64Array;
  readonly home: Float64Array;
  private homeV: Float64Array;
  private wind: Float64Array;
  private lean: Float64Array;
  private leanWas: Float64Array;
  private leanV: Float64Array;
  private rest: Float32Array; // each link's length at home
  private cx: Float64Array;
  private cWas: Float64Array;
  private cv: Float64Array;
  private cordLength: Float64Array;
  private grid: Grid;
  private touching: number[] = [];
  private gusts: Gust[] = [];
  private held = -1;
  private hand = [0, 0, 0];
  private left = 0;
  private calm = 0;
  private bound: number;
  private near: { x: number; y: number; z: number; r: number } | null = null;
  private subs: number;
  private tmp = new Float64Array(3);
  private rising = new Map<number, { from: [number, number, number]; age: number; time: number }>();

  constructor(private b: Bodies, private feel: Feel, private f: Pick<Features, "substeps" | "collisions" | "field" | "cordPoints">) {
    const n = (this.n = this.shown = b.radius.length);
    this.home = Float64Array.from(b.home);
    if (feel.home) for (let i = 0; i < n; i++) this.homeOf(i, 0);
    this.x = Float64Array.from(this.home);
    this.was = Float64Array.from(this.home);
    this.pos = Float32Array.from(this.home);
    this.v = new Float64Array(3 * n);
    this.homeV = new Float64Array(3 * n);
    this.wind = new Float64Array(3 * n);
    this.tilt = new Float32Array(2 * n);
    this.lean = new Float64Array(2 * n);
    this.leanWas = new Float64Array(2 * n);
    this.leanV = new Float64Array(2 * n);
    this.grid = new Grid(n);
    this.subs = n > MANY ? 2 : f.substeps[n > 150 ? 1 : 0];
    let far = 50;
    for (let i = 0; i < this.home.length; i++) far = Math.max(far, Math.abs(this.home[i]));
    this.bound = 6 * far;
    this.rest = new Float32Array(b.pairs.length / 2);
    for (let k = 0; k < this.rest.length; k++) this.rest[k] = this.span(this.home, k);
    const slots = feel.cord && n <= MANY ? Math.min(this.rest.length, Math.floor(f.cordPoints / CORD_POINTS)) : 0;
    this.cordPair = new Int32Array(slots).fill(-1);
    this.cords = new Float32Array(slots * CORD_POINTS * 3);
    this.cx = new Float64Array(this.cords.length);
    this.cWas = new Float64Array(this.cords.length);
    this.cv = new Float64Array(this.cords.length);
    this.cordLength = new Float64Array(slots);
  }

  private homeOf(i: number, t: number) {
    this.feel.home!(i, t, this.tmp);
    this.home.set(this.tmp, 3 * i);
  }

  private span(at: Float64Array, k: number) {
    const [a, b] = [3 * this.b.pairs[2 * k], 3 * this.b.pairs[2 * k + 1]];
    return Math.hypot(at[a] - at[b], at[a + 1] - at[b + 1], at[a + 2] - at[b + 2]);
  }

  /** Something happened: a resting world moves again. */
  wake() {
    this.settled = false;
    this.calm = 0;
  }

  // --- What the pointer and the view do ---

  grab(i: number) {
    this.held = i;
    this.rising.delete(i);
    for (let a = 0; a < 3; a++) this.hand[a] = this.x[3 * i + a];
    this.wake();
  }
  drag(x: number, y: number, z: number) {
    this.hand[0] = x;
    this.hand[1] = Math.max(y, this.feel.floor ?? -Infinity);
    this.hand[2] = this.feel.flat ? 0 : z;
    this.wake();
  }
  release(vx = 0, vy = 0, vz = 0) {
    if (this.held < 0) return;
    const fast = Math.hypot(vx, vy, vz);
    const s = fast > this.feel.most ? this.feel.most / fast : 1;
    this.v.set([vx * s, vy * s, this.feel.flat ? 0 : vz * s], 3 * this.held);
    this.held = -1;
    this.wake();
  }
  get holding() {
    return this.held;
  }

  /** A shove: page i gets this much speed. */
  push(i: number, vx: number, vy: number, vz: number) {
    this.v[3 * i] += vx;
    this.v[3 * i + 1] += vy;
    if (!this.feel.flat) this.v[3 * i + 2] += vz;
    this.wake();
  }

  /** Air moved along a line of sight, as the pointer's breeze. */
  breeze(o: [number, number, number], d: [number, number, number], v: [number, number, number], reach: number) {
    const last = this.gusts.at(-1);
    if (last?.d && last.age < 0.05) Object.assign(last, { o, d, v, reach }); // one per few frames is plenty
    else this.gusts.push({ o, d, v, reach, age: 0, power: 1 });
    if (this.gusts.length > 12) this.gusts.shift();
    this.wake();
  }

  /** A ring of air growing from a point. */
  pulse(o: [number, number, number], power: number, reach: number) {
    this.gusts.push({ o, d: null, v: [0, 0, 0], reach, age: 0, power });
    this.wake();
  }

  /** Page i starts at `from` and comes home over `time` seconds. */
  rise(i: number, from: [number, number, number], time: number) {
    this.rising.set(i, { from, age: 0, time });
    this.x.set(from, 3 * i);
    this.was.set(from, 3 * i);
    this.pos.set(from, 3 * i);
    this.v.fill(0, 3 * i, 3 * i + 3);
    this.wake();
  }

  /** On very big graphs, only pages in this ball bump into each other. */
  look(x: number, y: number, z: number, r: number) {
    this.near = this.n > MANY ? { x, y, z, r } : null;
  }

  /** Everything at home and still: what Reduce motion shows. */
  still() {
    this.rising.clear();
    this.gusts.length = 0;
    this.held = -1;
    this.x.set(this.home);
    this.was.set(this.home);
    this.pos.set(this.home);
    for (const a of [this.v, this.lean, this.leanWas, this.leanV, this.tilt]) a.fill(0);
    for (let s = 0; s < this.cordPair.length; s++) if (this.cordPair[s] >= 0) this.hang(s);
    this.settled = true;
  }

  // --- Time ---

  /** Moves the world on by dt seconds of real time. */
  step(dt: number) {
    if (this.settled) return;
    this.left = Math.min(this.left + (Number.isFinite(dt) ? Math.max(0, dt) : 0), MOST_STEPS * STEP + 1e-9);
    while (this.left >= STEP) {
      this.left -= STEP;
      this.fixed();
    }
    const k = this.left / STEP;
    const mix = (out: Float32Array, a: Float64Array, b: Float64Array, n: number) => {
      for (let i = 0; i < n; i++) out[i] = a[i] + (b[i] - a[i]) * k;
    };
    mix(this.pos, this.was, this.x, 3 * this.n);
    mix(this.tilt, this.leanWas, this.lean, 2 * this.n);
    mix(this.cords, this.cWas, this.cx, this.cords.length);
  }

  private blow(x: number, y: number, z: number, out: Float64Array) {
    if (this.f.field && this.feel.field) this.feel.field(x, y, z, this.time, out);
    else out.fill(0);
    for (const g of this.gusts) {
      let [dx, dy, dz] = [x - g.o[0], y - g.o[1], z - g.o[2]];
      if (g.d) {
        const along = dx * g.d[0] + dy * g.d[1] + dz * g.d[2];
        if (along < 0) continue;
        dx -= along * g.d[0];
        dy -= along * g.d[1];
        dz -= along * g.d[2];
        const w = Math.exp(-(dx * dx + dy * dy + dz * dz) / (g.reach * g.reach) - 5 * g.age);
        for (let a = 0; a < 3; a++) out[a] += g.v[a] * w;
      } else {
        const d = Math.hypot(dx, dy, dz) + 1e-6;
        const front = g.reach * Math.min(1, g.age / 0.8);
        const w = (g.power * Math.exp(-(((d - front) / (0.25 * g.reach)) ** 2)) * Math.max(0, 1 - g.age)) / d;
        out[0] += dx * w;
        out[1] += dy * w;
        out[2] += dz * w;
      }
    }
  }

  private fixed() {
    const { feel, x, v, was, home, homeV, wind, b } = this;
    const n = this.shown;
    if (this.held >= n) this.held = -1; // the timeline has gone back before it
    was.set(x);
    this.leanWas.set(this.lean);
    this.time += STEP;
    for (const g of this.gusts) g.age += STEP;
    this.gusts = this.gusts.filter((g) => g.age < 1);

    if (feel.home) {
      for (let i = 0; i < n; i++) {
        const [hx, hy, hz] = [home[3 * i], home[3 * i + 1], home[3 * i + 2]];
        this.homeOf(i, this.time);
        homeV[3 * i] = (home[3 * i] - hx) / STEP;
        homeV[3 * i + 1] = (home[3 * i + 1] - hy) / STEP;
        homeV[3 * i + 2] = (home[3 * i + 2] - hz) / STEP;
      }
      for (let k = 0; k < this.rest.length; k++) this.rest[k] = this.span(home, k); // homes that move change how far apart they are
    }
    const windy = this.gusts.length > 0 || (this.f.field && !!feel.field);
    if (windy) {
      for (let i = 0; i < n; i++) {
        this.blow(x[3 * i], x[3 * i + 1], x[3 * i + 2], this.tmp);
        wind.set(this.tmp, 3 * i);
      }
    } else wind.fill(0);

    this.touching.length = 0;
    if (this.f.collisions) this.grid.pairs(x, b.radius, feel.gap + 0.5 * feel.gap + 0.2, n, this.near, this.touching);

    const before = feel.tilt ? (this.vWas ??= new Float64Array(v.length)) : null;
    before?.set(v);
    const h = STEP / this.subs;
    const k0 = (2 * Math.PI * feel.homeHz) ** 2;
    const c0 = 2 * feel.homeDamping * 2 * Math.PI * feel.homeHz;
    const soft = 1 / ((2 * Math.PI * feel.linkHz) ** 2 * h * h || 1e-9); // the link's compliance over h²
    const links = this.linksShown(n);
    const old = this.old ??= new Float64Array(3 * this.n);
    const cordSubs = Math.max(1, this.subs >> 1);
    this.startCords();
    for (let s = 0; s < this.subs; s++) {
      old.set(x);
      for (let i = 0; i < n; i++) {
        if (i === this.held) {
          const pull = Math.min(1 / h, 30);
          for (let a = 0; a < 3; a++) {
            v[3 * i + a] = (this.hand[a] - x[3 * i + a]) * pull;
            x[3 * i + a] += v[3 * i + a] * h;
          }
          continue;
        }
        const m = b.mass[i];
        const [k, c, d] = [k0 / m, c0 / Math.sqrt(m), feel.drag / m];
        const slow = 1 / (1 + h * (c + d));
        for (let a = 3 * i; a < 3 * i + 3; a++) {
          v[a] = (v[a] + h * (k * (home[a] - x[a]) + c * homeV[a] + d * wind[a])) * slow;
          x[a] += v[a] * h;
        }
      }
      this.solveLinks(links, soft);
      this.solveTouching();
      const floor = feel.floor ?? -Infinity;
      for (let i = 0; i < n; i++) if (x[3 * i + 1] < floor + b.radius[i]) x[3 * i + 1] = floor + b.radius[i];
      if (feel.ground) for (let i = 0; i < n; i++) x[3 * i + 1] = Math.max(x[3 * i + 1], feel.ground(x[3 * i], x[3 * i + 2]) + b.radius[i]);
      if (feel.core) for (let i = 0; i < n; i++) {
        const d = Math.hypot(x[3 * i], x[3 * i + 1], x[3 * i + 2]);
        const least = feel.core + b.radius[i];
        if (d < least) for (let a = 0; a < 3; a++) x[3 * i + a] = d > 1e-6 ? (x[3 * i + a] * least) / d : a ? 0 : least;
      }
      for (let a = 0; a < 3 * n; a++) v[a] = (x[a] - old[a]) / h;
    }
    for (const [i, r] of this.rising) {
      r.age += STEP;
      const s = Math.min(1, r.age / r.time);
      const e = s * s * s * (s * (6 * s - 15) + 10);
      for (let a = 0; a < 3; a++) {
        const at = r.from[a] + (home[3 * i + a] - r.from[a]) * e;
        v[3 * i + a] = s < 1 ? (at - was[3 * i + a]) / STEP : 0;
        x[3 * i + a] = at;
      }
      if (s >= 1) this.rising.delete(i);
    }
    this.lostPages(n);
    if (before) this.swing(before, n);
    for (let s = 0; s < cordSubs; s++) this.solveCords(STEP / cordSubs, (s + 1) / cordSubs, windy);

    let fastest = 0;
    for (let a = 0; a < 3 * n; a++) fastest = Math.max(fastest, Math.abs(v[a] - homeV[a]));
    for (let a = 0; a < 2 * n; a++) fastest = Math.max(fastest, 10 * Math.abs(this.leanV[a]));
    const busy = this.held >= 0 || windy || !!feel.home || this.rising.size > 0 || fastest > 0.05 || this.cordsMove > 0.4;
    this.calm = busy ? 0 : this.calm + STEP;
    if (this.calm > REST_S) this.settled = true;
  }
  private old: Float64Array | null = null;
  private vWas: Float64Array | null = null;

  /** Links run by their newer end, so the ones whose pages both exist come first. */
  private linksShown(n: number) {
    const { pairs } = this.b;
    if (n === this.n) return pairs.length / 2;
    let k = 0;
    while (2 * k < pairs.length && Math.max(pairs[2 * k], pairs[2 * k + 1]) < n) k++;
    return k;
  }

  private solveLinks(links: number, soft: number) {
    const { x, rest, held } = this;
    const { pairs, mass } = this.b;
    for (let k = 0; k < links; k++) {
      const [i, j] = [pairs[2 * k], pairs[2 * k + 1]];
      const [a, b] = [3 * i, 3 * j];
      const [dx, dy, dz] = [x[b] - x[a], x[b + 1] - x[a + 1], x[b + 2] - x[a + 2]];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d < 1e-6) continue;
      const wi = i === held ? 0 : 1 / mass[i];
      const wj = j === held ? 0 : 1 / mass[j];
      const s = (d - rest[k]) / (wi + wj + soft) / d;
      x[a] += wi * s * dx;
      x[a + 1] += wi * s * dy;
      x[a + 2] += wi * s * dz;
      x[b] -= wj * s * dx;
      x[b + 1] -= wj * s * dy;
      x[b + 2] -= wj * s * dz;
    }
  }

  private solveTouching() {
    const { x, home, held, touching } = this;
    const { radius, mass } = this.b;
    for (let k = 0; k < touching.length; k += 2) {
      const [i, j] = [touching[k], touching[k + 1]];
      const [a, b] = [3 * i, 3 * j];
      const [dx, dy, dz] = [x[b] - x[a], x[b + 1] - x[a + 1], x[b + 2] - x[a + 2]];
      // Homes closer than that stay as close: otherwise two such pages would push each other away for good.
      const need = Math.min(radius[i] + radius[j] + this.feel.gap, Math.hypot(home[3 * i] - home[3 * j], home[3 * i + 1] - home[3 * j + 1], home[3 * i + 2] - home[3 * j + 2]));
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= need * need || d2 < 1e-9) continue;
      const d = Math.sqrt(d2);
      const wi = i === held ? 0 : 1 / mass[i];
      const wj = j === held ? 0 : 1 / mass[j];
      const s = (0.5 * (need - d)) / (wi + wj || 1) / d; // half now, half next sub-step: a soft bump
      x[a] -= wi * s * dx;
      x[a + 1] -= wi * s * dy;
      x[a + 2] -= wi * s * dz;
      x[b] += wj * s * dx;
      x[b + 1] += wj * s * dy;
      x[b + 2] += wj * s * dz;
    }
  }

  /** Nothing the user does may lose a page. */
  private lostPages(n: number) {
    const { x, v, home, was } = this;
    for (let i = 0; i < n; i++) {
      const a = 3 * i;
      const far = Math.max(Math.abs(x[a]), Math.abs(x[a + 1]), Math.abs(x[a + 2]));
      if (far < this.bound && Number.isFinite(v[a] + v[a + 1] + v[a + 2])) continue; // NaN fails both
      for (let k = a; k < a + 3; k++) {
        x[k] = was[k] = home[k];
        v[k] = 0;
      }
    }
  }

  private swing(before: Float64Array, n: number) {
    const { hz, damping, lean } = this.feel.tilt!;
    const w = 2 * Math.PI * hz;
    for (let i = 0; i < n; i++) {
      for (let a = 0; a < 2; a++) {
        const q = 3 * i + 2 * a; // x and z
        const k = 2 * i + a;
        const push = this.v[q] - before[q]; // it's hung from above, so its foot stays behind when it speeds up
        const blown = Math.max(-0.45, Math.min(0.45, (this.wind[q] - this.v[q]) * lean));
        this.leanV[k] += STEP * (w * w * (blown - this.lean[k]) - 2 * damping * w * this.leanV[k]) + push * lean * 3;
        this.leanV[k] = Math.max(-4, Math.min(4, this.leanV[k])) || 0;
        this.lean[k] = Math.max(-0.9, Math.min(0.9, this.lean[k] + STEP * this.leanV[k])) || 0;
      }
    }
  }

  // --- Cords ---

  /** Shares the simulated cords out: the links with the lowest score, of the first `links`. Kept ones aren't disturbed. */
  chooseCords(score: (pair: number) => number, links: number) {
    const slots = this.cordPair.length;
    if (!slots) return;
    let wanted = Array.from({ length: Math.min(links, this.rest.length) }, (_, k) => k);
    if (wanted.length > slots) {
      const s = wanted.map(score);
      wanted = wanted.sort((a, b) => s[a] - s[b] || a - b).slice(0, slots);
    }
    const keep = new Set(wanted);
    for (let s = 0; s < slots; s++) {
      if (!keep.delete(this.cordPair[s])) this.cordPair[s] = -1;
    }
    const fresh = keep.values();
    for (let s = 0; s < slots && keep.size; s++) {
      if (this.cordPair[s] !== -1) continue;
      const next = fresh.next();
      if (next.done) break;
      this.cordPair[s] = next.value;
      this.cordLength[s] = this.rest[next.value] * this.feel.cord!.slack;
      this.hang(s);
    }
  }

  /** Where a page's end of a cord is tied, at the state `x` and `lean` hold. */
  private knot(x: Float64Array, lean: Float64Array, i: number, out: Float64Array) {
    const t = this.b.tie?.[i] ?? 0;
    out[0] = x[3 * i] - t * Math.sin(lean[2 * i]);
    out[1] = x[3 * i + 1] - t * Math.cos(lean[2 * i]) * Math.cos(lean[2 * i + 1]);
    out[2] = x[3 * i + 2] - t * Math.cos(lean[2 * i]) * Math.sin(lean[2 * i + 1]);
  }

  private ends = new Float64Array(12);
  private hang(s: number) {
    const k = this.cordPair[s];
    const e = this.ends;
    this.knot(this.x, this.lean, this.b.pairs[2 * k], e.subarray(0, 3) as Float64Array);
    this.knot(this.x, this.lean, this.b.pairs[2 * k + 1], e.subarray(3, 6) as Float64Array);
    const d = Math.hypot(e[3] - e[0], e[4] - e[1], e[5] - e[2]);
    // Points evenly along the curve, at the cord's own length: anything else is a kick in the first step.
    const at = (sag: number, u: number, a: number) => e[a] + (e[3 + a] - e[a]) * u - (a === 1 ? 4 * sag * u * (1 - u) : 0);
    const far = new Float64Array(97);
    const measure = (sag: number) => {
      for (let q = 1; q < far.length; q++) {
        const [u, w] = [(q - 1) / 96, q / 96];
        far[q] = far[q - 1] + Math.hypot(at(sag, w, 0) - at(sag, u, 0), at(sag, w, 1) - at(sag, u, 1), at(sag, w, 2) - at(sag, u, 2));
      }
      return far[96];
    };
    let [low, high] = [0, sagOf(this.cordLength[s], d) * 2 + d];
    for (let k = 0; k < 18; k++) {
      const mid = (low + high) / 2;
      if (measure(mid) > this.cordLength[s]) high = mid;
      else low = mid;
    }
    const all = measure(low);
    for (let p = 0, q = 1; p < CORD_POINTS; p++) {
      const want = (all * p) / (CORD_POINTS - 1);
      while (q < 96 && far[q] < want) q++;
      const u = Math.min(1, (q - 1 + (want - far[q - 1]) / Math.max(1e-9, far[q] - far[q - 1])) / 96);
      for (let a = 0; a < 3; a++) this.cx[3 * (s * CORD_POINTS + p) + a] = at(low, u, a);
    }
    const [from, to] = [3 * s * CORD_POINTS, 3 * (s + 1) * CORD_POINTS];
    this.cv.fill(0, from, to);
    this.cWas.set(this.cx.subarray(from, to), from);
    this.cords.set(this.cx.subarray(from, to), from);
  }

  private cordsMove = 0;
  private cordWind = new Float64Array(0);
  private startCords() {
    this.cordsMove = 0;
    if (!this.cordPair.length) return;
    this.cWas.set(this.cx);
    if (!this.cordWind.length) this.cordWind = new Float64Array(3 * this.cordPair.length);
    for (let s = 0; s < this.cordPair.length; s++) {
      if (this.cordPair[s] < 0) continue;
      const mid = 3 * (s * CORD_POINTS + (CORD_POINTS >> 1));
      this.blow(this.cx[mid], this.cx[mid + 1], this.cx[mid + 2], this.tmp); // one wind per cord: they're short beside a gust
      this.cordWind.set(this.tmp, 3 * s);
    }
  }

  private solveCords(h: number, part: number, windy: boolean) {
    const slots = this.cordPair.length;
    if (!slots) return;
    const { cx, cv, cWas, ends: e, tmp } = this;
    const { gravity, drag } = this.feel.cord!;
    const slow = 1 / (1 + h * drag);
    const old = (this.cOld ??= new Float64Array(3 * CORD_POINTS));
    const last = CORD_POINTS - 1;
    for (let s = 0; s < slots; s++) {
      const k = this.cordPair[s];
      if (k < 0) continue;
      const o = 3 * s * CORD_POINTS;
      const [i, j] = [this.b.pairs[2 * k], this.b.pairs[2 * k + 1]];
      // The pages have already moved this step, so the ends slide from where they were to where they are.
      this.knot(this.was, this.leanWas, i, tmp);
      e.set(tmp, 0);
      this.knot(this.x, this.lean, i, tmp);
      e.set(tmp, 3);
      this.knot(this.was, this.leanWas, j, tmp);
      e.set(tmp, 6);
      this.knot(this.x, this.lean, j, tmp);
      e.set(tmp, 9);
      const [wx, wy, wz] = windy ? [this.cordWind[3 * s], this.cordWind[3 * s + 1], this.cordWind[3 * s + 2]] : [0, 0, 0];
      for (let p = 0; p < 3 * CORD_POINTS; p++) old[p] = cx[o + p];
      for (let p = 1; p < last; p++) {
        const q = o + 3 * p;
        cv[q] = (cv[q] + h * drag * wx) * slow;
        cv[q + 1] = (cv[q + 1] + h * (drag * wy - gravity)) * slow;
        cv[q + 2] = (cv[q + 2] + h * drag * wz) * slow;
        cx[q] += cv[q] * h;
        cx[q + 1] += cv[q + 1] * h;
        cx[q + 2] += cv[q + 2] * h;
      }
      for (let a = 0; a < 3; a++) {
        cx[o + a] = e[a] + (e[3 + a] - e[a]) * part;
        cx[o + 3 * last + a] = e[6 + a] + (e[9 + a] - e[6 + a]) * part;
      }
      const wide = Math.hypot(cx[o + 3 * last] - cx[o], cx[o + 3 * last + 1] - cx[o + 1], cx[o + 3 * last + 2] - cx[o + 2]);
      const seg = Math.max(this.cordLength[s], wide * 1.0005) / last;
      this.pullStraight(o, seg, last);
      for (let p = 3; p < 3 * last; p++) {
        const speed = (cx[o + p] - old[p]) / h;
        cv[o + p] = speed;
        if (speed > this.cordsMove || -speed > this.cordsMove) this.cordsMove = Math.abs(speed);
      }
      if (Number.isFinite(cx[o + 3] + cx[o + 3 * last - 2])) continue;
      this.hang(s);
      cWas.set(cx.subarray(o, o + 3 * CORD_POINTS), o);
    }
  }
  private cOld: Float64Array | null = null;

  /** Out and back along the cord, so a pull at either end reaches the other within one sub-step. */
  private pullStraight(o: number, seg: number, last: number) {
    const { cx } = this;
    for (let pass = 0; pass < 2; pass++) {
      for (let c = 0; c < last; c++) {
        const p = pass ? last - 1 - c : c;
        const [a, b] = [o + 3 * p, o + 3 * p + 3];
        const [dx, dy, dz] = [cx[b] - cx[a], cx[b + 1] - cx[a + 1], cx[b + 2] - cx[a + 2]];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
        const wa = p === 0 ? 0 : 1;
        const wb = p === last - 1 ? 0 : 1;
        const s = (d - seg) / d / (wa + wb || 1);
        cx[a] += wa * s * dx;
        cx[a + 1] += wa * s * dy;
        cx[a + 2] += wa * s * dz;
        cx[b] -= wb * s * dx;
        cx[b + 1] -= wb * s * dy;
        cx[b + 2] -= wb * s * dz;
      }
    }
  }
}
