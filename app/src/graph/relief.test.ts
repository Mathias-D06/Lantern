import { describe, expect, it } from "vitest";
import { heightAt } from "./erosion";
import { rng } from "./random";
import { cellOf, landscape, Rule, SEA, type Plot } from "./relief";
import { routes, WAY_POINTS } from "./routes";

const plot = (n: number, extent = 100): Plot => {
  const r = rng(n);
  return {
    x: Float32Array.from({ length: n }, () => (r.u() - 0.5) * extent), z: Float32Array.from({ length: n }, () => (r.u() - 0.5) * extent),
    links: Array.from({ length: n }, () => Math.floor(12 * r.u() * r.u())), extent, sigma: 5, peak: 20, pad: new Float32Array(n).fill(0.8),
  };
};
const pagesOn = (p: Plot, h: Float32Array, size: number) => Array.from(p.x, (x, i) => heightAt(h, size, cellOf(x, p.extent, size), cellOf(p.z[i], p.extent, size)));
const wish = { size: 192, seed: 3, strength: 0.8, trees: 500, sun: [-0.6, 0.6, -0.53] as [number, number, number] };

describe("the land under the pages", () => {
  for (const n of [1, 3, 15, 400]) {
    it(`ranks ${n} pages as the rule does, after weathering`, () => {
      const p = plot(n);
      const [by, now] = [pagesOn(p, new Rule(p, wish.size).at(n), wish.size), pagesOn(p, landscape(p, wish).height, wish.size)];
      const order = by.map((_, i) => i).sort((a, b) => by[b] - by[a]);
      by.forEach((v, i) => expect(Math.abs(v - now[i])).toBeLessThan(0.004));
      for (let k = 1; k < n; k++) if (by[order[k - 1]] - by[order[k]] > 0.008) expect(now[order[k - 1]]).toBeGreaterThan(now[order[k]]);
    });
  }

  it("only ever rises as pages are added, and hardly depends on the grid", () => {
    const p = plot(60);
    const [small, big] = [new Rule(p, 96), new Rule(p, 256)];
    const [half, all] = [small.at(30), small.at(60)];
    half.forEach((v, k) => expect(v).toBeLessThanOrEqual(all[k] + 1e-6));
    const [a, b] = [pagesOn(p, all, 96), pagesOn(p, big.at(60), 256)];
    a.forEach((v, i) => expect(Math.abs(v - b[i])).toBeLessThan(0.05));
  });

  it("gives finite numbers, forest and trees on dry land only, and the same land every time", () => {
    const p = plot(40);
    const [a, b] = [landscape(p, wish), landscape(p, wish)];
    expect(a.ground.every(Number.isFinite)).toBe(true);
    expect(a.ground).toEqual(b.ground);
    expect(a.trees.length).toBeGreaterThan(0);
    for (let k = 0; k < a.trees.length; k += 4) {
      expect(heightAt(a.height, a.size, cellOf(a.trees[k], p.extent, a.size), cellOf(a.trees[k + 1], p.extent, a.size))).toBeGreaterThan(SEA);
    }
  });
});

describe("ways between pages", () => {
  // A ridge down the middle of the map with one gap in it, and sea everywhere else.
  const size = 48;
  const height = Float32Array.from({ length: size * size }, (_, k) => (k % size > 20 && k % size < 28 && Math.floor(k / size) !== 40 ? 0.6 : 0));
  it("goes by sea through the gap, starts and ends on the pages, and is evenly spread", () => {
    const [way] = routes(height, size, SEA, [5.3, 30], [[42.6, 30]]);
    expect(way.length).toBe(2 * WAY_POINTS);
    expect([way[0], way[1], way.at(-2), way.at(-1)].map((v) => v!.toFixed(1))).toEqual(["5.3", "30.0", "42.6", "30.0"]);
    expect(Math.max(...way.filter((_, k) => k % 2))).toBeGreaterThan(35);
    const steps = Array.from({ length: WAY_POINTS - 1 }, (_, k) => Math.hypot(way[2 * k + 2] - way[2 * k], way[2 * k + 3] - way[2 * k + 1]));
    expect(Math.max(...steps)).toBeLessThan(2 * Math.min(...steps));
  });
  it("copes with two pages in one place", () => {
    const [way] = routes(height, size, SEA, [5, 5], [[5, 5]]);
    expect(way.every(Number.isFinite)).toBe(true);
  });
});
