import { describe, expect, it } from "vitest";
import { Firing, SPEED } from "./firing";

const ring = (n: number) => Uint32Array.from(Array.from({ length: n }, (_, i) => [i, (i + 1) % n]).flat());
function run(f: Firing, seconds: number, n: number, links: number, hover: number | null = null) {
  const fires: [number, number][] = [];
  const arrivals: [number, number, number][] = [];
  for (let t = 0; t < seconds * 60; t++) f.step(1 / 60, n, links, hover, (i) => fires.push([i, f.time]), (k, way) => arrivals.push([k, way, f.time]));
  return { fires, arrivals };
}

describe("firing", () => {
  it("never makes a cell flash more than twice a second, even when it's pushed all the time", () => {
    const n = 40;
    const all = Uint32Array.from(Array.from({ length: n }, (_, i) => Array.from({ length: i }, (_, j) => [i, j]).flat()).flat());
    const f = new Firing(n, all, new Float32Array(all.length / 2).fill(5));
    const { fires } = run(f, 30, n, all.length / 2, 3);
    expect(fires.length).toBeGreaterThan(50);
    for (let i = 0; i < n; i++) {
      const at = fires.filter((x) => x[0] === i).map((x) => x[1]);
      for (let k = 1; k < at.length; k++) expect(at[k] - at[k - 1]).toBeGreaterThan(0.49);
    }
  });

  it("comes to life by itself without ever becoming a storm", () => {
    for (const n of [1, 3, 15, 1500]) {
      const f = new Firing(n, ring(n), new Float32Array(n).fill(30));
      const { fires } = run(f, 40, n, n);
      expect(fires.length).toBeGreaterThan(0);
      expect(fires.length / 40 / n).toBeLessThan(0.25);
    }
  });

  it("carries an impulse at its speed, and hovering wakes a cell", () => {
    const f = new Firing(2, Uint32Array.from([0, 1]), [84]);
    f.excite(1);
    const { fires, arrivals } = run(f, 4, 2, 1);
    const first = fires.find((x) => x[0] === 1)!;
    expect(first[1]).toBeLessThan(0.05);
    const hit = arrivals.find((a) => a[1] === 1)!; // from its second page
    expect(hit[2] - first[1]).toBeCloseTo(84 / SPEED, 1);
    const calm = run(new Firing(30, new Uint32Array(0), []), 6, 30, 0).fires.filter((x) => x[0] === 9).length;
    const woken = run(new Firing(30, new Uint32Array(0), []), 6, 30, 0, 9).fires.filter((x) => x[0] === 9).length;
    expect(woken).toBeGreaterThan(calm + 1);
  });

  it("forgets impulses on links the timeline has taken away", () => {
    const f = new Firing(2, Uint32Array.from([0, 1]), [84]);
    f.excite(0);
    run(f, 0.5, 2, 1);
    expect(run(f, 4, 1, 0).arrivals).toEqual([]);
  });
});
