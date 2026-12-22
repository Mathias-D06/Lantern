// The land under Topographic: how high it stands follows from the pages (the rule), what it looks like from water and
// weather. Pure TypeScript, no DOM or three.js: the slow part runs in a worker (relief.worker.ts).
import { erode, heightAt } from "./erosion";

/** Where the pages stand, on a square map from -extent to extent. */
export interface Plot {
  x: Float32Array;
  z: Float32Array;
  /** How many links point at each page. */
  links: number[];
  extent: number;
  /** How wide one page's hill is, in the map's units. */
  sigma: number;
  /** How high the highest peak is, in the same units, measured from the deep sea. */
  peak: number;
  /** The flat ground round each page's foot. */
  pad: Float32Array;
}

/** Below this share of the highest peak it's sea. */
export const SEA = 0.14;

export interface Landscape {
  size: number;
  height: Float32Array;
  /** Per cell: height, running water, loose sand, and the share of the sun's disc that gets here. */
  ground: Float32Array;
  /** Per cell, as bytes: the slope to x and to z, how much sky is seen, and how thick the forest is. */
  cover: Uint8Array;
  /** Per tree: x, z, size and a random number. */
  trees: Float32Array;
}

/** The cell a place falls in, with its fraction. */
export const cellOf = (v: number, extent: number, size: number) => Math.min(size - 1, Math.max(0, ((v + extent) / (2 * extent)) * (size - 1)));

const step = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function blur(src: Float32Array, G: number, sigma: number) {
  const R = Math.min(G, Math.ceil(sigma * 4.5)); // beyond this a page's hill is flat, so its shelf stays round
  const k = Float32Array.from({ length: 2 * R + 1 }, (_, j) => Math.exp(-((j - R) ** 2) / (2 * sigma * sigma)));
  let from = src;
  // Along the rows, then along the columns.
  for (const [a, b] of [[1, G], [G, 1]]) {
    const to = new Float32Array(G * G);
    for (let i = 0; i < G; i++) for (let j = 0; j < G; j++) {
      const v = from[i * b + j * a];
      if (!v) continue;
      for (let q = Math.max(-R, -j); q <= Math.min(R, G - 1 - j); q++) to[i * b + (j + q) * a] += v * k[q + R];
    }
    from = to;
  }
  return from;
}
const top = (a: Float32Array) => a.reduce((m, v) => Math.max(m, v), 1e-6);

/** Height by page density, weighted by the links that point at a page: 0 the deep sea, 1 the highest peak of all pages. */
export class Rule {
  private few: number;
  private most: number[] = [];
  constructor(private p: Plot, readonly size: number) {
    this.few = Math.exp(-p.x.length / 120);
    this.at(p.x.length);
  }
  /** The land when only the first `count` pages exist, on the same scale. */
  at(count: number): Float32Array {
    const { p, size: G, few, most } = this;
    const scale = (k: number, a: Float32Array) => (most[k] ??= top(a));
    const spots = (weight: (l: number) => number) => {
      const s = new Float32Array(G * G);
      for (let i = 0; i < count; i++) {
        // Shared between the four cells round it, so that every grid size gives the same land.
        const [x, z] = [cellOf(p.x[i], p.extent, G), cellOf(p.z[i], p.extent, G)];
        const [ix, iz] = [Math.min(G - 2, Math.floor(x)), Math.min(G - 2, Math.floor(z))];
        const w = weight(Math.sqrt(p.links[i]));
        for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) s[(iz + b) * G + ix + a] += w * (a ? x - ix : 1 - x + ix) * (b ? z - iz : 1 - z + iz);
      }
      return s;
    };
    const sigma = p.sigma * (G / (2 * p.extent));
    const base = blur(spots((l) => 1 + 0.5 * l), G, sigma);
    const b = scale(0, base);
    let out = base.map((v) => v / b);
    if (few > 0.02) {
      // A small map gets a second, steeper hill by links alone, so that well-linked pages stand higher.
      const own = blur(spots((l) => 0.4 + 0.85 * l), G, sigma * 0.45);
      const o = scale(1, own);
      out = out.map((v, k) => (1 - 0.5 * few) * v + 0.5 * few * (own[k] / o));
    }
    const m = scale(2, out);
    const gamma = 0.6 + (few > 0.02 ? 0.35 * few : 0);
    return out.map((v) => Math.pow(v / m, gamma));
  }
}

