// Where the constellations stand, which page is which star, and where a cluster's other pages are scattered. Worked out
// from the whole graph, hidden pages too, so that hiding some moves none of the rest.
import { assign, type Figure } from "./assign";
import { rng } from "./random";
import type { Whole } from "./types";

export interface Sky {
  figures: (Figure | null)[];
  /** x y of each page in `whole`. */
  at: Float32Array;
  /** No two pages touch, or the physics would push the figures out of shape. */
  radius: Float32Array;
  /** Half the chart's width and height, and how large its stars are drawn. */
  half: [number, number];
  big: number;
  /** 1 for a page that's a star of its cluster's figure, or the only page there. */
  star: Uint8Array;
  /** The figures' lines, as pairs of pages. */
  lines: [number, number][];
  /** Each cluster's own circle: x, y and radius. None overlap. */
  circles: Float32Array;
  ms: number;
}

const cache = new WeakMap<Whole, Sky>();
export function skyOf(whole: Whole): Sky {
  let s = cache.get(whole);
  if (!s) cache.set(whole, (s = makeSky(whole)));
  return s;
}

/** How far p is from the line between a and b. */
function off(p: number[], a: number[], b: number[]) {
  const [x, y] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / (x * x + y * y || 1)));
  return Math.hypot(p[0] - a[0] - t * x, p[1] - a[1] - t * y);
}

export function makeSky(whole: Whole): Sky {
  const started = performance.now();
  const { clusterOf, pairs, linksIn } = whole;
  const [n, K] = [clusterOf.length, whole.clusters.length];
  const figures = assign(whole);
  const near: Set<number>[] = Array.from({ length: n }, () => new Set());
  const ties = new Map<number, number>();
  for (let k = 0; k < pairs.length; k += 2) {
    const [a, b] = [pairs[k], pairs[k + 1]];
    near[a].add(b);
    near[b].add(a);
    const [c, d] = [clusterOf[a], clusterOf[b]];
    if (c !== d) ties.set(Math.min(c, d) * K + Math.max(c, d), (ties.get(Math.min(c, d) * K + Math.max(c, d)) ?? 0) + 1);
  }
  const members: number[][] = Array.from({ length: K }, () => []);
  clusterOf.forEach((c, i) => members[c].push(i));
  const circles = pack(members.map((m, c) => (m.length < 2 ? 5 : 5 + 3.1 * Math.sqrt(m.length) + 1.2 * figures[c]!.at.length)), ties);

  const half: [number, number] = [10, 10];
  for (let c = 0; c < K; c++) for (const a of [0, 1]) half[a] = Math.max(half[a], Math.abs(circles[3 * c + a]) + circles[3 * c + 2]);
  const big = Math.min(1.4, Math.max(0.5, Math.max(...half) / 130));
  const radius = Float32Array.from(linksIn, (l) => Math.min(1.4, 0.8 + 0.2 * Math.sqrt(l)) * big);

  const at = new Float32Array(2 * n);
  const star = new Uint8Array(n);
  const lines: [number, number][] = [];
  members.forEach((m, c) => {
    const [x, y, R] = circles.subarray(3 * c, 3 * c + 3);
    const f = figures[c];
    if (!f) {
      // One page: a single star, and as bright as any other.
      at.set([x, y], 2 * m[0]);
      star[m[0]] = 1;
      radius[m[0]] = (1.9 + 0.5 * Math.sqrt(linksIn[m[0]])) * big;
      return;
    }
    const { u } = rng(m[0] + 77); // each cluster has its own dice, so one more page elsewhere changes nothing here
    m.sort((a, b) => linksIn[b] - linksIn[a] || a - b);
    const who = asStars(f, m, near, u);
    // Small constellations are drawn a little smaller, as they are.
    const S = 0.82 * R * (0.8 + 0.2 * Math.min(1, f.span / 25));
    const spots = f.at.map(([p, q]) => [x + S * p, y + S * q]);
    who.forEach((i, s) => {
      at.set(spots[s], 2 * i);
      star[i] = 1;
      radius[i] = (1.9 + 0.5 * Math.sqrt(linksIn[i])) * big;
    });
    // Stars that stand close are drawn smaller.
    for (let s = 0; s < who.length; s++) for (let t = 0; t < s; t++) {
      const fit = (0.96 * Math.hypot(spots[s][0] - spots[t][0], spots[s][1] - spots[t][1])) / (radius[who[s]] + radius[who[t]]);
      if (fit < 1) for (const i of [who[s], who[t]]) radius[i] *= fit;
    }
    for (const [a, b] of f.lines) lines.push([who[a], who[b]]);
    // The rest lie round it, clear of its lines.
    const taken = [...m.slice(0, who.length).keys()].map((s) => ({ x: spots[s][0], y: spots[s][1], r: radius[who[s]] }));
    let room = 3.4;
    for (const i of m.slice(f.at.length)) {
      for (let tries = 1; ; tries++) {
        if (tries % 40 === 0) {
          room *= 0.85;
          if (room < 1) radius[i] *= 0.85;
        }
        const [a, l] = [2 * Math.PI * u(), (R - 2) * Math.sqrt(u())];
        const p = [x + l * Math.cos(a), y + l * Math.sin(a)];
        if (f.lines.some(([s, t]) => off(p, spots[s], spots[t]) < room) || taken.some((q) => (q.x - p[0]) ** 2 + (q.y - p[1]) ** 2 < Math.max(0.8 * room * room, (1.05 * (q.r + radius[i])) ** 2))) continue;
        taken.push({ x: p[0], y: p[1], r: radius[i] });
        at.set(p, 2 * i);
        break;
      }
    }
  });
  return { figures, at, radius, half, big, star, lines, circles, ms: Math.round(performance.now() - started) };
}

