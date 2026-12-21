// A seeded force layout off the main thread (prior art: off-thread physics, docs/research/graph-visuals.md).
// Same input, same positions: start points come from a hash of each id and the random source is seeded.
import { forceCenter, forceLink, forceManyBody, forceSimulation, forceX, forceY, forceZ } from "d3-force-3d";

function hashUnit(str: string, seed: number): number {
  let h = (2166136261 ^ seed) >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h / 0xffffffff;
}

function lcg(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 0x100000000);
}

self.onmessage = (e: MessageEvent<{ ids: string[]; pairs: Uint32Array; clusters: number[]; dims: 2 | 3 }>) => {
  const { ids, pairs, clusters, dims } = e.data;
  const n = ids.length;
  // Each cluster gets a home on a golden-angle spiral (a sphere in 3D), bigger clusters further apart, and its
  // nodes are pulled gently towards it, so clusters read as islands instead of one tangle.
  const sizes = new Map<number, number>();
  for (const c of clusters) sizes.set(c, (sizes.get(c) ?? 0) + 1);
  const order = [...sizes.keys()].sort((a, b) => a - b);
  const scale = 5 * Math.sqrt(n);
  const home = new Map<number, [number, number, number]>();
  order.forEach((c, k) => {
    const t = (k + 0.5) / order.length;
    const r = scale * Math.sqrt(t);
    const a = k * 2.39996;
    const y3 = 1 - 2 * t;
    home.set(c, dims === 3
      ? [scale * Math.sqrt(1 - y3 * y3) * Math.cos(a), scale * y3, scale * Math.sqrt(1 - y3 * y3) * Math.sin(a)]
      : [r * Math.cos(a), r * Math.sin(a), 0]);
  });
  const nodes = ids.map((id, i) => {
    const h = home.get(clusters[i])!;
    const j = 4 * Math.sqrt(sizes.get(clusters[i])!);
    return {
      x: h[0] + (hashUnit(id, 1) - 0.5) * j,
      y: h[1] + (hashUnit(id, 2) - 0.5) * j,
      z: dims === 3 ? h[2] + (hashUnit(id, 3) - 0.5) * j : 0,
    };
  });
  const links = [];
  for (let k = 0; k < pairs.length; k += 2) links.push({ source: pairs[k], target: pairs[k + 1] });
  const same = (l: { source: { index: number }; target: { index: number } }) =>
    clusters[l.source.index] === clusters[l.target.index];
  const sim = forceSimulation(nodes, dims)
    .randomSource(lcg(20261221))
    .force("link", forceLink(links).distance((l: never) => (same(l) ? 14 : 40)).strength((l: never) => (same(l) ? 0.6 : 0.02)))
    .force("charge", forceManyBody().strength(-30).theta(0.9))
    .force("x", forceX((_: unknown, i: number) => home.get(clusters[i])![0]).strength(0.04))
    .force("y", forceY((_: unknown, i: number) => home.get(clusters[i])![1]).strength(0.04))
    .force("center", forceCenter())
    .stop();
  if (dims === 3) sim.force("z", forceZ((_: unknown, i: number) => home.get(clusters[i])![2]).strength(0.04));
  const ticks = n > 5000 ? 160 : 300;
  for (let i = 0; i < ticks; i++) sim.tick();
  const out = new Float32Array(n * 3);
  nodes.forEach((p, i) => {
    out[3 * i] = p.x;
    out[3 * i + 1] = p.y;
    out[3 * i + 2] = dims === 3 ? p.z : 0;
  });
  (self as unknown as Worker).postMessage(out, [out.buffer]);
};
