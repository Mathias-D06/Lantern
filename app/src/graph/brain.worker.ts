// The brain and who lives where on it, off the main thread. It comes back in the scene's units, as plain arrays.
import { AREA, height, places, surface } from "./brain";
import { separate } from "./physics";
import { Regions } from "./regions";
import type { Whole } from "./types";

const PLACES = 5000;
const SPARE = 1600;
const ROOM = 5; // between neighbours, in page radii

export interface Brain {
  /** Of each page in `whole`: its place, and which way the surface faces there. */
  home: Float32Array;
  out: Float32Array;
  /** Free places for cells that aren't pages, in no order: x y z, and which way each faces. */
  spare: { at: Float32Array; out: Float32Array };
  /** The surface, with each point's `height`, its cluster in `whole`, and 1 where two regions meet. */
  skin: { position: Float32Array; normal: Float32Array; ridge: Float32Array; area: Uint16Array; border: Float32Array; index: Uint32Array };
  /** Units per mm. */
  scale: number;
  ms: number;
}

/** Smaller steps than off the brain, or the hubs' branches would hide it. */
export const cellRadius = (linksIn: number) => 2.4 + 0.5 * Math.sqrt(linksIn);

export function makeBrain(whole: Whole): Brain {
  const started = performance.now();
  const n = whole.ids.length;
  const land = places(PLACES);
  const regions = new Regions(land, { clusterOf: whole.clusterOf, clusters: whole.clusters.length, pairs: whole.pairs }).upTo();
  const radius = Float32Array.from(whole.linksIn, cellRadius);
  const scale = (ROOM * radius.reduce((a, r) => a + r, 0)) / n / Math.sqrt(AREA / n);
  const [home, out] = [new Float32Array(3 * n), new Float32Array(3 * n)];
  for (let i = 0; i < n; i++) {
    home.set(regions.placeOf(i).map((v) => v * scale), 3 * i);
    const f = 3 * regions.footOf(i);
    out.set(land.out.subarray(f, f + 3), 3 * i);
  }
  separate(home, radius.map((r) => 0.72 * r), 0.6, [1, 1, 1]);
  const taken = new Set(regions.spot);
  const free = Array.from({ length: PLACES }, (_, i) => i).filter((i) => !taken.has(i)).sort((a, b) => ((a * 7919) % 10007) - ((b * 7919) % 10007)).slice(0, SPARE);
  const spare = {
    at: Float32Array.from(free.flatMap((i) => [...land.at.subarray(3 * i, 3 * i + 3)]), (v) => v * scale),
    out: Float32Array.from(free.flatMap((i) => [...land.out.subarray(3 * i, 3 * i + 3)])),
  };
  const skin = surface(2);
  const p = skin.position;
  const ridge = new Float32Array(p.length / 3);
  for (let i = 0; i < ridge.length; i++) ridge[i] = height(p[3 * i], p[3 * i + 1], p[3 * i + 2]);
  const own = regions.own.map((r) => r % whole.clusters.length);
  const area = Uint16Array.from(nearest(p, land.at), (i) => Math.max(0, own[i]));
  const border = new Float32Array(ridge.length);
  for (let t = 0; t < skin.index.length; t += 3) {
    const [a, b, c] = skin.index.subarray(t, t + 3);
    if (area[a] !== area[b] || area[b] !== area[c]) border[a] = border[b] = border[c] = 1;
  }
  for (let i = 0; i < p.length; i++) p[i] *= scale;
  return { home, out, spare, skin: { ...skin, ridge, area, border }, scale, ms: Math.round(performance.now() - started) };
}

/** For each point the nearest of `spots`. */
function nearest(points: Float32Array, spots: Float32Array): Int32Array {
  const size = 9;
  const grid = new Map<number, number[]>();
  const key = (x: number, y: number, z: number) => (x + 50) * 10_000 + (y + 50) * 100 + z + 50;
  const cell = (v: number) => Math.floor(v / size);
  for (let i = 0; i < spots.length / 3; i++) {
    const k = key(cell(spots[3 * i]), cell(spots[3 * i + 1]), cell(spots[3 * i + 2]));
    const list = grid.get(k);
    if (list) list.push(i);
    else grid.set(k, [i]);
  }
  const out = new Int32Array(points.length / 3);
  for (let i = 0; i < out.length; i++) {
    const [x, y, z] = points.subarray(3 * i, 3 * i + 3);
    let [best, least] = [0, Infinity];
    // Wider and wider, one round further than the first hit: the inner walls have no places of their own.
    for (let r = 1, more = 1; more >= 0 && r < 9; r++) {
      if (least < Infinity) more--;
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r; c <= r; c++) {
        if (r > 1 && Math.max(Math.abs(a), Math.abs(b), Math.abs(c)) < r) continue;
        for (const j of grid.get(key(cell(x) + a, cell(y) + b, cell(z) + c)) ?? []) {
          const d = (spots[3 * j] - x) ** 2 + (spots[3 * j + 1] - y) ** 2 + (spots[3 * j + 2] - z) ** 2;
          if (d < least) [best, least] = [j, d];
        }
      }
    }
    out[i] = best;
  }
  return out;
}

self.onmessage = (e: MessageEvent<Whole>) => {
  const b = makeBrain(e.data);
  (self as unknown as Worker).postMessage(b, [b.home.buffer, b.out.buffer, b.spare.at.buffer, b.spare.out.buffer, b.skin.position.buffer, b.skin.normal.buffer, b.skin.ridge.buffer, b.skin.area.buffer, b.skin.border.buffer, b.skin.index.buffer]);
};
