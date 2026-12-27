// The seeded force layout, off the main thread. A real worker file, not an inlined one: the app's CSP allows
// scripts from 'self' only (src-tauri/tauri.conf.json).
import type { Brain } from "./brain.worker";
import type { Data, Whole } from "./types";

// shortcut: kept for the run only, so a 1,500-page graph takes about 2 s to settle at each start; save it to
// localStorage when a real vault gets that big.
const cache = new WeakMap<Data, Map<2 | 3, Promise<Float32Array>>>();

export function layout(data: Data, dims: 2 | 3): Promise<Float32Array> {
  const byDims = cache.get(data) ?? new Map<2 | 3, Promise<Float32Array>>();
  cache.set(data, byDims);
  let p = byDims.get(dims);
  if (!p) {
    const w = new Worker(new URL("./layout.worker.ts", import.meta.url), { type: "module" });
    p = ask<Float32Array>(w, { ids: data.nodes.map((n) => n.id), pairs: data.pairs, clusters: data.clusterOf, dims });
    p.catch(() => byDims.delete(dims)); // the next style may try again
    byDims.set(dims, p);
  }
  return p;
}

/** One question to a worker made for it. */
function ask<T>(w: Worker, question: unknown): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    w.onmessage = (e: MessageEvent<T>) => {
      w.terminate();
      resolve(e.data);
    };
    w.onerror = (e) => {
      w.terminate();
      reject(new Error(`layout worker: ${e.message || "failed to start"}`));
    };
    w.postMessage(question);
  });
}

const brains = new WeakMap<Whole, Promise<Brain>>();

export function brainOf(whole: Whole): Promise<Brain> {
  let p = brains.get(whole);
  if (!p) {
    p = ask<Brain>(new Worker(new URL("./brain.worker.ts", import.meta.url), { type: "module" }), whole);
    p.catch(() => brains.delete(whole));
    brains.set(whole, p);
  }
  return p;
}
