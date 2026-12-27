// The shape of a human brain, made from code (Y1). Millimetres: x to the side, y up, z to the front; the middle of the
// brain is near 0. Everything here is a signed distance: below 0 is inside.
import { rng } from "./random";

type V3 = [number, number, number];

/** Two shapes run into each other over `k` mm, and what two shapes share. */
const blend = (a: number, b: number, k: number) => Math.min(a, b) - Math.max(k - Math.abs(a - b), 0) ** 2 / (4 * k);
const carve = (a: number, b: number, k: number) => -blend(-a, -b, k);

function ellipsoid(x: number, y: number, z: number, a: number, b: number, c: number) {
  const k = Math.hypot(x / a, y / b, z / c);
  const g = Math.hypot(x / (a * a), y / (b * b), z / (c * c));
  return g < 1e-9 ? -Math.min(a, b, c) : (k * (k - 1)) / g;
}

/** One half without its folds; x runs outwards from the middle. */
function half(x: number, y: number, z: number) {
  let d = ellipsoid(x - 27, y - 14, z - 2, 39, 47, 74); // parietal lobe, and the bulk
  d = blend(d, ellipsoid(x - 25, y - 6, z - 44, 29, 36, 42), 14); // frontal
  d = blend(d, ellipsoid(x - 21, y, z + 60, 25, 30, 32), 14); // occipital
  d = carve(d, -(y + 20 + 0.1 * z), 12); // flat underneath
  const [c, s] = [Math.cos(0.2), Math.sin(0.2)];
  const [ty, tz] = [(y + 24) * c + (z - 8) * s, (z - 8) * c - (y + 24) * s];
  d = blend(d, ellipsoid(x - 46, ty, tz, 19, 17, 47), 5); // temporal
  // The groove above the temporal lobe.
  const up = y + 6 + 0.288 * (z - 10);
  const along = Math.max(0, Math.abs(z - 8) - 42);
  d += 7 * Math.exp(-((up / 3.6) ** 2) - (along / 9) ** 2) * Math.min(1, Math.max(0, (x - 38) / 14));
  return carve(d, 2.6 - x, 3); // the gap down the middle
}

function cerebellum(x: number, y: number, z: number) {
  return blend(ellipsoid(x - 24, y + 41, z + 46, 28, 18, 25), ellipsoid(x, y + 40, z + 46, 16, 15, 20), 8);
}

const STEM_FOOT = -80;
function stem(x: number, y: number, z: number) {
  const t = Math.min(1, Math.max(0, (-18 - y) / 62));
  const tube = Math.max(Math.hypot(x, z + 10 + 14 * t) - (10.5 - 3 * t), y + 18, STEM_FOOT - y);
  return blend(tube, ellipsoid(x, y + 38, z + 10, 15, 14, 13), 6);
}

/** Folds: waves of one length running every way add up to a pattern whose noughts are long winding lines, evenly spaced.
 *  Those are the grooves. The two sides differ. */
function waves(seed: number): Float64Array {
  const { u } = rng(seed);
  const out = new Float64Array(4 * 44);
  for (let i = 0; i < 44; i++) {
    const [z, a, k] = [2 * u() - 1, 2 * Math.PI * u(), ((2 * Math.PI) / 27) * (0.88 + 0.24 * u())];
    const s = Math.sqrt(1 - z * z);
    out.set([k * s * Math.cos(a), k * s * Math.sin(a), k * z, 2 * Math.PI * u()], 4 * i);
  }
  return out;
}
const WAVES = [waves(3), waves(8)];
/** 0 along the middle of a groove, away from it on either side. */
function winding(side: number, x: number, y: number, z: number) {
  const w = WAVES[side > 0 ? 0 : 1];
  let s = 0;
  for (let i = 0; i < w.length; i += 4) s += Math.cos(w[i] * x + w[i + 1] * y + w[i + 2] * z + w[i + 3]);
  return s / Math.sqrt(w.length / 8);
}
/** Up to 1.4 mm out on a ridge, 3 mm in at the bottom of a groove. */
const fold = (s: number) => 1.4 - 4.4 * Math.exp(-((s / 0.36) ** 2));

