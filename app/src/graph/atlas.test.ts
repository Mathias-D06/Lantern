// Tests for engraved atlas shader pieces: plain TypeScript twins for distance shapes, TSL node construction,
// noise budget check, and full WGSL + GLSL shader compilation without a GPU.
import { describe, expect, it, vi } from "vitest";
import * as THREE from "three/webgpu";
import { float, uniform, vec2, vec3 } from "three/tsl";
import {
  burinLine, ink, paper, print, raking, ruled, starMark, stipple, wash,
} from "./atlas";
import type { N } from "./nodes";

// --- Plain TypeScript twins matching atlas.ts math ---

const fract = (x: number) => x - Math.floor(x);
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function hash21Ts(cx: number, cy: number): number {
  const a = fract(cx * 0.27182818 + cy * 0.61803399);
  const b = fract(cx * 0.73205081 - cy * 0.41421356);
  const m = a * (b + 17.13) + b * (a + 29.71);
  return fract(m * (a + b + 1.37));
}

function hash22Ts(cx: number, cy: number): [number, number] {
  const a = fract(cx * 0.27182818 + cy * 0.61803399);
  const b = fract(cx * 0.73205081 - cy * 0.41421356);
  const m1 = a * (b + 17.13) + b * (a + 29.71);
  const m2 = a * (b + 23.41) - b * (a + 13.89);
  return [fract(m1 * (a + b + 1.37)), fract(m2 * (a - b + 2.71))];
}

function noise2Ts(px: number, py: number): number {
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const fx = px - ix;
  const fy = py - iy;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = hash21Ts(ix, iy);
  const b = hash21Ts(ix + 1, iy);
  const c = hash21Ts(ix, iy + 1);
  const d = hash21Ts(ix + 1, iy + 1);
  return mix(mix(a, b, ux), mix(c, d, ux), uy);
}

function starMarkTs(qx: number, qy: number, r: number, points: number, seed: number, open: number): number {
  const n = Math.max(3, Math.round(points));
  const holeAmt = clamp(open, 0, 1);
  const dist = Math.hypot(qx, qy);
  if (r <= 1e-5) return dist + 10;

  const ang = Math.atan2(qy, qx === 0 && qy === 0 ? 1e-7 : qx);
  const sector = (2 * Math.PI) / n;
  const rawIdx = Math.floor(ang / sector + 0.5);
  const k = rawIdx - n * Math.floor(rawIdx / n);
  const da = ang - rawIdx * sector;

  const h1 = hash21Ts(k, seed) * 2 - 1;
  const h2 = hash21Ts(k + 11.3, seed + 3.7) * 2 - 1;
  const rayLen = r * (1 + h1 * 0.06);
  const w0 = r * 0.11 * (1 + h2 * 0.05);

  const u = dist * Math.cos(da);
  const v = Math.abs(dist * Math.sin(da));

  const ex = rayLen;
  const ey = -w0;
  const pxRel = u;
  const pyRel = v - w0;
  const edgeLen2 = Math.max(ex * ex + ey * ey, 1e-12);
  const t = clamp((pxRel * ex + pyRel * ey) / edgeLen2, 0, 1);
  const dEdge = Math.hypot(pxRel - ex * t, pyRel - ey * t);
  const inside = u * w0 + v * rayLen - rayLen * w0;
  const dWedge = inside < 0 ? -dEdge : dEdge;

  const dRingOuter = Math.min(dWedge, dist - r * 0.24);
  const dOuter = mix(dWedge, dRingOuter, holeAmt);
  const dHole = r * 0.14 - dist;
  return mix(dOuter, Math.max(dOuter, dHole), holeAmt);
}

