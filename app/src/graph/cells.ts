// The nerve cells' shapes, grown in workers and kept for as long as the app runs: a cell looks the same tomorrow.
import type { Neuron } from "./neuron";

const HANDS = 3;
const kept = new Map<string, Promise<Neuron[][]>>();

/** `count` cells, each at every one of `details`; `spines`: the share of its spines the most detailed one carries. */
export function cells(count: number, details: (0 | 1 | 2)[], spines: number): Promise<Neuron[][]> {
  const key = `${count} ${details} ${spines}`;
  const known = kept.get(key);
  if (known) return known;
  const seeds = Array.from({ length: count }, (_, i) => i + 1);
  const shares = Array.from({ length: Math.min(HANDS, count) }, (_, h) => seeds.filter((s) => s % Math.min(HANDS, count) === h));
  const job = Promise.all(shares.map((mine) => new Promise<[number[], Neuron[][]]>((resolve, reject) => {
    const w = new Worker(new URL("./neuron.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e: MessageEvent<Neuron[][]>) => {
      w.terminate();
      resolve([mine, e.data]);
    };
    w.onerror = (e) => {
      w.terminate();
      kept.delete(key);
      reject(new Error(`cell worker: ${e.message || "failed to start"}`));
    };
    w.postMessage({ seeds: mine, details, spines });
  }))).then((done) => {
    const out: Neuron[][] = [];
    for (const [mine, made] of done) mine.forEach((s, k) => (out[s - 1] = made[k]));
    return out;
  });
  kept.set(key, job);
  return job;
}
