import { describe, expect, it } from "vitest";
import { pigment } from "./constellation";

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
