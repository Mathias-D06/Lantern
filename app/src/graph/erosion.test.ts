// Tests for the Topographic archipelago erosion solver.
import { describe, expect, it } from "vitest";
import { erode, heightAt, type Land } from "./erosion";

const SEA = 0.14;

function testRng(seed: number): () => number {
  let s = (seed | 0) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Builds a smooth hill archipelago: one weighted Gaussian bump per page, then normalised to 1. */
function makeArchipelago(size: number, count: number, seed = 42, strength = 1): Land {
  const rand = testRng(seed);
  const margin = size * 0.14;
  const span = size - 2 * margin;
  const pages: { x: number; y: number }[] = [];

  if (count <= 30) {
    for (let i = 0; i < count; i++) {
      pages.push({ x: margin + rand() * span, y: margin + rand() * span });
    }
  } else {
    // Cluster large page counts into several islands so there is still sea and shoreline between them.
    const clusters = 8;
    const centers = Array.from({ length: clusters }, () => ({
      x: margin + rand() * span,
      y: margin + rand() * span,
    }));
    const spread = size * 0.12;
    for (let i = 0; i < count; i++) {
      const c = centers[i % clusters];
      const angle = rand() * Math.PI * 2;
      const dist = Math.sqrt(rand()) * spread;
      const x = Math.min(size - margin * 0.6, Math.max(margin * 0.6, c.x + Math.cos(angle) * dist));
      const y = Math.min(size - margin * 0.6, Math.max(margin * 0.6, c.y + Math.sin(angle) * dist));
      pages.push({ x, y });
    }
  }

  const height = new Float32Array(size * size);
  const baseSigma = count > 200 ? size * 0.032 : size * 0.085;
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    const weight = 0.25 + rand() * 0.75;
    const sigma = baseSigma * (0.75 + rand() * 0.5);
    const inv2s2 = 1 / (2 * sigma * sigma);
    const reach = Math.ceil(sigma * 3.8);
    const x0 = Math.max(0, Math.floor(p.x - reach));
    const x1 = Math.min(size - 1, Math.ceil(p.x + reach));
    const y0 = Math.max(0, Math.floor(p.y - reach));
    const y1 = Math.min(size - 1, Math.ceil(p.y + reach));
    for (let y = y0; y <= y1; y++) {
      const dy = y - p.y;
      const row = y * size;
      for (let x = x0; x <= x1; x++) {
        const dx = x - p.x;
        height[row + x] += weight * Math.exp(-(dx * dx + dy * dy) * inv2s2);
      }
    }
  }

  let peak = 0;
  for (let i = 0; i < height.length; i++) if (height[i] > peak) peak = height[i];
  if (peak > 0) {
    const invPeak = 1 / peak;
    for (let i = 0; i < height.length; i++) height[i] *= invPeak;
  }

  return { size, height, sea: SEA, pages, seed, strength };
}

/** Independent mean absolute 4-neighbour Laplacian across interior land cells. */
function meanAbsLaplacian(h: Float32Array, size: number, sea: number): number {
  let sum = 0;
  let count = 0;
  for (let y = 1; y < size - 1; y++) {
    const row = y * size;
    for (let x = 1; x < size - 1; x++) {
      const i = row + x;
      if (h[i] <= sea) continue;
      const lap = h[i - 1] + h[i + 1] + h[i - size] + h[i + size] - 4 * h[i];
      sum += Math.abs(lap);
      count++;
    }
  }
  return count > 0 ? sum / count : 0;
}

/** Maximum excess of any interior land cell over its highest of 8 neighbours. */
function maxSpike(h: Float32Array, size: number, sea: number): number {
  let worst = -Infinity;
  for (let y = 1; y < size - 1; y++) {
    const row = y * size;
    for (let x = 1; x < size - 1; x++) {
      const i = row + x;
      if (h[i] <= sea) continue;
      const hi = Math.max(
        h[i - size - 1], h[i - size], h[i - size + 1],
        h[i - 1], h[i + 1],
        h[i + size - 1], h[i + size], h[i + size + 1],
      );
      const excess = h[i] - hi;
      if (excess > worst) worst = excess;
    }
  }
  return worst;
}

