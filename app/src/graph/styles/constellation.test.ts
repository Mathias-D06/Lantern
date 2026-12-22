import { describe, expect, it } from "vitest";
import { figures, pigment } from "./constellation";

describe("a cluster's figure", () => {
  //  0 --- 1        4
  //  |   / |        |
  //  2 --- 3 ------ 5     0-3 are one cluster, 4 and 5 another; 6 is alone
  const pos = [0, 1, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 4, 1, 0, 4, 0, 0, 9, 9, 0];
  const pairs = [0, 1, 0, 2, 1, 2, 1, 3, 2, 3, 3, 5, 5, 4];
  const lines = figures(pos, pairs, [0, 0, 0, 0, 1, 1, 2]);

  it("joins each cluster's pages with as few lines as it takes, and never two clusters", () => {
    expect(lines).toHaveLength(4);
    expect(lines).not.toContainEqual([3, 5]);
  });
  it("leaves out the longest way round", () => {
    expect(lines).not.toContainEqual([1, 2]);
  });
  it("runs from older pages to newer ones, in the order they appeared", () => {
    for (const [a, b] of lines) expect(a).toBeLessThan(b);
    expect(lines.map((l) => l[1])).toEqual([...lines.map((l) => l[1])].sort((a, b) => a - b));
  });
});

describe("hand colouring", () => {
  const hue = ([r, g, b]: number[]) => (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI;
  const paper = [0.83, 0.74, 0.56];
  const srgb = (c: number[]) => c.map((v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
  const [blue, sky] = [[0, 0.168, 0.445], [0.093, 0.456, 0.815]];

  it.each([["orange", [0.791, 0.347, 0]], ["blue", blue], ["pink", [0.604, 0.191, 0.386]], ["sky blue", sky]])("looks %s on cream paper, through both coats", (_, rgb) => {
    const f = pigment(rgb);
    expect(Math.min(...f)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...f)).toBeLessThanOrEqual(1);
    const seen = f.map((v, k) => paper[k] * (0.65 + 0.35 * v) * (0.5 + 0.5 * v));
    const off = ((hue(srgb(seen)) - hue(srgb(rgb)) + 540) % 360) - 180;
    expect(Math.abs(off)).toBeLessThan(6);
  });
  it("keeps the darker of two blues darker", () => {
    const sum = (c: number[]) => pigment(c).reduce((a, b) => a + b);
    expect(sum(blue)).toBeLessThan(sum(sky));
  });
});