function burinLineTs(
  px: number, py: number, ax: number, ay: number, bx: number, by: number, w: number, drawn: number,
): number {
  const pax = px - ax;
  const pay = py - ay;
  const abx = bx - ax;
  const aby = by - ay;
  const len = Math.hypot(abx, aby);
  const width = Math.max(w, 0);
  const dLim = clamp(drawn, 0, 1);
  if (dLim <= 1e-5 || width <= 1e-5 || len <= 1e-5) return Math.hypot(pax, pay) + 10;

  const dx = abx / len;
  const dy = aby / len;
  const along = pax * dx + pay * dy;
  const u = along / len;
  const t = clamp(u, 0, dLim);
  const segDist = Math.hypot(pax - dx * t * len, pay - dy * t * len);

  const hw = width * 0.5 * Math.sin(Math.PI * t);
  const slope = ((width * 0.5 * Math.PI) / len) * Math.cos(Math.PI * t);
  const norm = 1 / Math.sqrt(1 + slope * slope);
  const dClip = along - dLim * len;
  return Math.max((segDist - hw) * norm, dClip);
}

function stippleTs(px: number, py: number, tone: number, spacing: number): number {
  const t = clamp(tone, 0, 1);
  const s = Math.max(spacing, 1e-4);
  if (t <= 1e-5) return s;

  const bx = Math.floor(px / s);
  const by = Math.floor(py / s);
  const baseRadius = s * 0.5 * Math.sqrt(t);

  let best = s * 4;
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const cx = bx + ox;
      const cy = by + oy;
      const [jx, jy] = hash22Ts(cx, cy);
      const centerX = (cx + 0.5 + (jx - 0.5) * 0.64) * s;
      const centerY = (cy + 0.5 + (jy - 0.5) * 0.64) * s;
      const sizeVar = hash21Ts(cx + 19.7, cy + 7.3) * 0.16 + 0.92;
      const d = Math.hypot(px - centerX, py - centerY) - baseRadius * sizeVar;
      if (d < best) best = d;
    }
  }
  return best;
}

function ruledTs(px: number, py: number, dx: number, dy: number, tone: number, spacing: number): number {
  const t = clamp(tone, 0, 1);
  const s = Math.max(spacing, 1e-4);
  if (t <= 1e-5) return s;

  const along = px * dx + py * dy;
  const across = px * -dy + py * dx;
  const waver = (noise2Ts(along * 0.08, across * 0.35) - 0.5) * 0.08;
  const distToLine = Math.abs(fract((across + waver) / s + 0.5) - 0.5) * s;
  const halfW = t * 0.42 * s;
  return distToLine - halfW;
}