/** Distance to the brain's surface, smooth or with its folds. */
export function brain(x: number, y: number, z: number, folds = true): number {
  const ax = Math.abs(x);
  const [h, c, s] = [half(ax, y, z), cerebellum(ax, y, z), stem(x, y, z)];
  const d = Math.min(h, c, s);
  if (!folds || Math.abs(d) > 5) return d;
  return Math.min(
    h < 9 ? h - fold(winding(x, ax, y, z)) : h,
    c + 0.9 * Math.cos((y + 0.25 * z + 0.004 * x * x) * 1.35), // finer and level
    s,
  );
}
/** How far from the middle of a groove a point lies, 0 for right in it; 9 on the cerebellum, whose leaves are finer than
 *  any mesh, and 4 on the smooth stem. Drawn from this, a groove is sharper than the mesh it's in. */
export function height(x: number, y: number, z: number): number {
  const ax = Math.abs(x);
  const [h, c, s] = [half(ax, y, z), cerebellum(ax, y, z), stem(x, y, z)];
  return h < c && h < s ? winding(x, ax, y, z) : c < s ? 9 : 4;
}

/** The way out from the surface, not normalised: its length is the slope. */
export function slope(x: number, y: number, z: number, folds = true): V3 {
  const e = 0.4;
  const f = (a: number, b: number, c: number) => brain(a, b, c, folds);
  return [(f(x + e, y, z) - f(x - e, y, z)) / (2 * e), (f(x, y + e, z) - f(x, y - e, z)) / (2 * e), (f(x, y, z + e) - f(x, y, z - e)) / (2 * e)];
}

/** Moves a point onto the surface, `deep` mm under it. */
export function settle(p: V3, folds: boolean, deep = 0, rounds = 5): V3 {
  for (let k = 0; k < rounds; k++) {
    const d = brain(...p, folds) + deep;
    if (Math.abs(d) < 0.05) break;
    const g = slope(...p, folds);
    const l = Math.max(0.25, g[0] ** 2 + g[1] ** 2 + g[2] ** 2);
    for (let a = 0; a < 3; a++) p[a] -= (0.85 * d * g[a]) / l;
  }
  return p;
}

/** mm² of it, about. */
export const AREA = 75_000;
const BOX: [V3, V3] = [[-72, STEM_FOOT - 4, -104], [72, 68, 94]];

/** Nothing of the brain stands in front of a point of the surface: not so on the inner sides of the halves, for one. */
function open(p: V3, n: V3) {
  const l = Math.hypot(...n) || 1;
  for (let d = 5; d < 45; d += 4) if (brain(p[0] + (n[0] / l) * d, p[1] + (n[1] / l) * d, p[2] + (n[2] / l) * d, false) < 0) return false;
  return true;
}

/** Places spread evenly over the part of the surface that can be seen from outside, and which way each faces. The same
 *  every time. */