/** Which page is which star: the best linked is the brightest one. The next ones fill the figure, and change places while
 *  that makes more of its lines join pages that really are linked. */
function asStars(f: Figure, m: number[], near: Set<number>[], u: () => number): number[] {
  const slots = f.at.map((_, i) => i).sort((a, b) => f.mag[a] - f.mag[b] || a - b);
  const who: number[] = new Array(slots.length);
  slots.forEach((s, k) => (who[s] = m[k]));
  const real = () => f.lines.reduce((s, [a, b]) => s + (near[who[a]].has(who[b]) ? 1 : 0), 0);
  let best = real();
  for (let k = 0; k < 40 * slots.length && slots.length > 2; k++) {
    const [a, b] = [slots[1 + Math.floor(u() * (slots.length - 1))], slots[1 + Math.floor(u() * (slots.length - 1))]];
    [who[a], who[b]] = [who[b], who[a]];
    const now = real();
    if (now >= best) best = now;
    else [who[a], who[b]] = [who[b], who[a]];
  }
  return who;
}

/** Circles of these sizes, wider than high all together, linked ones near each other and none overlapping. */
function pack(size: number[], ties: Map<number, number>): Float32Array {
  const K = size.length;
  const out = new Float32Array(3 * K);
  const p = size.map((_, i) => {
    const [a, d] = [i * 2.39996, 27 * Math.sqrt(i)];
    return [d * Math.cos(a) * 3, d * Math.sin(a)];
  });
  const links = [...ties].map(([k, w]) => [Math.floor(k / K), k % K, w]);
  const apart = (gap: number) => {
    let moved = false;
    for (let a = 0; a < K; a++) for (let b = 0; b < a; b++) {
      const [x, y] = [p[b][0] - p[a][0], p[b][1] - p[a][1]];
      const need = size[a] + size[b] + gap;
      if (Math.abs(x) >= need || Math.abs(y) >= need) continue;
      const d = Math.hypot(x, y) || 1;
      if (d >= need - 0.01) continue;
      const s = (0.5 * (need - d)) / d;
      p[a][0] -= x * s;
      p[a][1] -= y * s;
      p[b][0] += x * s;
      p[b][1] += y * s;
      moved = true;
    }
    return moved;
  };
  const rounds = K > 150 ? 250 : 500;
  for (let it = 0; it < rounds; it++) {
    const h = 1 - it / rounds;
    for (const [a, b, w] of links) {
      const [x, y] = [p[b][0] - p[a][0], p[b][1] - p[a][1]];
      const d = Math.hypot(x, y) || 1;
      const g = (0.05 * h * Math.min(1, w / 6) * Math.max(0, d - size[a] - size[b])) / d;
      p[a][0] += x * g;
      p[a][1] += y * g;
      p[b][0] -= x * g;
      p[b][1] -= y * g;
    }
    for (const q of p) {
      q[0] *= 1 - 0.005 * h;
      q[1] *= 1 - 0.08 * h;
    }
    for (let q = 0; q < 3; q++) apart(3);
  }
  for (let q = 0; q < 400 && apart(3); q++);
  // Its middle is the middle of the picture.
  const edge = (a: number, s: number) => Math.max(...p.map((q, i) => s * q[a] + size[i]));
  const [mx, my] = [0, 1].map((a) => (edge(a, 1) - edge(a, -1)) / 2);
  p.forEach((q, i) => out.set([q[0] - mx, q[1] - my, size[i]], 3 * i));
  return out;
}