/** Checks that every page stays within 0.002 of input height, preserves dry status, and keeps rank order. */
function checkPages(land: Land, eroded: Float32Array): { maxErr: number; orderChecked: number } {
  const { pages, size, sea } = land;
  const before = pages.map((p) => heightAt(land.height, size, p.x, p.y));
  const after = pages.map((p) => heightAt(eroded, size, p.x, p.y));
  let maxErr = 0;
  for (let i = 0; i < pages.length; i++) {
    const err = Math.abs(after[i] - before[i]);
    if (err > maxErr) maxErr = err;
    expect(err, `page ${i} drifted`).toBeLessThanOrEqual(0.002);
    if (before[i] > sea) {
      expect(after[i], `dry page ${i} sank below sea`).toBeGreaterThan(sea);
    }
  }
  // Check rank order for all pairs differing by more than 0.004 (sorted sweep makes 1,500 pages instant).
  const order = Array.from({ length: pages.length }, (_, i) => i).sort((a, b) => before[a] - before[b]);
  let maxAfterSoFar = -Infinity;
  let j = 0;
  let checked = 0;
  for (let i = 0; i < order.length; i++) {
    const hi = order[i];
    while (j < i && before[hi] - before[order[j]] > 0.004) {
      const a = after[order[j]];
      if (a > maxAfterSoFar) maxAfterSoFar = a;
      j++;
    }
    if (j > 0) {
      checked += j;
      expect(after[hi], `order inverted at sorted index ${i}`).toBeGreaterThan(maxAfterSoFar);
    }
  }
  return { maxErr, orderChecked: checked };
}

describe("heightAt", () => {
  it("matches exact bilinear interpolation on a known grid", () => {
    // f(x, y) = 0.1 + 0.2*x + 0.3*y + 0.05*x*y
    const size = 4;
    const grid = new Float32Array(size * size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) grid[y * size + x] = 0.1 + 0.2 * x + 0.3 * y + 0.05 * x * y;
    }
    for (const [x, y] of [[0, 0], [1.25, 2.75], [2.5, 0.4], [3, 3]]) {
      const exact = 0.1 + 0.2 * x + 0.3 * y + 0.05 * x * y;
      expect(heightAt(grid, size, x, y)).toBeCloseTo(exact, 6);
    }
  });
});

describe("determinism and seeds", () => {
  it("produces bit-identical output for the same seed and different land for another seed", () => {
    const landA = makeArchipelago(192, 15, 7);
    const snapshot = Float32Array.from(landA.height);
    const a1 = erode(landA);
    const a2 = erode(landA);
    const b = erode({ ...landA, seed: 8 });

    // Input must not be mutated.
    expect(landA.height).toEqual(snapshot);
    // Same seed, same bits.
    expect(new Uint32Array(a1.height.buffer)).toEqual(new Uint32Array(a2.height.buffer));
    expect(new Uint32Array(a1.flow.buffer)).toEqual(new Uint32Array(a2.flow.buffer));
    expect(new Uint32Array(a1.silt.buffer)).toEqual(new Uint32Array(a2.silt.buffer));
    // Another seed, another land.
    let diff = 0;
    for (let i = 0; i < a1.height.length; i++) diff += Math.abs(a1.height[i] - b.height[i]);
    expect(diff / a1.height.length).toBeGreaterThan(0.002);
  });
});

describe("page pinning and ordering", () => {
  for (const count of [1, 3, 15, 1500]) {
    it(`preserves heights within 0.002 and keeps rank order for ${count} pages`, () => {
      const size = count === 1500 ? 384 : 256;
      const land = makeArchipelago(size, count, 100 + count);
      const out = erode(land);
      const { maxErr } = checkPages(land, out.height);
      const spike = maxSpike(out.height, size, land.sea);
      console.log(`[pages=${count}, size=${size}] maxErr=${maxErr.toFixed(6)}, maxSpike=${spike.toFixed(5)}`);
      expect(spike).toBeLessThanOrEqual(0.03);
    });
  }

  it("handles pages one cell apart, duplicate positions, and barely-dry coastal pages", () => {
    const land = makeArchipelago(256, 12, 55);
    const anchor = land.pages[0];
    // Find a coastal point barely above sea level.
    let coast = { x: anchor.x, y: anchor.y };
    let bestAbove = Infinity;
    for (let y = 20; y < 236; y++) {
      for (let x = 20; x < 236; x++) {
        const v = land.height[y * 256 + x];
        if (v > land.sea && v - land.sea < bestAbove) {
          bestAbove = v - land.sea;
          coast = { x: x + 0.3, y: y + 0.7 };
        }
      }
    }
    const pages = [
      ...land.pages,
      { x: anchor.x, y: anchor.y },               // exact duplicate
      { x: anchor.x + 1, y: anchor.y },           // 1 cell apart
      { x: anchor.x + 0.5, y: anchor.y + 0.5 },   // sub-cell close
      coast,                                       // barely above sea
    ];
    const extraLand = { ...land, pages };
    const out = erode(extraLand);
    checkPages(extraLand, out.height);
    expect(maxSpike(out.height, extraLand.size, extraLand.sea)).toBeLessThanOrEqual(0.03);
  });
});