export function places(count: number): { at: Float32Array; out: Float32Array } {
  const { u } = rng(5);
  const pool: V3[] = [];
  while (pool.length < 9 * count) {
    const p = BOX[0].map((v, a) => v + (BOX[1][a] - v) * u()) as V3;
    if (Math.abs(brain(...p, false)) > 7) continue;
    settle(p, false, 0, 3);
    if (Math.abs(p[0]) > 0.4 && p[1] > STEM_FOOT + 1 && open(p, slope(...p, false))) pool.push(p);
  }
  // Take a point when nothing taken is within r; loosen r until there are enough.
  const taken: V3[] = [];
  const used = new Uint8Array(pool.length);
  for (let r = Math.sqrt(AREA / count) * 1.4; taken.length < count; r *= 0.93) {
    const grid = new Map<number, V3[]>();
    const key = (x: number, y: number, z: number) => (Math.floor(x / r) + 500) * 1e6 + (Math.floor(y / r) + 500) * 1e3 + Math.floor(z / r) + 500;
    const put = (p: V3) => {
      const k = key(...p);
      const cell = grid.get(k);
      if (cell) cell.push(p);
      else grid.set(k, [p]);
    };
    taken.forEach(put);
    for (let i = 0; i < pool.length && taken.length < count; i++) {
      if (used[i]) continue;
      const p = pool[i];
      let free = true;
      for (let a = -1; a <= 1 && free; a++) for (let b = -1; b <= 1 && free; b++) for (let c = -1; c <= 1 && free; c++) {
        for (const q of grid.get(key(p[0] + a * r, p[1] + b * r, p[2] + c * r)) ?? []) {
          if ((q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2 < r * r) {
            free = false;
            break;
          }
        }
      }
      if (!free) continue;
      used[i] = 1;
      taken.push(p);
      put(p);
    }
  }
  const [at, out] = [new Float32Array(3 * count), new Float32Array(3 * count)];
  taken.forEach((p, i) => {
    const n = slope(...p, false);
    const l = Math.hypot(...n) || 1;
    out.set(n.map((v) => v / l), 3 * i);
    at.set(settle(p, true, -0.8), 3 * i); // the cells lie on the folds, or the surface would veil them
  });
  return { at, out };
}

/** The surface as triangles, one crossing per grid cell pulled to the middle of its edges' crossings ("surface nets",
 *  Gibson 1998; written from the idea). */
export function surface(step: number): { position: Float32Array; normal: Float32Array; index: Uint32Array } {
  const size = BOX[0].map((v, a) => Math.ceil((BOX[1][a] - v) / step) + 1);
  const [nx, ny, nz] = size;
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const d = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) d[at(i, j, k)] = brain(BOX[0][0] + i * step, BOX[0][1] + j * step, BOX[0][2] + k * step);
  const id = new Int32Array(d.length).fill(-1);
  const position: number[] = [];
  const index: number[] = [];
  const edges = [[0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3], [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7]];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const v = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => d[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]);
    const inside = v.reduce((s, q) => s + (q < 0 ? 1 : 0), 0);
    if (inside === 0 || inside === 8) continue;
    const sum = [0, 0, 0];
    let hits = 0;
    for (const [a, b] of edges) {
      if (v[a] < 0 === v[b] < 0) continue;
      const t = v[a] / (v[a] - v[b]);
      for (let q = 0; q < 3; q++) sum[q] += ((a >> q) & 1) + t * (((b >> q) & 1) - ((a >> q) & 1));
      hits++;
    }
    id[at(i, j, k)] = position.length / 3;
    position.push(...[i, j, k].map((c, q) => BOX[0][q] + (c + sum[q] / hits) * step));
  }
  // One square around every grid edge that goes through the surface.
  const across = [[[0, 1, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0]], [[1, 0, 0], [0, 1, 0]]];
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const here = d[at(i, j, k)] < 0;
    for (let q = 0; q < 3; q++) {
      if (here === d[at(i + (q === 0 ? 1 : 0), j + (q === 1 ? 1 : 0), k + (q === 2 ? 1 : 0))] < 0) continue;
      const [u, v] = across[q];
      const c = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => id[at(i - a * u[0] - b * v[0], j - a * u[1] - b * v[1], k - a * u[2] - b * v[2])]);
      if (here) index.push(c[0], c[1], c[2], c[0], c[2], c[3]);
      else index.push(c[0], c[2], c[1], c[0], c[3], c[2]);
    }
  }
  const normal = new Float32Array(position.length);
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [3 * index[t], 3 * index[t + 1], 3 * index[t + 2]];
    const [ux, uy, uz] = [position[b] - position[a], position[b + 1] - position[a + 1], position[b + 2] - position[a + 2]];
    const [vx, vy, vz] = [position[c] - position[a], position[c + 1] - position[a + 1], position[c + 2] - position[a + 2]];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const o of [a, b, c]) for (let q = 0; q < 3; q++) normal[o + q] += n[q];
  }
  for (let i = 0; i < normal.length; i += 3) {
    const l = Math.hypot(normal[i], normal[i + 1], normal[i + 2]) || 1;
    for (let q = 0; q < 3; q++) normal[i + q] /= l;
  }
  return { position: Float32Array.from(position), normal, index: Uint32Array.from(index) };
}
