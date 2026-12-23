// The brain and who lives where on it, off the main thread. It comes back in the scene's units, as plain arrays.
import { AREA, height, places, surface } from "./brain";
import { separate } from "./physics";
import { Regions } from "./regions";
import type { Whole } from "./types";

const PLACES = 5000;
const ROOM = 5; // between neighbours, in page radii

export interface Brain {
  /** Of each page in `whole`: its place, and which way the surface faces there. */
  home: Float32Array;
  out: Float32Array;
  /** The surface, with each point's `height`. */
  skin: { position: Float32Array; normal: Float32Array; ridge: Float32Array; index: Uint32Array };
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
  const skin = surface(2);
  const p = skin.position;
  const ridge = new Float32Array(p.length / 3);
  for (let i = 0; i < ridge.length; i++) ridge[i] = height(p[3 * i], p[3 * i + 1], p[3 * i + 2]);
  for (let i = 0; i < p.length; i++) p[i] *= scale;
  return { home, out, skin: { ...skin, ridge }, scale, ms: Math.round(performance.now() - started) };
}

self.onmessage = (e: MessageEvent<Whole>) => {
  const b = makeBrain(e.data);
  (self as unknown as Worker).postMessage(b, [b.home.buffer, b.out.buffer, b.skin.position.buffer, b.skin.normal.buffer, b.skin.ridge.buffer, b.skin.index.buffer]);
};