describe("bounds, edge fade, carving and spikes", () => {
  it("stays finite and within bounds, fades the outer 6 % to input, carves gullies, and avoids spikes", () => {
    const size = 384;
    const land = makeArchipelago(size, 15, 2026);
    const out = erode(land);

    // Bounds & NaN checks across all outputs.
    let minH = Infinity;
    let maxH = -Infinity;
    for (let i = 0; i < out.height.length; i++) {
      const hv = out.height[i];
      const fv = out.flow[i];
      const sv = out.silt[i];
      expect(Number.isFinite(hv)).toBe(true);
      expect(Number.isFinite(fv)).toBe(true);
      expect(Number.isFinite(sv)).toBe(true);
      if (hv < minH) minH = hv;
      if (hv > maxH) maxH = hv;
      expect(fv).toBeGreaterThanOrEqual(0);
      expect(fv).toBeLessThanOrEqual(1);
      expect(sv).toBeGreaterThanOrEqual(0);
      expect(sv).toBeLessThanOrEqual(1);
    }
    expect(minH).toBeGreaterThanOrEqual(-0.05);
    expect(maxH).toBeLessThanOrEqual(1.02);

    // Outer border matches input; outer 6 % stays tightly close to input.
    let borderErr = 0;
    for (let k = 0; k < size; k++) {
      borderErr = Math.max(
        borderErr,
        Math.abs(out.height[k] - land.height[k]),
        Math.abs(out.height[(size - 1) * size + k] - land.height[(size - 1) * size + k]),
        Math.abs(out.height[k * size] - land.height[k * size]),
        Math.abs(out.height[k * size + size - 1] - land.height[k * size + size - 1]),
      );
    }
    expect(borderErr).toBeLessThan(1e-6);

    // Mean absolute Laplacian on land must be >= 4x input's.
    const lapIn = meanAbsLaplacian(land.height, size, land.sea);
    const lapOut = meanAbsLaplacian(out.height, size, land.sea);
    const lapRatio = lapOut / lapIn;

    // Top 5 % land cells by flow must lie below the mean of the ring of cells 4 away in >= 70 % of cases.
    const landFlow: { idx: number; x: number; y: number; f: number }[] = [];
    for (let y = 4; y < size - 4; y++) {
      const row = y * size;
      for (let x = 4; x < size - 4; x++) {
        const idx = row + x;
        if (out.height[idx] > land.sea) landFlow.push({ idx, x, y, f: out.flow[idx] });
      }
    }
    landFlow.sort((a, b) => b.f - a.f);
    const topCount = Math.max(1, Math.floor(landFlow.length * 0.05));

    // Precompute both Euclidean ring (3.5 <= r <= 4.5) and Chebyshev ring (max(|dx|,|dy|) === 4).
    const euclidRing: number[] = [];
    const chebRing: number[] = [];
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const r = Math.hypot(dx, dy);
        if (r >= 3.5 && r <= 4.5) euclidRing.push(dy * size + dx);
        if (Math.max(Math.abs(dx), Math.abs(dy)) === 4) chebRing.push(dy * size + dx);
      }
    }

    let lowerEuclid = 0;
    let lowerCheb = 0;
    let meanCut = 0;
    for (let k = 0; k < topCount; k++) {
      const cell = landFlow[k];
      const hHere = out.height[cell.idx];
      meanCut += hHere - land.height[cell.idx];
      let sumE = 0;
      for (let r = 0; r < euclidRing.length; r++) sumE += out.height[cell.idx + euclidRing[r]];
      if (hHere < sumE / euclidRing.length) lowerEuclid++;

      let sumC = 0;
      for (let r = 0; r < chebRing.length; r++) sumC += out.height[cell.idx + chebRing[r]];
      if (hHere < sumC / chebRing.length) lowerCheb++;
    }
    const fracEuclid = lowerEuclid / topCount;
    const fracCheb = lowerCheb / topCount;
    const spike = maxSpike(out.height, size, land.sea);

    // Ridge/peak flow should stay near 0 while top gullies sit near 1.
    const medianLandFlow = landFlow[Math.floor(landFlow.length * 0.5)].f;
    const topFlowMean = landFlow.slice(0, topCount).reduce((s, c) => s + c.f, 0) / topCount;

    // Silt should concentrate near beaches/shallow shelves more than on high peaks.
    let beachSilt = 0;
    let beachCount = 0;
    let highSilt = 0;
    let highCount = 0;
    for (let i = 0; i < out.height.length; i++) {
      const hv = out.height[i];
      if (hv >= land.sea - 0.06 && hv <= land.sea + 0.04) {
        beachSilt += out.silt[i];
        beachCount++;
      } else if (hv > 0.65) {
        highSilt += out.silt[i];
        highCount++;
      }
    }
    const meanBeachSilt = beachCount > 0 ? beachSilt / beachCount : 0;
    const meanHighSilt = highCount > 0 ? highSilt / highCount : 0;

    console.log(
      `[384 15-page] lapRatio=${lapRatio.toFixed(2)}x (in=${lapIn.toExponential(2)}, out=${lapOut.toExponential(2)}), ` +
      `top5%<ring4 euclid=${(fracEuclid * 100).toFixed(1)}% cheb=${(fracCheb * 100).toFixed(1)}%, ` +
      `meanCut=${(meanCut / topCount).toFixed(4)}, maxSpike=${spike.toFixed(5)}, ` +
      `h=[${minH.toFixed(4)}, ${maxH.toFixed(4)}], ` +
      `flow(med=${medianLandFlow.toFixed(3)}, top5%=${topFlowMean.toFixed(3)}), ` +
      `silt(beach=${meanBeachSilt.toFixed(3)}, high=${meanHighSilt.toFixed(3)})`,
    );

    expect(lapRatio).toBeGreaterThanOrEqual(4);
    expect(fracEuclid).toBeGreaterThanOrEqual(0.7);
    expect(fracCheb).toBeGreaterThanOrEqual(0.7);
    expect(spike).toBeLessThanOrEqual(0.03);
    expect(topFlowMean).toBeGreaterThan(0.6);
    expect(medianLandFlow).toBeLessThan(0.25);
    expect(meanBeachSilt).toBeGreaterThan(meanHighSilt);
  });

  it("fades the outer 6 % smoothly to input even when a hill reaches near the edge", () => {
    const size = 192;
    const height = new Float32Array(size * size);
    // Broad plateau extending right to the map edge so erosion would otherwise disturb the border.
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        height[y * size + x] = 0.5;
      }
    }
    const land: Land = { size, height, sea: SEA, pages: [{ x: 96, y: 96 }], seed: 11, strength: 1 };
    const out = erode(land);
    const margin = Math.floor(size * 0.06);
    let edgeDiff = 0;
    let midFadeDiff = 0;
    let interiorDiff = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const d = Math.min(x, y, size - 1 - x, size - 1 - y);
        const diff = Math.abs(out.height[y * size + x] - land.height[y * size + x]);
        if (d === 0) edgeDiff = Math.max(edgeDiff, diff);
        else if (d === Math.floor(margin / 2)) midFadeDiff = Math.max(midFadeDiff, diff);
        else if (d >= margin) interiorDiff = Math.max(interiorDiff, diff);
      }
    }
    expect(edgeDiff).toBe(0);
    expect(interiorDiff).toBeGreaterThan(0.01);
    expect(midFadeDiff).toBeLessThan(interiorDiff);
  });

  it("handles edge cases: strength=0, all-sea map, size=128, and pages in the 6 % border margin", () => {
    const land128 = makeArchipelago(128, 8, 99);
    const zero = erode({ ...land128, strength: 0 });
    expect(zero.height).toEqual(land128.height);
    expect(zero.flow.every((v) => v === 0)).toBe(true);
    expect(zero.silt.every((v) => v === 0)).toBe(true);

    const allSea = erode({
      size: 128,
      height: new Float32Array(128 * 128).fill(0.05),
      sea: SEA,
      pages: [{ x: 64, y: 64 }],
      seed: 3,
      strength: 1,
    });
    expect(allSea.height.every((v) => Number.isFinite(v) && Math.abs(v - 0.05) < 1e-6)).toBe(true);
    expect(allSea.flow.every((v) => v === 0)).toBe(true);

    const borderPages = {
      ...land128,
      pages: [...land128.pages, { x: 0, y: 64 }, { x: 3.4, y: 40.2 }, { x: 127, y: 12 }],
    };
    const out128 = erode(borderPages);
    checkPages(borderPages, out128.height);
    expect(maxSpike(out128.height, 128, SEA)).toBeLessThanOrEqual(0.03);
  });
});

describe("speed", () => {
  it("runs within timing targets at size 256 (<= 0.35 s target, fail at 3x) and 512 (<= 1.5 s target, fail at 3x)", () => {
    const land256 = makeArchipelago(256, 40, 301);
    const land512 = makeArchipelago(512, 80, 302);

    // Warm up JIT once on a small grid.
    erode(makeArchipelago(128, 10, 300));

    const t0 = performance.now();
    erode(land256);
    const ms256 = performance.now() - t0;

    const t1 = performance.now();
    erode(land512);
    const ms512 = performance.now() - t1;

    console.log(`[speed] size=256: ${ms256.toFixed(1)} ms (target <= 350 ms); size=512: ${ms512.toFixed(1)} ms (target <= 1500 ms)`);

    expect(ms256).toBeLessThan(350 * 3);
    expect(ms512).toBeLessThan(1500 * 3);
  }, 30_000);
});
