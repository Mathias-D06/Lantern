// Who lives where on the brain (Y4). Each cluster owns one connected patch of the surface, as large as its share of the
// pages. The pages are replayed oldest first, so the brain grows the way the vault did: a new page takes a free place,
// and only now and then do the borders shift a little. That's why one page more hardly ever moves another.

export interface Land {
  /** Places on the surface, x y z each. */
  at: Float32Array;
}
export interface Pages {
  /** Each page's cluster, oldest page first. */
  clusterOf: ArrayLike<number>;
  clusters: number;
  /** Links as page pairs, ordered by their newer end. */
  pairs: ArrayLike<number>;
}

const FIRST = 60; // the first arrangement waits for this many pages
const GROWTH = 1.12; // and the next ones for this much growth
const CROWDED = 1.03; // a full region brings its half's forward, but no sooner than after this much growth
const TWO_SIDED = 0.6; // a cluster with more of the pages than this spreads over both halves

export class Regions {
  /** The place of each page: below `count` a place of its own, above it the middle between two (`between`). */
  readonly spot: Int32Array;
  /** The region of each place: a cluster, or cluster + clusters for the other half of a two-sided one. */
  readonly own: Int32Array;
  readonly between: [number, number][] = [];
  arranged = 0;

  private count: number;
  private near: { d: number; to: number }[][];
  private halves: [number[], number[]] = [[], []];
  private side: Int8Array; // of a cluster: 0 or 1, -1 before it has pages
  private two: Uint8Array;
  private seed: Int32Array; // of a region
  private head: Float64Array; // each region's head start when the regions grow
  private size: Int32Array;
  private ties: Map<number, number>[];
  private used: Int32Array; // which page has a place, or -1
  private gap: Float64Array; // from each place to the nearest one taken in its region
  private cells: number[][] = [];
  private middles: number[][] = []; // the `between` places of each region, made when it has run out of its own
  private links: number[][];

  constructor(private land: Land, private pages: Pages) {
    const { at } = land;
    const n = (this.count = at.length / 3);
    const { clusterOf, clusters: K, pairs } = pages;
    this.own = new Int32Array(n).fill(-1);
    this.spot = new Int32Array(clusterOf.length).fill(-1);
    for (let i = 0; i < n; i++) this.halves[at[3 * i] > 0 ? 0 : 1].push(i);
    this.near = this.neighbours();
    this.side = new Int8Array(K).fill(-1);
    this.two = new Uint8Array(K);
    this.seed = new Int32Array(2 * K).fill(-1);
    this.head = new Float64Array(2 * K);
    this.size = new Int32Array(K);
    this.ties = Array.from({ length: K }, () => new Map());
    this.used = new Int32Array(n).fill(-1);
    this.gap = new Float64Array(n).fill(1e9);
    this.links = Array.from({ length: clusterOf.length }, () => []);
    for (let k = 0; k < pairs.length; k += 2) this.links[Math.max(pairs[k], pairs[k + 1])].push(Math.min(pairs[k], pairs[k + 1]));
  }

  /** x y z of page i. */
  placeOf(i: number): [number, number, number] {
    const { at } = this.land;
    const s = this.spot[i];
    if (s < this.count) return [at[3 * s], at[3 * s + 1], at[3 * s + 2]];
    const [a, b] = this.between[s - this.count];
    return [0, 1, 2].map((q) => (at[3 * a + q] + at[3 * b + q]) / 2) as [number, number, number];
  }
  /** A place to read the page's way out from. */
  footOf(i: number) {
    const s = this.spot[i];
    return s < this.count ? s : this.between[s - this.count][0];
  }

  private dist(a: number, b: number) {
    const p = this.land.at;
    return Math.sqrt((p[3 * a] - p[3 * b]) ** 2 + (p[3 * a + 1] - p[3 * b + 1]) ** 2 + (p[3 * a + 2] - p[3 * b + 2]) ** 2);
  }

