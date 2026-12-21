// Fixture loading (fake graphs only: app/fixtures/graphs/, F2) and the seeded layout worker.
import type { Data, Graph } from "./types";
import LayoutWorker from "./layout.worker.ts?worker&inline";

const loaders = import.meta.glob<Graph>("../../../../app/fixtures/graphs/graph-*.json", { import: "default" });

export const SIZES = ["small", "medium", "large"] as const;
export type Size = (typeof SIZES)[number];

export function availableSizes(): Size[] {
  return SIZES.filter((s) => Object.keys(loaders).some((k) => k.endsWith(`graph-${s}.json`)));
}

export async function loadGraph(size: Size): Promise<Graph> {
  const key = Object.keys(loaders).find((k) => k.endsWith(`graph-${size}.json`));
  if (!key) throw new Error(`graph-${size}.json is missing: run python tools/tests/make_graph_fixtures.py`);
  return loaders[key]();
}

export function prepare(graph: Graph): Data {
  const index = new Map(graph.nodes.map((n, i) => [n.id, i]));
  const pairs = new Uint32Array(graph.links.length * 2);
  const neighbours: number[][] = graph.nodes.map(() => []);
  graph.links.forEach((l, k) => {
    const a = index.get(l.source)!;
    const b = index.get(l.target)!;
    pairs[2 * k] = a;
    pairs[2 * k + 1] = b;
    neighbours[a].push(b);
    neighbours[b].push(a);
  });
  const groups = [...new Set(graph.nodes.map((n) => n.group))].sort();
  const times = graph.nodes.map((n) => Date.parse(n.created));
  let t0 = Infinity;
  let t1 = -Infinity;
  for (const t of times) {
    if (!Number.isNaN(t)) {
      if (t < t0) t0 = t;
      if (t > t1) t1 = t;
    }
  }
  if (!Number.isFinite(t0)) t0 = t1 = 0;
  const span = Math.max(1, t1 - t0);
  return {
    graph,
    index,
    pairs,
    neighbours,
    groupIndex: new Map(groups.map((g, i) => [g, i])),
    age: Float32Array.from(times, (t) => (Number.isNaN(t) ? 0 : (t - t0) / span)),
  };
}

const cache = new Map<string, Promise<Float32Array>>();
export const layoutTimes: Record<string, number> = {};

/** A seeded d3-force-3d layout, computed once per graph and dimension in a worker and cached for the session. */
export function layout(data: Data, size: string, dims: 2 | 3): Promise<Float32Array> {
  const key = `${size}-${dims}`;
  let p = cache.get(key);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const w = new LayoutWorker();
      const t0 = performance.now();
      w.onmessage = (e: MessageEvent<Float32Array>) => {
        layoutTimes[key] = performance.now() - t0;
        w.terminate();
        resolve(e.data);
      };
      w.onerror = (e) => reject(new Error(e.message));
      w.postMessage({ ids: data.graph.nodes.map((n) => n.id), pairs: data.pairs, clusters: data.graph.nodes.map((n) => n.cluster), dims });
    });
    cache.set(key, p);
  }
  return p;
}