/** Seeded smooth noise from 0 to 1; `octaves` sizes of it, each half as big and half as strong. */
export function noise(seed: number) {
  const at = (x: number, y: number) => {
    let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const one = (x: number, y: number) => {
    const [ix, iy] = [Math.floor(x), Math.floor(y)];
    const [u, v] = [step(0, 1, x - ix), step(0, 1, y - iy)];
    const [a, b] = [at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * u, at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * u];
    return a + (b - a) * v;
  };
  return (x: number, y: number, octaves = 1) => {
    let [sum, all] = [0, 0];
    for (let k = 0, w = 1; k < octaves; k++, w /= 2) {
      sum += w * one(x * 2 ** k + 17 * k, y * 2 ** k - 9 * k);
      all += w;
    }
    return sum / all;
  };
}

export interface Wish {
  size: number;
  seed: number;
  /** 0 to 1: how much water has carved. */
  strength: number;
  trees: number;
  /** Towards the sun or the moon, of length 1. */
  sun: [number, number, number];
}

/** The whole landscape. The pages' own heights stay what the rule says; everything between them is weathered. */
export function landscape(plot: Plot, wish: Wish): Landscape {
  const { size: G, sun } = wish;
  const { extent, sigma, peak } = plot;
  const cells = G * G;
  const cell = (2 * extent) / (G - 1);
  const n = plot.x.length;
  const land = new Rule(plot, G).at(n);
  const pages = Array.from({ length: n }, (_, i) => ({ x: cellOf(plot.x[i], extent, G), y: cellOf(plot.z[i], extent, G) }));

  // How far each cell is from the nearest page, in hill widths.
  const away = new Float32Array(cells).fill(3);
  const reach = (3 * sigma) / cell;
  for (const p of pages) {
    for (let y = Math.max(0, Math.ceil(p.y - reach)); y <= Math.min(G - 1, p.y + reach); y++) for (let x = Math.max(0, Math.ceil(p.x - reach)); x <= Math.min(G - 1, p.x + reach); x++) {
      const k = y * G + x;
      away[k] = Math.min(away[k], (Math.hypot(x - p.x, y - p.y) * cell) / sigma);
    }
  }
  // Bays, headlands and passes: the land between pages is only ever lowered, so no page loses its place.
  const rough = noise(wish.seed);
  const wide = 1 / (sigma * 1.7);
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
    const k = y * G + x;
    if (land[k] < 1e-4) continue;
    const [u, v] = [x * cell * wide, y * cell * wide];
    const [a, b] = [rough(u + 40, v, 3), rough(u, v + 40, 3)];
    const ridge = 1 - Math.abs(2 * rough(u + 1.6 * a, v + 1.6 * b, 4) - 1); // 1 along the crests
    const free = step(0.75, 2.6, away[k]);
    land[k] *= 1 - 0.6 * free * step(0.95, 0.35, ridge);
    // The coast wanders, and now and then leaves a skerry behind.
    land[k] = Math.max(0, land[k] + 0.55 * free * (rough(1.3 * u + 9, 1.3 * v - 5, 4) - 0.52) * step(0.004, 0.08, land[k]) * step(0.62, 0.3, land[k]));
  }
  const { height, flow, silt } = erode({ size: G, height: land, sea: SEA, pages, seed: wish.seed, strength: wish.strength });

  // Someone has levelled the ground each tower stands on. The nearest page has the last word.
  const [sum, weight, most] = [new Float32Array(cells), new Float32Array(cells), new Float32Array(cells)];
  const owns = pages.map((p) => heightAt(height, G, p.x, p.y));
  pages.forEach((p, i) => {
    const own = owns[i];
    const [inner, outer] = [(0.9 * plot.pad[i]) / cell, (2.4 * plot.pad[i]) / cell + 1];
    for (let y = Math.max(0, Math.ceil(p.y - outer)); y <= Math.min(G - 1, p.y + outer); y++) for (let x = Math.max(0, Math.ceil(p.x - outer)); x <= Math.min(G - 1, p.x + outer); x++) {
      const w = step(outer, inner * 0.6, Math.hypot(x - p.x, y - p.y));
      const k = y * G + x;
      const v = w / (1.0001 - w);
      sum[k] += v * own;
      weight[k] += v;
      most[k] = Math.max(most[k], w);
    }
  });
  for (let k = 0; k < cells; k++) if (weight[k]) height[k] += (sum[k] / weight[k] - height[k]) * most[k];
  // Pages that share a cell have pulled at each other: back to their own heights, a little closer each round.
  for (let round = 0; round < 8; round++) pages.forEach((p, i) => {
    const [x, y] = [Math.min(G - 2, Math.floor(p.x)), Math.min(G - 2, Math.floor(p.y))];
    const [u, v] = [p.x - x, p.y - y];
    const share = [(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v];
    const off = (owns[i] - heightAt(height, G, p.x, p.y)) / share.reduce((a, w) => a + w * w, 0);
    [0, 1, G, G + 1].forEach((o, q) => (height[y * G + x + o] += off * share[q]));
  });

  const ground = new Float32Array(4 * cells);
  const cover = new Uint8Array(4 * cells);
  const at = (x: number, y: number) => height[Math.min(G - 1, Math.max(0, y)) * G + Math.min(G - 1, Math.max(0, x))];
  const byte = (v: number) => 255 * Math.min(1, Math.max(0, v));
  const flat = Math.hypot(sun[0], sun[2]) || 1;
  const [sx, sz, climb] = [sun[0] / flat, sun[2] / flat, (sun[1] / flat) * (cell / peak)];
  const looks = Array.from({ length: 8 }, (_, k) => [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)]);
  const wood = noise(wish.seed + 1);
  const dry = SEA - 0.03;
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
    const k = y * G + x;
    const h = height[k];
    const [dx, dz] = [((at(x + 1, y) - at(x - 1, y)) * peak) / (2 * cell), ((at(x, y + 1) - at(x, y - 1)) * peak) / (2 * cell)];
    const slope = Math.hypot(dx, dz);
    const l = 1 / Math.hypot(dx, dz, 1);
    let [lit, open] = [1, 1];
    if (h > dry) {
      // Towards the sun: how far the highest crest stands over the line of light, softer the further off it is.
      for (let s = 1.5; s < 90; s *= 1.09) {
        const over = (heightAt(height, G, x + sx * s, y + sz * s) - h - climb * s) / (climb * s * 0.16 + 0.003);
        if (over > -1) lit = Math.min(lit, 0.5 - 0.5 * over);
        if (lit <= 0) break;
        if (h + climb * s > 1) break;
      }
      let shut = 0;
      for (const [a, b] of looks) {
        let most = 0;
        for (const s of [1.5, 4, 9, 18]) most = Math.max(most, ((heightAt(height, G, x + a * s, y + b * s) - h) * peak) / (s * cell));
        shut += most / Math.hypot(1, most) / 8;
      }
      open = 1 - shut;
    }
    const over = (h - SEA) / (1 - SEA);
    const patch = wood((x * cell) / (sigma * 0.55 + 1.2), (y * cell) / (sigma * 0.55 + 1.2), 4);
    const clear = step(0.2, 0.55, away[k] * Math.max(1, sigma / 5));
    const forest = step(0.035, 0.09, over) * step(0.66, 0.4, over + 0.3 * (patch - 0.5)) * step(1.25, 0.6, slope) * step(0.36, 0.5, patch + 0.22 * flow[k]) * clear;
    ground.set([h, flow[k], silt[k], Math.max(0, lit)], 4 * k);
    cover.set([byte(0.5 - 0.5 * dx * l), byte(0.5 - 0.5 * dz * l), byte(open), byte(forest)], 4 * k);
  }

  // Trees stand where the forest is, by a fixed run of random places.
  const trees: number[] = [];
  let r = wish.seed >>> 0 || 1;
  const random = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let tries = 0; tries < wish.trees * 12 && trees.length < 4 * wish.trees; tries++) {
    const [u, v, own] = [random() * (G - 1), random() * (G - 1), random()];
    if (cover[4 * (Math.round(v) * G + Math.round(u)) + 3] / 255 < 0.25 + 0.6 * random()) continue;
    trees.push(u * cell - extent, v * cell - extent, 0.6 + 0.7 * own * own + 0.2 * random(), random());
  }
  return { size: G, height, ground, cover, trees: Float32Array.from(trees) };
}
