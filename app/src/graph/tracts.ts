// How links run through the brain, as its white matter does: short ones along the surface from fold to fold, long ones
// inside, where all that join the same two regions share a path, and those between the halves cross in the middle.
import type { Brain } from "./brain.worker";
import type { Data } from "./types";

/** mm: up to here a link stays on the surface, and from here on it's all the way inside. */
const NEAR = 16;
const FAR = 46;
/** Where the halves are joined, and the heart of the right one, in mm. */
const BRIDGE = [0, 9, -4];
const CORE = [21, 9, -2];

export interface Tracts {
  /** Per link the two middle points of its curve (cubic Bézier): x y z and how deep it goes, 0 to 1; then x y z. */
  out: Float32Array;
  back: Float32Array;
  long: Float32Array;
}

export function tracts(brain: Pick<Brain, "home" | "out" | "scale">, data: Pick<Data, "pairs" | "slot" | "whole">): Tracts {
  const { home, out: way, scale: k } = brain;
  const { pairs, slot, whole } = data;
  const n = pairs.length / 2;
  // Each region's gate, on either half: the way in from there, whatever pages are hidden.
  const gates = new Map<number, number[]>();
  const gateOf = (page: number) => 2 * whole.clusterOf[page] + (home[3 * page] > 0 ? 1 : 0);
  for (let p = 0; p < whole.ids.length; p++) {
    const g = gates.get(gateOf(p)) ?? [0, 0, 0, 0];
    for (let a = 0; a < 3; a++) g[a] += home[3 * p + a];
    g[3]++;
    gates.set(gateOf(p), g);
  }
  for (const [id, g] of gates) for (let a = 0; a < 3; a++) g[a] = 0.45 * (g[a] / g[3]) + 0.55 * CORE[a] * k * (a || id % 2 ? 1 : -1);

  const room = Math.max(1, n); // the GPU takes no empty buffers
  const [out, back, long] = [new Float32Array(4 * room), new Float32Array(3 * room), new Float32Array(room)];
  for (let i = 0; i < n; i++) {
    const [p, q] = [slot[pairs[2 * i]], slot[pairs[2 * i + 1]]];
    const [a, b] = [p, q].map((s) => [home[3 * s], home[3 * s + 1], home[3 * s + 2]]);
    const [na, nb] = [p, q].map((s) => [way[3 * s], way[3 * s + 1], way[3 * s + 2]]);
    const ab = b.map((v, c) => v - a[c]);
    const over = a[0] * b[0] < 0;
    const t = Math.min(1, Math.max(0, (Math.hypot(...ab) / k - NEAR) / (FAR - NEAR)));
    const deep = over ? 1 : t * t * (3 - 2 * t);
    // On the surface it leaves and arrives along the surface.
    const [ua, ub] = [na, nb].map((m) => m.reduce((s, v, c) => s + v * ab[c], 0));
    const [ga, gb] = [gates.get(gateOf(p))!, gates.get(gateOf(q))!];
    const c = a.map((v, x) => (1 - deep) * (v + (ab[x] - na[x] * ua) / 3) + deep * ga[x]);
    const d = b.map((v, x) => (1 - deep) * (v - (ab[x] - nb[x] * ub) / 3) + deep * gb[x]);
    if (over) for (let x = 0; x < 3; x++) {
      const by = (BRIDGE[x] * k - (a[x] + 3 * c[x] + 3 * d[x] + b[x]) / 8) * (4 / 3);
      c[x] += by;
      d[x] += by;
    }
    out.set([...c, deep], 4 * i);
    back.set(d, 3 * i);
    let last = a;
    for (let s = 1; s <= 12; s++) {
      const at = bezier(a, c, d, b, s / 12);
      long[i] += Math.hypot(at[0] - last[0], at[1] - last[1], at[2] - last[2]);
      last = at;
    }
  }
  return { out, back, long };
}

export function bezier(a: ArrayLike<number>, c: ArrayLike<number>, d: ArrayLike<number>, b: ArrayLike<number>, t: number): number[] {
  const u = 1 - t;
  return [0, 1, 2].map((x) => u * u * u * a[x] + 3 * u * u * t * c[x] + 3 * u * t * t * d[x] + t * t * t * b[x]);
}
