// The seeded force layout, off the main thread. A real worker file, not an inlined one: the app's CSP allows
// scripts from 'self' only (src-tauri/tauri.conf.json).
import type { Data } from "./types";

// shortcut: kept for the run only, so a 1,500-page graph takes about 2 s to settle at each start; save it to
// localStorage when a real vault gets that big.
const cache = new WeakMap<Data, Map<2 | 3, Promise<Float32Array>>>();

export function layout(data: Data, dims: 2 | 3): Promise<Float32Array> {
  const byDims = cache.get(data) ?? new Map<2 | 3, Promise<Float32Array>>();
  cache.set(data, byDims);
  let p = byDims.get(dims);
  if (!p) {
    p = new Promise<Float32Array>((resolve, reject) => {
      const w = new Worker(new URL("./layout.worker.ts", import.meta.url), { type: "module" });
      w.onmessage = (e: MessageEvent<Float32Array>) => {
        w.terminate();
        resolve(e.data);
      };
      w.onerror = (e) => {
        w.terminate();
        byDims.delete(dims); // the next style may try again
        reject(new Error(`layout worker: ${e.message || "failed to start"}`));
      };
      w.postMessage({ ids: data.nodes.map((n) => n.id), pairs: data.pairs, clusters: data.clusterOf, dims });
    });
    byDims.set(dims, p);
  }
  return p;
}