  /** The seven nearest places on the same half, both ways round. */
  private neighbours() {
    const { at } = this.land;
    const reach = 14;
    const grid = new Map<string, number[]>();
    const cell = (i: number, q: number) => Math.floor(at[3 * i + q] / reach);
    for (let i = 0; i < this.count; i++) {
      const key = `${cell(i, 0)},${cell(i, 1)},${cell(i, 2)}`;
      grid.set(key, [...(grid.get(key) ?? []), i]);
    }
    const near: { d: number; to: number }[][] = [];
    for (let i = 0; i < this.count; i++) {
      const found: { d: number; to: number }[] = [];
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
        for (const j of grid.get(`${cell(i, 0) + a},${cell(i, 1) + b},${cell(i, 2) + c}`) ?? []) {
          if (j === i || at[3 * i] * at[3 * j] <= 0) continue;
          const d = this.dist(i, j);
          if (d < reach) found.push({ d, to: j });
        }
      }
      near.push(found.sort((p, q) => p.d - q.d || p.to - q.to).slice(0, 7));
    }
    near.forEach((l, i) => l.forEach(({ d, to }) => {
      if (!near[to].some((e) => e.to === i)) near[to].push({ d, to: i });
    }));
    // What hangs loose (the cerebellum, across the gap above it) is tied on where it comes closest.
    for (const half of this.halves) {
      const body = new Set<number>();
      const walk = (from: number) => {
        const stack = [from];
        body.add(from);
        while (stack.length) for (const { to } of near[stack.pop()!]) if (!body.has(to)) stack.push(to), body.add(to);
      };
      if (half.length) walk(half[0]);
      while (body.size < half.length) {
        let [a, b, least] = [-1, -1, Infinity];
        for (const i of half) if (!body.has(i)) for (const j of body) {
          const d = this.dist(i, j);
          if (d < least) [a, b, least] = [i, j, d];
        }
        near[a].push({ d: least, to: b });
        near[b].push({ d: least, to: a });
        walk(a);
      }
    }
    return near;
  }

  // --- Replaying ---

  private done = 0;
  private last = 0; // pages at the last arrangement of both halves
  private sideAt = [0, 0];

  /** Houses pages up to the first n. Later pages never change what came before them, so this can go in steps. */
  upTo(n = this.pages.clusterOf.length) {
    const { clusterOf } = this.pages;
    const start = Math.min(FIRST, clusterOf.length) - 1;
    for (let i = this.done; i < n; i++) {
      const c = clusterOf[i];
      const fresh = this.size[c]++ === 0;
      for (const j of this.links[i]) {
        const d = clusterOf[j];
        if (d === c) continue;
        this.ties[c].set(d, (this.ties[c].get(d) ?? 0) + 1);
        this.ties[d].set(c, (this.ties[d].get(c) ?? 0) + 1);
      }
      if (i < start) continue;
      if (i === start || i + 1 >= this.last * GROWTH) {
        this.arrange([0, 1]);
        this.last = i + 1;
      } else if (fresh) this.arrange([this.settleSide(c)]);
      for (let j = i === start ? 0 : i; j <= i; j++) if (!this.house(j)) {
        // Its region has run out of places of its own: the borders give way early, and between that places are shared out finer.
        const side = this.side[clusterOf[j]];
        if (i + 1 >= this.sideAt[side] * CROWDED) this.arrange([side]);
        if (this.house(j) || this.squeeze(j)) continue;
        this.arrange([side]);
        if (!this.house(j) && !this.squeeze(j)) this.spot[j] = this.seed[clusterOf[j]]; // shortcut: shared, once pages outnumber places by four to one
      }
    }
    this.done = Math.max(this.done, n);
    return this;
  }

  private total() {
    return this.size.reduce((a, b) => a + b, 0);
  }

  /** Pages on each half; a two-sided cluster counts for both. */
  private loads() {
    const load = [0, 0];
    this.size.forEach((s, c) => {
      if (this.two[c]) {
        load[0] += s / 2;
        load[1] += s / 2;
      } else if (this.side[c] >= 0) load[this.side[c]] += s;
    });
    return load;
  }

  /** The half a new cluster goes to: where what it links to is, but not where it's crowded. */
  private settleSide(c: number) {
    if (this.side[c] >= 0) return this.side[c];
    const load = this.loads();
    const total = this.total();
    const like = [0, 1].map((h) => {
      let w = 0;
      for (const [d, k] of this.ties[c]) if (this.side[d] === h) w += k;
      return w / (1 + this.size[c]) - (4 * load[h]) / total;
    });
    return (this.side[c] = like[0] >= like[1] ? 0 : 1);
  }

  private balance() {
    const total = this.total();
    this.size.forEach((s, c) => {
      const share = s / total;
      const two = share > TWO_SIDED || (this.two[c] && share > 0.5) ? 1 : 0;
      if (this.two[c] && !two) this.seed[c + this.size.length] = -1;
      this.two[c] = two;
    });
    for (let c = 0; c < this.size.length; c++) if (this.size[c]) this.settleSide(c);
    const load = this.loads();
    const heavy = load[0] > load[1] ? 0 : 1;
    const over = Math.abs(load[0] - load[1]) / 2;
    if (over < 0.09 * total) return;
    // One cluster crosses over, to the mirror image of its place.
    let best = -1;
    this.size.forEach((s, c) => {
      if (!s || this.two[c] || this.side[c] !== heavy || s > over * 1.6) return;
      if (best < 0 || Math.abs(s - over) < Math.abs(this.size[best] - over)) best = c;
    });
    if (best < 0) return;
    this.side[best] = 1 - heavy;
    const s = this.seed[best];
    if (s >= 0) this.seed[best] = this.closest(this.halves[1 - heavy], -this.land.at[3 * s], this.land.at[3 * s + 1], this.land.at[3 * s + 2], new Set(this.seed));
  }

  private closest(ids: number[], x: number, y: number, z: number, not?: Set<number>) {
    const p = this.land.at;
    let [best, least] = [ids[0], Infinity];
    for (const i of ids) {
      if (not?.has(i)) continue;
      const d = (p[3 * i] - x) ** 2 + (p[3 * i + 1] - y) ** 2 + (p[3 * i + 2] - z) ** 2;
      if (d < least) [best, least] = [i, d];
    }
    return best;
  }

  /** Regions of a half, with the pages each has to hold. */
  private regionsOf(h: number) {
    const K = this.size.length;
    const out: { r: number; pages: number }[] = [];
    for (let c = 0; c < K; c++) {
      if (!this.size[c]) continue;
      if (this.two[c]) out.push({ r: this.side[c] === h ? c : c + K, pages: this.size[c] / 2 });
      else if (this.side[c] === h) out.push({ r: c, pages: this.size[c] });
    }
    return out;
  }

  /** Shifts the borders until every region is as large as its share of the pages. It starts from the last ones. */
  private arrange(sides: number[]) {
    this.arranged++;
    if (sides.length === 2) this.balance();
    const K = this.size.length;
    for (const h of sides) {
      this.sideAt[h] = this.total();
      const mine = this.regionsOf(h);
      const ids = this.halves[h];
      if (!mine.length) continue;
      const all = mine.reduce((a, m) => a + m.pages, 0);
      const here = mine.filter((m) => this.seed[m.r] >= 0).map((m) => m.r);
      for (const { r } of mine) {
        if (this.seed[r] >= 0) continue;
        this.seed[r] = this.firstSeed(r, ids, here);
        this.head[r] = here.length ? Math.min(...here.map((q) => this.head[q])) : 0;
        here.push(r);
      }
      const want = new Map(mine.map((m) => [m.r, Math.max(1, (m.pages / all) * ids.length)]));
      for (let round = 0; round < (sides.length === 2 ? 24 : 9); round++) {
        this.grow(mine.map((m) => m.r), ids);
        const sums = new Map(mine.map((m) => [m.r, [0, 0, 0, 0]]));
        for (const i of ids) {
          const s = sums.get(this.own[i])!;
          s[0]++;
          for (let q = 0; q < 3; q++) s[q + 1] += this.land.at[3 * i + q];
        }
        let worst = 0;
        const lowest = Math.min(...mine.map((m) => this.head[m.r]));
        for (const { r } of mine) {
          const s = sums.get(r)!;
          const w = want.get(r)!;
          const off = (s[0] - w) / w;
          worst = Math.max(worst, Math.abs(s[0] - w) < 2 ? 0 : Math.abs(off));
          // Down to its last place among larger ones: it starts first.
          this.head[r] = s[0] > 1 || w < 2 ? this.head[r] + 7 * Math.max(-1, Math.min(1, off)) * Math.sqrt(w / 60) : lowest - 2;
        }
        if (worst < 0.06) break;
        if (round % 4 !== 3) continue;
        // Its seed moves to the middle of it, or a region would grow lopsided.
        const least = new Map<number, number>();
        for (const i of ids) {
          const r = this.own[i];
          const s = sums.get(r)!;
          const d = [0, 1, 2].reduce((a, q) => a + (this.land.at[3 * i + q] - s[q + 1] / s[0]) ** 2, 0);
          if (d >= (least.get(r) ?? Infinity)) continue;
          least.set(r, d);
          this.seed[r] = i;
        }
      }
      this.grow(mine.map((m) => m.r), ids);
    }
    for (let r = 0; r < 2 * K; r++) this.cells[r] = [];
    this.own.forEach((r, i) => r >= 0 && this.cells[r].push(i));
    this.rehouse();
  }

  private firstSeed(r: number, ids: number[], here: number[]) {
    const c = r % this.size.length;
    let [best, most] = [ids[0], -Infinity];
    for (let k = 0; k < ids.length; k += here.length * 5 < ids.length ? 5 : 1) {
      let [least, pull, w] = [45, 0, 0];
      for (const q of here) {
        const d = this.dist(ids[k], this.seed[q]);
        least = d ? Math.min(least, d) : -Infinity;
        const t = this.ties[c].get(q % this.size.length) ?? 0;
        pull += t * d;
        w += t;
      }
      const score = least - (w ? (0.4 * pull) / w : 0);
      if (score > most) [best, most] = [ids[k], score];
    }
    return best;
  }

  /** All regions grow from their seeds at once, from place to neighbouring place: so each is in one piece. */
  private grow(regions: number[], ids: number[]) {
    const { own, near } = this;
    const lowest = Math.min(...regions.map((r) => this.head[r]));
    const done = new Float64Array(this.count).fill(Infinity);
    for (const i of ids) own[i] = -1;
    const heap: [number, number, number][] = [];
    const push = (e: [number, number, number]) => {
      let k = heap.push(e) - 1;
      while (k > 0) {
        const up = (k - 1) >> 1;
        if (heap[up][0] <= e[0]) break;
        heap[k] = heap[up];
        k = up;
      }
      heap[k] = e;
    };
    // Each region's own seed is nobody else's, however late it starts: so none is ever without a place.
    for (const r of regions) {
      own[this.seed[r]] = r;
      done[this.seed[r]] = -1;
    }
    for (const r of regions) for (const e of near[this.seed[r]]) push([this.head[r] - lowest + e.d, e.to, r]);
    while (heap.length) {
      const [d, i, r] = heap[0];
      const last = heap.pop()!;
      if (heap.length) {
        let k = 0;
        for (;;) {
          let m = 2 * k + 1;
          if (m >= heap.length) break;
          if (m + 1 < heap.length && heap[m + 1][0] < heap[m][0]) m++;
          if (last[0] <= heap[m][0]) break;
          heap[k] = heap[m];
          k = m;
        }
        heap[k] = last;
      }
      if (d >= done[i]) continue;
      done[i] = d;
      own[i] = r;
      for (const e of near[i]) if (d + e.d < done[e.to]) push([d + e.d, e.to, r]);
    }
  }

  // --- Pages into places ---

  private cluster(place: number) {
    return this.own[place] % this.size.length;
  }

  /** After the borders moved: whoever still lives in their own region stays. */
  private rehouse() {
    const { spot, used, gap, count, between } = this;
    const { clusterOf } = this.pages;
    const homeless: { i: number; from: number }[] = [];
    this.middles = [];
    used.fill(-1);
    for (let i = 0; i < spot.length; i++) {
      const s = spot[i];
      if (s < 0) continue;
      const foot = s < count ? s : between[s - count][0];
      if (this.cluster(foot) !== clusterOf[i]) homeless.push({ i, from: foot });
      else if (s < count) used[s] = i;
    }
    gap.fill(1e9);
    for (const cells of this.cells) {
      const taken = cells.filter((k) => used[k] >= 0);
      if (taken.length === cells.length) continue;
      for (const k of cells) for (const t of taken) gap[k] = Math.min(gap[k], this.dist(k, t));
    }
    for (const { i, from } of homeless) {
      let [best, least] = [-1, Infinity];
      for (const r of this.regions(clusterOf[i])) for (const k of this.cells[r]) {
        if (used[k] >= 0) continue;
        const d = this.dist(k, from);
        if (d < least) [best, least] = [k, d];
      }
      if (best >= 0) this.take(i, best);
      else if (!this.squeeze(i)) this.spot[i] = this.seed[clusterOf[i]];
    }
  }

  private regions(c: number) {
    return this.two[c] ? [c, c + this.size.length] : [c];
  }

  private take(i: number, place: number) {
    this.spot[i] = place;
    this.used[place] = i;
    for (const k of this.cells[this.own[place]]) this.gap[k] = Math.min(this.gap[k], this.dist(k, place));
  }

  /** The emptiest spot in its cluster's region, sooner near a page it links to. False when the region is full. */
  private house(i: number): boolean {
    const c = this.pages.clusterOf[i];
    const friend = this.links[i].find((j) => this.pages.clusterOf[j] === c && this.spot[j] >= 0 && this.spot[j] < this.count);
    let [best, most] = [-1, -Infinity];
    for (const r of this.regions(c)) for (const k of this.cells[r]) {
      if (this.used[k] >= 0) continue;
      const score = Math.min(30, this.gap[k]) - (friend === undefined ? 0 : 0.1 * this.dist(k, this.spot[friend]));
      if (score > most) [best, most] = [k, score];
    }
    if (best < 0) return false;
    this.take(i, best);
    return true;
  }

  /** More pages than places: between two neighbouring places there's room for one more. Nobody else moves. */
  private squeeze(i: number): boolean {
    const c = this.pages.clusterOf[i];
    for (const r of this.regions(c)) {
      const list = (this.middles[r] ??= this.halfways(r));
      const s = list.pop();
      if (s === undefined) continue;
      this.spot[i] = s;
      return true;
    }
    return false;
  }
  private halfways(r: number) {
    const taken = new Set<number>();
    for (const s of this.spot) if (s >= this.count) taken.add(s);
    const [inside, border]: number[][] = [[], []];
    for (const a of this.cells[r]) for (const { to } of this.near[a]) {
      const mine = this.own[to] === r;
      if (mine && to < a) continue;
      let s = this.names.get(a * this.count + to);
      if (s === undefined) {
        s = this.count + this.between.push([a, to]) - 1;
        this.names.set(a * this.count + to, s);
      }
      if (!taken.has(s) && !(!mine && taken.has(this.names.get(to * this.count + a) ?? -1))) (mine ? inside : border).push(s);
    }
    const mixed = (l: number[]) => l.sort((p, q) => ((q * 7919) % 10007) - ((p * 7919) % 10007) || p - q); // not all in one corner
    return [...mixed(border), ...mixed(inside)]; // taken from the end: the ones on the border last
  }
  private names = new Map<number, number>();

  /** Each region with its places, for the tests and for the bundles' middle points. */
  middle(c: number): [number, number, number] {
    const s = this.seed[c];
    const { at } = this.land;
    return [at[3 * s], at[3 * s + 1], at[3 * s + 2]];
  }
  isTwoSided(c: number) {
    return this.two[c] === 1;
  }
  pieces(c: number): number {
    let pieces = 0;
    for (const r of this.regions(c)) {
      const left = new Set(this.cells[r]);
      while (left.size) {
        pieces++;
        const stack = [left.values().next().value as number];
        left.delete(stack[0]);
        while (stack.length) for (const { to } of this.near[stack.pop()!]) if (left.delete(to)) stack.push(to);
      }
    }
    return pieces;
  }
}
