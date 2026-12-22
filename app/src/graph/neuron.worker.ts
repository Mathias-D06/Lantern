// Grows nerve cells off the main thread. A real worker file, because the app's CSP allows no inlined ones.
import { growNeuron, spineShape, type Neuron } from "./neuron";

/** The cell's skin with a share of its spines set on it, as one piece. */
function dressed(c: Neuron, share: number): Neuron {
  const count = Math.floor((c.spines.length / 8) * share);
  if (!count) return c;
  const s = spineShape();
  const [v, t] = [s.position.length / 3, s.index.length];
  const [v0, t0] = [c.position.length / 3, c.index.length];
  const grow = (a: Float32Array) => {
    const out = new Float32Array(3 * (v0 + count * v));
    out.set(a);
    return out;
  };
  const [position, normal, branch] = [grow(c.position), grow(c.normal), grow(c.branch)];
  const index = new Uint32Array(t0 + count * t);
  index.set(c.index);
  for (let k = 0; k < count; k++) {
    const [fx, fy, fz, dx, dy, dz, long] = c.spines.subarray(8 * k, 8 * k + 8);
    // Any two directions across the spine will do.
    const flat = Math.abs(dy) < 0.9;
    const [ax, ay, az] = flat ? [dz, 0, -dx] : [0, -dz, dy];
    const l = Math.hypot(ax, ay, az) || 1;
    const x = [ax / l, ay / l, az / l];
    const z = [x[1] * dz - x[2] * dy, x[2] * dx - x[0] * dz, x[0] * dy - x[1] * dx];
    const d = [dx, dy, dz];
    // It bends with the skin it stands on, so it needs that skin's place along the branch.
    let [foot, least] = [0, Infinity];
    for (let j = 0; j < 3 * v0; j += 3) {
      const far = (c.position[j] - fx) ** 2 + (c.position[j + 1] - fy) ** 2 + (c.position[j + 2] - fz) ** 2;
      if (far < least) [foot, least] = [j, far];
    }
    for (let j = 0; j < v; j++) {
      const o = 3 * (v0 + k * v + j);
      for (let a = 0; a < 3; a++) {
        const at = (q: Float32Array) => x[a] * q[3 * j] + d[a] * q[3 * j + 1] + z[a] * q[3 * j + 2];
        position[o + a] = [fx, fy, fz][a] + long * at(s.position);
        normal[o + a] = at(s.normal);
      }
      branch.set([c.branch[foot], 0.02, c.branch[foot + 2]], o);
    }
    for (let j = 0; j < t; j++) index[t0 + k * t + j] = v0 + k * v + s.index[j];
  }
  return { ...c, position, normal, branch, index };
}

self.onmessage = (e: MessageEvent<{ seeds: number[]; details: (0 | 1 | 2)[]; spines: number }>) => {
  const { seeds, details, spines } = e.data;
  const out = seeds.map((s) => details.map((d) => (d === 2 ? dressed(growNeuron(s, d), spines) : growNeuron(s, d))));
  (self as unknown as Worker).postMessage(out);
};