const smoothstepNum = (lo: number, hi: number, x: number) => {
  const t = clamp((x - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};
const smoothDownNum = (lo: number, hi: number, x: number) => 1 - smoothstepNum(lo, hi, x);

function rakingTs(heightAt: (x: number, y: number) => number, px: number, py: number, pix: number): number {
  const h = Math.max(pix * 0.75, 0.12);
  const half = h * 0.5;
  const h0 = heightAt(px - half, py - half);
  const hx = heightAt(px + half, py - half);
  const hy = heightAt(px - half, py + half);
  const dhdx = (hx - h0) / h;
  const dhdy = (hy - h0) / h;
  const nLen = Math.hypot(-dhdx, -dhdy, 1);
  const lLen = Math.hypot(-0.78, 0.52, 0.34);
  const flatDot = 0.34 / lLen;
  const ndl = ((-dhdx * -0.78) + (-dhdy * 0.52) + 0.34) / (nLen * lLen);
  const delta = (ndl - flatDot) / flatDot;
  const slopeShade = delta >= 0 ? 1 + (delta * 0.1) / (delta + 0.25) : 1 + (delta * 0.25) / (-delta + 0.625);
  const sheetGrad = (px / -210) * 0.015 + (py / 150) * 0.012;
  return clamp(slopeShade + sheetGrad, 0.75, 1.1);
}

function washTs(dist: number, px: number, py: number, seed: number): number {
  const ox = seed * 37.13;
  const oy = seed * 53.71;
  const n1 = noise2Ts(px * 0.11 + ox, py * 0.11 + oy);
  const n2 = noise2Ts(px * 0.42 + ox * 1.7 + 9.2, py * 0.42 + oy * 1.7 - 4.8);
  const n3 = noise2Ts(px * 0.035 + ox * 0.5 - 14.1, py * 0.035 + oy * 0.5 + 21.3);
  const d = dist + (n1 - 0.5) * 1.5 + (n2 - 0.5) * 0.55;
  const mask = smoothDownNum(-0.75, 0.95, d);
  const rimPos = (d + 1.4) / 1.5;
  const rim = Math.exp(-(rimPos * rimPos)) * mix(0.65, 1, n2);
  const body = mix(0.42, 0.68, n1 * 0.55 + n3 * 0.45);
  return clamp(mask * clamp(body + rim * 0.32, 0, 1), 0, 1);
}

/** Binary search for where a monotone-outward SDF crosses 0 along a ray. */
function findZero(fn: (d: number) => number, lo: number, hi: number): number {
  let a = lo;
  let b = hi;
  for (let i = 0; i < 40; i++) {
    const mid = (a + b) * 0.5;
    if (fn(mid) < 0) a = mid;
    else b = mid;
  }
  return (a + b) * 0.5;
}

// --- Offline WGSL and GLSL shader build helper ---

interface ShaderBuilder {
  camera: THREE.Camera | null;
  scene: THREE.Scene | null;
  build(): void;
  vertexShader: string | null;
  fragmentShader: string | null;
}

interface BackendWithBuilder {
  createNodeBuilder(object: THREE.Object3D, renderer: THREE.WebGPURenderer): ShaderBuilder;
}

const wgslRenderer = new THREE.WebGPURenderer();
const glslRenderer = new THREE.WebGPURenderer({ forceWebGL: true });
for (const r of [wgslRenderer, glslRenderer]) {
  // Renderer._bindings is null until async GPU init(); clear it so NodeBuilder builds shaders offline.
  (r as unknown as { _bindings?: unknown })._bindings = undefined;
}
const testCamera = new THREE.PerspectiveCamera();
const testScene = new THREE.Scene();

function compileShader(colorNode: N, kind: "wgsl" | "glsl"): { vertex: string; fragment: string } {
  const material = new THREE.MeshBasicNodeMaterial();
  material.colorNode = colorNode;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  const renderer = kind === "wgsl" ? wgslRenderer : glslRenderer;
  const backend = renderer.backend as unknown as BackendWithBuilder;
  const builder = backend.createNodeBuilder(mesh, renderer);
  builder.camera = testCamera;
  builder.scene = testScene;
  builder.build();
  return {
    vertex: builder.vertexShader ?? "",
    fragment: builder.fragmentShader ?? "",
  };
}

// --- Tests ---

describe("hash determinism and distribution", () => {
  it("produces deterministic, well-distributed lattice hashes without Math.random", () => {
    let sum = 0;
    let sumSq = 0;
    let prodSum = 0;
    const n = 80;
    for (let y = -40; y < 40; y++) {
      for (let x = -40; x < 40; x++) {
        const v = hash21Ts(x, y);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(1);
        expect(v).toBe(hash21Ts(x, y));
        sum += v;
        sumSq += v * v;
        prodSum += (v - 0.5) * (hash21Ts(x + 1, y) - 0.5);
      }
    }
    const count = n * n;
    const mean = sum / count;
    const variance = sumSq / count - mean * mean;
    const lag1Corr = prodSum / count / variance;
    expect(mean).toBeGreaterThan(0.47);
    expect(mean).toBeLessThan(0.53);
    expect(variance).toBeGreaterThan(0.07);
    expect(variance).toBeLessThan(0.095);
    expect(Math.abs(lag1Corr)).toBeLessThan(0.06);
  });
});

describe("starMark twin", () => {
  it("is negative inside rays and center, positive between rays and beyond tips", () => {
    for (const points of [6, 8]) {
      const r = 5;
      const seed = 17;
      // Closed star: center is inside
      expect(starMarkTs(0, 0, r, points, seed, 0)).toBeLessThan(0);
      // Open star: center is outside (open circle), ring around it is inside
      expect(starMarkTs(0, 0, r, points, seed, 1)).toBeGreaterThan(0);
      expect(starMarkTs(0.19 * r, 0, r, points, seed, 1)).toBeLessThan(0);

      for (let k = 0; k < points; k++) {
        const a = (k * 2 * Math.PI) / points;
        // Mid-ray is inside
        expect(starMarkTs(0.5 * r * Math.cos(a), 0.5 * r * Math.sin(a), r, points, seed, 0)).toBeLessThan(0);
        // Past ray tip is outside
        expect(starMarkTs(1.2 * r * Math.cos(a), 1.2 * r * Math.sin(a), r, points, seed, 0)).toBeGreaterThan(0);
        // Halfway between rays is outside
        const midA = a + Math.PI / points;
        expect(starMarkTs(0.5 * r * Math.cos(midA), 0.5 * r * Math.sin(midA), r, points, seed, 0)).toBeGreaterThan(0);
      }
    }
    expect(starMarkTs(0, 0, 0, 6, 1, 0)).toBeGreaterThan(0);
  });

  it("tapers each ray linearly toward nothing and varies rays by a few percent from seed", () => {
    const r = 6;
    const seed = 42;
    const tip = findZero((u) => starMarkTs(u, 0, r, 8, seed, 0), 0.5 * r, 1.2 * r);
    const halfWidthAt = (frac: number) => {
      const u = frac * tip;
      // Stay inside ray 0's sector (half-angle pi/8) so we measure ray 0 rather than ray 1.
      const sectorCap = u * Math.tan(Math.PI / 8);
      return findZero((v) => starMarkTs(u, v, r, 8, seed, 0), 0, sectorCap);
    };
    const w25 = halfWidthAt(0.25);
    const w50 = halfWidthAt(0.5);
    const w75 = halfWidthAt(0.75);
    const w95 = halfWidthAt(0.95);

    expect(w25).toBeGreaterThan(w50);
    expect(w50).toBeGreaterThan(w75);
    expect(w75).toBeGreaterThan(w95);
    expect(w95).toBeLessThan(0.1 * w25);
    // Independent check: a linear wedge tapers proportionally to (1 - frac), so w(0.5)/w(0.25) = 2/3 and w(0.75)/w(0.25) = 1/3.
    expect(w50 / w25).toBeCloseTo(2 / 3, 2);
    expect(w75 / w25).toBeCloseTo(1 / 3, 2);

    // Uneven ray lengths across the 8 rays, within a few percent (+/- 6%) of r.
    const lengths = Array.from({ length: 8 }, (_, k) => {
      const a = (k * 2 * Math.PI) / 8;
      return findZero((u) => starMarkTs(u * Math.cos(a), u * Math.sin(a), r, 8, seed, 0), 0.5 * r, 1.2 * r);
    });
    const minL = Math.min(...lengths);
    const maxL = Math.max(...lengths);
    expect(minL).toBeGreaterThan(r * 0.93);
    expect(maxL).toBeLessThan(r * 1.07);
    expect((maxL - minL) / r).toBeGreaterThan(0.02);
  });
});

describe("burinLine twin", () => {
  it("is widest in the middle, tapers to zero at both ends, and has zero width beyond drawn", () => {
    const a: [number, number] = [10, 20];
    const b: [number, number] = [50, 50]; // length 50 mm, direction (0.8, 0.6)
    const w = 1.6;
    const dx = 0.8;
    const dy = 0.6;
    const nx = -0.6;
    const ny = 0.8;
    const sample = (u: number, perp: number, drawn: number) =>
      burinLineTs(a[0] + u * 50 * dx + perp * nx, a[1] + u * 50 * dy + perp * ny, a[0], a[1], b[0], b[1], w, drawn);

    // Inside at mid-point, outside well past edge
    expect(sample(0.5, 0, 1)).toBeLessThan(0);
    expect(sample(0.5, 0.4 * w, 1)).toBeLessThan(0);
    expect(sample(0.5, 0.6 * w, 1)).toBeGreaterThan(0);

    // Measure half-widths along the stroke against the independent burin profile 0.5 * w * sin(pi * u).
    const halfWidthAt = (u: number) => findZero((perp) => sample(u, perp, 1), 0, w);
    const hw10 = halfWidthAt(0.1);
    const hw25 = halfWidthAt(0.25);
    const hw50 = halfWidthAt(0.5);
    const hw75 = halfWidthAt(0.75);
    const hw90 = halfWidthAt(0.9);

    expect(hw50).toBeCloseTo(w * 0.5, 3);
    expect(hw50).toBeGreaterThan(hw25);
    expect(hw25).toBeGreaterThan(hw10);
    expect(hw25).toBeCloseTo(hw75, 3);
    expect(hw10).toBeCloseTo(hw90, 3);

    // Zero width at both ends and outside endpoints
    expect(sample(0, 0, 1)).toBeGreaterThanOrEqual(0);
    expect(sample(1, 0, 1)).toBeGreaterThanOrEqual(0);
    expect(sample(0, 0.01, 1)).toBeGreaterThan(0);
    expect(sample(1, 0.01, 1)).toBeGreaterThan(0);
    expect(sample(-0.02, 0, 1)).toBeGreaterThan(0);
    expect(sample(1.02, 0, 1)).toBeGreaterThan(0);

    // Partial drawing: inside before `drawn`, zero width strictly beyond `drawn`
    for (const drawn of [0.35, 0.65]) {
      expect(sample(drawn * 0.5, 0, drawn)).toBeLessThan(0);
      expect(sample(drawn, 0, drawn)).toBeGreaterThanOrEqual(0);
      expect(sample(drawn + 0.005, 0, drawn)).toBeGreaterThan(0);
      expect(sample(drawn + 0.1, 0, drawn)).toBeGreaterThan(0);
    }

    // Undrawn line is strictly positive everywhere
    expect(sample(0, 0, 0)).toBeGreaterThan(0);
    expect(sample(0.5, 0, 0)).toBeGreaterThan(0);
  });
});

describe("stipple twin", () => {
  it("covers 0 % at tone 0, grows steadily with tone, and reaches 55 to 80 % at tone 1", () => {
    const spacing = 1.8;
    const tones = [0, 0.1, 0.2, 0.4, 0.6, 0.8, 1];
    const gridN = 180;
    const span = spacing * 18;

    const coverageOf = (tone: number) => {
      let inside = 0;
      for (let iy = 0; iy < gridN; iy++) {
        const py = -span * 0.5 + ((iy + 0.5) / gridN) * span;
        for (let ix = 0; ix < gridN; ix++) {
          const px = -span * 0.5 + ((ix + 0.5) / gridN) * span;
          if (stippleTs(px, py, tone, spacing) < 0) inside++;
        }
      }
      return inside / (gridN * gridN);
    };

    const shares = tones.map(coverageOf);
    expect(shares[0]).toBe(0);
    for (let i = 1; i < shares.length; i++) {
      expect(shares[i]).toBeGreaterThan(shares[i - 1] + 0.04);
    }
    expect(shares.at(-1)!).toBeGreaterThanOrEqual(0.55);
    expect(shares.at(-1)!).toBeLessThanOrEqual(0.8);

    // Hand-picked dot center is negative at tone 0.5, positive at tone 0
    const [jx, jy] = hash22Ts(3, -2);
    const dotX = (3 + 0.5 + (jx - 0.5) * 0.64) * spacing;
    const dotY = (-2 + 0.5 + (jy - 0.5) * 0.64) * spacing;
    expect(stippleTs(dotX, dotY, 0.5, spacing)).toBeLessThan(0);
    expect(stippleTs(dotX, dotY, 0, spacing)).toBeGreaterThan(0);
  });
});

describe("ruled twin", () => {
  it("draws parallel wavering lines whose coverage follows tone and wavers by a few hundredths of a mm", () => {
    const spacing = 2.0;
    const angle = 0.35;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const nx = -dy;
    const ny = dx;

    // Tone 0 is strictly outside everywhere
    expect(ruledTs(0, 0, dx, dy, 0, spacing)).toBeGreaterThan(0);
    expect(ruledTs(10, 10, dx, dy, 0, spacing)).toBeGreaterThan(0);

    // Along line 0 (across = 0), tone 0.5 is inside near across = 0 and outside midway at across = spacing / 2
    expect(ruledTs(12 * dx, 12 * dy, dx, dy, 0.5, spacing)).toBeLessThan(0);
    expect(ruledTs(12 * dx + 0.5 * spacing * nx, 12 * dy + 0.5 * spacing * ny, dx, dy, 0.5, spacing)).toBeGreaterThan(0);

    // Coverage across a period matches 0.84 * tone independently of angle
    const tones = [0, 0.25, 0.5, 0.75, 1];
    const shares = tones.map((tone) => {
      let inside = 0;
      const samples = 4000;
      for (let i = 0; i < samples; i++) {
        const u = ((i + 0.5) / samples) * spacing * 10;
        const v = (i % 17) * 3.1;
        if (ruledTs(v * dx + u * nx, v * dy + u * ny, dx, dy, tone, spacing) < 0) inside++;
      }
      return inside / samples;
    });
    expect(shares[0]).toBe(0);
    for (let i = 1; i < shares.length; i++) {
      expect(shares[i]).toBeGreaterThan(shares[i - 1]);
      expect(shares[i]).toBeCloseTo(tones[i] * 0.84, 2);
    }

    // Measure peak-to-peak waver of a line's centre along 80 mm: should be a few hundredths of a mm (0.01..0.08 mm).
    let minCenter = Infinity;
    let maxCenter = -Infinity;
    for (let i = 0; i < 160; i++) {
      const along = i * 0.5;
      const leftEdge = findZero((off) => ruledTs(along * dx - off * nx, along * dy - off * ny, dx, dy, 0.5, spacing), 0, 1);
      const rightEdge = findZero((off) => ruledTs(along * dx + off * nx, along * dy + off * ny, dx, dy, 0.5, spacing), 0, 1);
      const center = (rightEdge - leftEdge) * 0.5;
      minCenter = Math.min(minCenter, center);
      maxCenter = Math.max(maxCenter, center);
    }
    const peakToPeak = maxCenter - minCenter;
    expect(peakToPeak).toBeGreaterThan(0.015);
    expect(peakToPeak).toBeLessThan(0.09);
  });
});

describe("raking and wash twins", () => {
  it("raking lights slopes from the upper left within 0.75 to 1.1", () => {
    const flat = rakingTs(() => 0, 0, 0, 0.25);
    expect(flat).toBeCloseTo(1, 5);

    // Vertical valley fold along x = 0: right wall (dh/dx > 0) faces upper-left light, left wall is shaded.
    const vFold = (x: number) => -1.15 * Math.exp(-Math.hypot(x, 0.8) / 10.5);
    const leftWall = rakingTs((x) => vFold(x), -3, 0, 0.25);
    const rightWall = rakingTs((x) => vFold(x), 3, 0, 0.25);
    expect(rightWall).toBeGreaterThan(flat);
    expect(leftWall).toBeLessThan(flat);

    // Horizontal valley fold along y = 0: lower wall (dh/dy < 0) faces upper-left light, upper wall is shaded.
    const hFold = (y: number) => -0.8 * Math.exp(-Math.hypot(y, 0.8) / 8);
    const upperWall = rakingTs((_x, y) => hFold(y), 0, 3, 0.25);
    const lowerWall = rakingTs((_x, y) => hFold(y), 0, -3, 0.25);
    expect(lowerWall).toBeGreaterThan(upperWall);

    // Extreme slopes saturate cleanly inside [0.75, 1.1]
    const steepLit = rakingTs((x, y) => 20 * x - 20 * y, -100, 100, 0.25);
    const steepDark = rakingTs((x, y) => -20 * x + 20 * y, 100, -100, 0.25);
    expect(steepLit).toBeLessThanOrEqual(1.1);
    expect(steepLit).toBeGreaterThan(1.05);
    expect(steepDark).toBeGreaterThanOrEqual(0.75);
    expect(steepDark).toBeLessThan(0.8);
  });

  it("wash is 0 outside and pools darker just inside the edge than deep inside", () => {
    let rimSum = 0;
    let bodySum = 0;
    const samples = 200;
    for (let i = 0; i < samples; i++) {
      const a = (i / samples) * 2 * Math.PI;
      const x = Math.cos(a) * 30;
      const y = Math.sin(a) * 30;
      expect(washTs(5, x, y, 3)).toBe(0);
      const rVal = washTs(-1.4, x, y, 3);
      const bVal = washTs(-12, x, y, 3);
      expect(rVal).toBeGreaterThanOrEqual(0);
      expect(rVal).toBeLessThanOrEqual(1);
      expect(bVal).toBeGreaterThanOrEqual(0);
      expect(bVal).toBeLessThanOrEqual(1);
      rimSum += rVal;
      bodySum += bVal;
    }
    expect(rimSum / samples).toBeGreaterThan(bodySum / samples + 0.12);
  });
});

describe("TSL nodes and WGSL/GLSL compilation", () => {
  it("constructs nodes without throwing for constant and uniform inputs", () => {
    const sets = [
      {
        p: vec2(12, -8),
        px: float(0.25),
        a: vec2(-30, 10),
        b: vec2(40, -15),
        dir: vec2(0.8, 0.6),
        inkC: vec3(0.04, 0.03, 0.025),
        r: float(4),
        pts: float(8),
        seed: float(7),
        open: float(1),
        w: float(0.6),
        drawn: float(0.75),
        tone: float(0.5),
        spacing: float(1.6),
      },
      {
        p: uniform(new THREE.Vector2(12, -8)),
        px: uniform(0.25),
        a: uniform(new THREE.Vector2(-30, 10)),
        b: uniform(new THREE.Vector2(40, -15)),
        dir: uniform(new THREE.Vector2(0.8, 0.6)),
        inkC: uniform(new THREE.Color(0.04, 0.03, 0.025)),
        r: uniform(4),
        pts: uniform(8),
        seed: uniform(7),
        open: uniform(1),
        w: uniform(0.6),
        drawn: uniform(0.75),
        tone: uniform(0.5),
        spacing: uniform(1.6),
      },
    ];

    for (const s of sets) {
      const sheetHi = paper(s.p, s.px, true);
      const sheetLo = paper(s.p, s.px, false);
      expect(sheetHi.colour.isNode).toBe(true);
      expect(sheetHi.height.isNode).toBe(true);
      expect(sheetLo.colour.isNode).toBe(true);
      expect(sheetLo.height.isNode).toBe(true);

      const dStar = starMark(s.p, s.r, s.pts, s.seed, s.open);
      const dLine = burinLine(s.p, s.a, s.b, s.w, s.drawn);
      const dStip = stipple(s.p, s.tone, s.spacing);
      const dRule = ruled(s.p, s.dir, s.tone, s.spacing);
      const wVal = wash(dStar, s.p, s.seed);
      const cov = ink(dLine, s.p, s.px);
      const printed = print(sheetHi.colour, s.inkC, cov);
      const lit = raking((q) => paper(q, s.px, false).height.add(print(sheetLo.colour, s.inkC, ink(dLine, q, s.px)).dent), s.p, s.px);

      for (const node of [dStar, dLine, dStip, dRule, wVal, cov, printed.colour, printed.dent, lit]) {
        expect(node.isNode).toBe(true);
      }
    }
  });

  it("compiles every exported function cleanly with both WGSLNodeBuilder and GLSLNodeBuilder", () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const p = uniform(new THREE.Vector2(15, -10));
      const px = uniform(0.25);
      const a = uniform(new THREE.Vector2(-40, 20));
      const b = uniform(new THREE.Vector2(35, -25));
      const dir = uniform(new THREE.Vector2(0.8, 0.6));
      const inkC = uniform(new THREE.Vector3(0.04, 0.03, 0.025));

      const cases: [string, () => N][] = [
        ["paper(detail=true)", () => {
          const s = paper(p, px, true);
          return s.colour.add(vec3(s.height));
        }],
        ["paper(detail=false)", () => {
          const s = paper(p, px, false);
          return s.colour.add(vec3(s.height));
        }],
        ["raking", () => vec3(raking((q) => paper(q, px, false).height, p, px))],
        ["starMark+ink", () => vec3(ink(starMark(p, uniform(5), uniform(8), uniform(3), uniform(1)), p, px))],
        ["burinLine+ink", () => vec3(ink(burinLine(p, a, b, uniform(0.6), uniform(0.7)), p, px))],
        ["stipple+ink", () => vec3(ink(stipple(p, uniform(0.5), uniform(1.5)), p, px))],
        ["ruled+ink", () => vec3(ink(ruled(p, dir, uniform(0.4), uniform(2.0)), p, px))],
        ["wash", () => vec3(wash(starMark(p, uniform(20), uniform(6), uniform(2), uniform(0)), p, uniform(9)))],
        ["full atlas composition", () => {
          const sheet = paper(p, px, true);
          const dStar = starMark(p, uniform(5), uniform(8), uniform(3), uniform(1));
          const dLine = burinLine(p, a, b, uniform(0.6), uniform(0.8));
          const dStip = stipple(p, uniform(0.45), uniform(1.6));
          const dRule = ruled(p, dir, uniform(0.35), uniform(2.0));
          const cov = ink(dStar.min(dLine).min(dStip).min(dRule), p, px);
          const tint = wash(dStar, p, uniform(4));
          const base = sheet.colour.mix(vec3(0.42, 0.5, 0.64), tint.mul(0.25));
          const page = print(base, inkC, cov);
          const shade = raking((q) => paper(q, px, false).height, p, px);
          return page.colour.mul(shade).add(vec3(page.dent));
        }],
      ];

      for (const [name, buildNode] of cases) {
        for (const kind of ["wgsl", "glsl"] as const) {
          const { vertex, fragment } = compileShader(buildNode(), kind);
          expect(vertex.length, `${name} ${kind} vertex`).toBeGreaterThan(50);
          expect(fragment.length, `${name} ${kind} fragment`).toBeGreaterThan(100);
          expect(fragment, `${name} ${kind} must not use discard`).not.toMatch(/\bdiscard\b/);
          expect(fragment, `${name} ${kind} must not use storage buffers`).not.toMatch(/\bstorage\b/);
          expect(fragment, `${name} ${kind} must not sample textures`).not.toMatch(/\b(texture_2d|uniform\s+sampler2D|textureSample|textureLoad)\b/);
          // Every constant-bound smoothstep(lo, hi, x) must satisfy lo < hi (required by WGSL and GLSL ES 3.00).
          for (const m of fragment.matchAll(/smoothstep\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,/g)) {
            expect(Number(m[1]), `${name} ${kind} smoothstep(${m[1]}, ${m[2]})`).toBeLessThan(Number(m[2]));
          }
        }
      }
      expect(errSpy).not.toHaveBeenCalled();
    } finally {
      errSpy.mockRestore();
    }
  });

  it("stays within the noise lookup budget for paper (<= 12 with detail, <= 6 without)", () => {
    const countNoiseCalls = (detail: boolean) => {
      const p = uniform(new THREE.Vector2(15, -10));
      const px = uniform(0.25);
      const s = paper(p, px, detail);
      const { fragment } = compileShader(s.colour.add(vec3(s.height)), "wgsl");
      // Identify the noise2 helper function (takes vec2<f32> and calls floor + fract + mix) and count calls in main.
      const fnDefs = [...fragment.matchAll(/fn\s+(\w+)\s*\([^)]*\)\s*->\s*f32\s*\{([\s\S]*?)^\}/gm)];
      const noiseFn = fnDefs.find((m) => m[2].includes("floor(") && m[2].includes("mix("));
      expect(noiseFn).toBeDefined();
      const mainBody = fragment.slice(fragment.indexOf("fn main("));
      const calls = mainBody.match(new RegExp(`\\b${noiseFn![1]}\\s*\\(`, "g")) ?? [];
      return calls.length;
    };

    const hi = countNoiseCalls(true);
    const lo = countNoiseCalls(false);
    expect(hi).toBe(10);
    expect(lo).toBe(5);
    expect(hi).toBeLessThanOrEqual(12);
    expect(lo).toBeLessThanOrEqual(6);
  });
});
