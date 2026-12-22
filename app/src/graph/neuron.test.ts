// Tests for procedural neuron geometry (handoffs/2026-12-22-phase-10-neuron-shape/BRIEF.md).
import { describe, expect, it } from "vitest";
import { growNeuron, spineShape, type Neuron } from "./neuron";

const SEEDS = Array.from({ length: 24 }, (_, i) => i + 1);
const DETAILS: readonly (0 | 1 | 2)[] = [0, 1, 2];
const TRI_LIMIT = [1200, 9000, 70000] as const;

/** Checks closed 2-manifold topology, single component, positive signed volume, non-zero areas, and outward normals. */
function checkClosedSurface(pos: Float32Array, norm: Float32Array, index: Uint32Array) {
  const vCount = pos.length / 3;
  const triCount = index.length / 3;
  expect(triCount).toBeGreaterThan(0);

  // Directed edges: every directed edge (a -> b) must appear once and its reverse (b -> a) must appear once.
  const directed = new Map<number, number>();
  const key = (a: number, b: number) => a * 1048576 + b; // safe for vCount < 2^20
  const adj: number[][] = Array.from({ length: vCount }, () => []);

  let minArea = Infinity;
  let signedVolume6 = 0;
  let agreeingTris = 0;
  let agreeingCorners = 0;

  for (let t = 0; t < triCount; t++) {
    const a = index[3 * t];
    const b = index[3 * t + 1];
    const c = index[3 * t + 2];

    const edges: [number, number][] = [[a, b], [b, c], [c, a]];
    for (const [u, v] of edges) {
      const k = key(u, v);
      directed.set(k, (directed.get(k) ?? 0) + 1);
      adj[u].push(v);
    }

    const ax = pos[3 * a], ay = pos[3 * a + 1], az = pos[3 * a + 2];
    const bx = pos[3 * b], by = pos[3 * b + 1], bz = pos[3 * b + 2];
    const cx = pos[3 * c], cy = pos[3 * c + 1], cz = pos[3 * c + 2];

    // 6x signed tetrahedron volume relative to origin: positive total proves outward winding.
    signedVolume6 +=
      ax * (by * cz - bz * cy) +
      ay * (bz * cx - bx * cz) +
      az * (bx * cy - by * cx);

    const ex = bx - ax, ey = by - ay, ez = bz - az;
    const fx = cx - ax, fy = cy - ay, fz = cz - az;
    const nx = ey * fz - ez * fy;
    const ny = ez * fx - ex * fz;
    const nz = ex * fy - ey * fx;
    const area2 = Math.hypot(nx, ny, nz);
    const area = 0.5 * area2;
    if (area < minArea) minArea = area;

    // Compare each vertex normal and triangle average normal against triangle's own geometric normal.
    let cornerOk = 0;
    for (const v of [a, b, c]) {
      const dot = norm[3 * v] * nx + norm[3 * v + 1] * ny + norm[3 * v + 2] * nz;
      if (dot > 0) {
        agreeingCorners++;
        cornerOk++;
      }
    }
    if (cornerOk === 3) agreeingTris++;
  }

  let badEdges = 0;
  for (const [k, count] of directed) {
    if (count !== 1) {
      badEdges++;
      continue;
    }
    const u = Math.floor(k / 1048576);
    const v = k - u * 1048576;
    if (directed.get(key(v, u)) !== 1) badEdges++;
  }

  // BFS from vertex 0 to confirm single connected component.
  const seen = new Uint8Array(vCount);
  const queue = new Int32Array(vCount);
  let head = 0;
  let tail = 0;
  seen[0] = 1;
  queue[tail++] = 0;
  while (head < tail) {
    const u = queue[head++];
    for (const v of adj[u]) {
      if (!seen[v]) {
        seen[v] = 1;
        queue[tail++] = v;
      }
    }
  }

  // Verify every vertex normal is unit length.
  let maxNormErr = 0;
  for (let v = 0; v < vCount; v++) {
    const l = Math.hypot(norm[3 * v], norm[3 * v + 1], norm[3 * v + 2]);
    maxNormErr = Math.max(maxNormErr, Math.abs(l - 1));
  }

  return {
    triCount,
    badEdges,
    connected: tail === vCount,
    minArea,
    signedVolume: signedVolume6 / 6,
    agreeTriFrac: agreeingTris / triCount,
    agreeCornerFrac: agreeingCorners / (3 * triCount),
    maxNormErr,
  };
}

/** Spatial hash grid for fast exact nearest-vertex queries against detail 2's vertex cloud. */
class VertexGrid {
  private buckets = new Map<string, number[]>();
  constructor(private pos: Float32Array, private cell: number) {
    const n = pos.length / 3;
    for (let i = 0; i < n; i++) {
      const k = this.key(Math.floor(pos[3 * i] / cell), Math.floor(pos[3 * i + 1] / cell), Math.floor(pos[3 * i + 2] / cell));
      let arr = this.buckets.get(k);
      if (!arr) {
        arr = [];
        this.buckets.set(k, arr);
      }
      arr.push(i);
    }
  }
  private key(cx: number, cy: number, cz: number) {
    return `${cx},${cy},${cz}`;
  }
  nearest(x: number, y: number, z: number): { index: number; dist: number } {
    const { pos, cell } = this;
    const cx = Math.floor(x / cell);
    const cy = Math.floor(y / cell);
    const cz = Math.floor(z / cell);
    let bestD2 = Infinity;
    let bestIdx = -1;
    for (let radius = 0; radius <= 3; radius++) {
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dy = -radius; dy <= radius; dy++) {
          for (let dz = -radius; dz <= radius; dz++) {
            if (radius > 0 && Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) < radius) continue;
            const list = this.buckets.get(this.key(cx + dx, cy + dy, cz + dz));
            if (!list) continue;
            for (let j = 0; j < list.length; j++) {
              const i = list[j];
              const d2 = (pos[3 * i] - x) ** 2 + (pos[3 * i + 1] - y) ** 2 + (pos[3 * i + 2] - z) ** 2;
              if (d2 < bestD2) {
                bestD2 = d2;
                bestIdx = i;
              }
            }
          }
        }
      }
      if (bestIdx >= 0 && bestD2 <= (radius * cell) ** 2) break;
    }
    if (bestIdx < 0) {
      // Fallback exact scan if outside radius 3 cells.
      const n = pos.length / 3;
      for (let i = 0; i < n; i++) {
        const d2 = (pos[3 * i] - x) ** 2 + (pos[3 * i + 1] - y) ** 2 + (pos[3 * i + 2] - z) ** 2;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestIdx = i;
        }
      }
    }
    return { index: bestIdx, dist: Math.sqrt(bestD2) };
  }
}

// Generate all 24 seeds at all 3 details once and measure wall-clock generation time.
const generated: Record<0 | 1 | 2, Neuron[]> = { 0: [], 1: [], 2: [] };
const timings: Record<0 | 1 | 2, number[]> = { 0: [], 1: [], 2: [] };

// Warm up JIT with a throwaway seed before timing seeds 1..24.
growNeuron(999, 0);
growNeuron(999, 1);
growNeuron(999, 2);

for (const d of DETAILS) {
  for (const seed of SEEDS) {
    const t0 = performance.now();
    const n = growNeuron(seed, d);
    timings[d].push(performance.now() - t0);
    generated[d].push(n);
  }
}

const median = (arr: number[]) => {
  const s = [...arr].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : 0.5 * (s[m - 1] + s[m]);
};

describe("neuron geometry (seeds 1..24, details 0..2)", () => {
  it("is a closed, single-piece manifold with positive volume, non-zero triangles, and outward unit normals", () => {
    let worstAgree = 1;
    let worstMinArea = Infinity;
    for (const d of DETAILS) {
      for (let i = 0; i < SEEDS.length; i++) {
        const n = generated[d][i];
        const s = checkClosedSurface(n.position, n.normal, n.index);
        expect(s.badEdges, `seed ${SEEDS[i]} detail ${d} bad edges`).toBe(0);
        expect(s.connected, `seed ${SEEDS[i]} detail ${d} connected`).toBe(true);
        expect(s.minArea, `seed ${SEEDS[i]} detail ${d} min area`).toBeGreaterThan(1e-10);
        expect(s.signedVolume, `seed ${SEEDS[i]} detail ${d} positive volume`).toBeGreaterThan(0);
        expect(s.maxNormErr, `seed ${SEEDS[i]} detail ${d} unit normals`).toBeLessThan(1e-4);
        expect(s.agreeCornerFrac, `seed ${SEEDS[i]} detail ${d} corner normal agreement`).toBeGreaterThanOrEqual(0.99);
        expect(s.agreeTriFrac, `seed ${SEEDS[i]} detail ${d} tri normal agreement`).toBeGreaterThanOrEqual(0.99);
        worstAgree = Math.min(worstAgree, s.agreeTriFrac);
        worstMinArea = Math.min(worstMinArea, s.minArea);
      }
    }
    console.log(`[stats] worst tri-normal agreement=${(worstAgree * 100).toFixed(2)}%, min tri area=${worstMinArea.toExponential(2)}`);
  });

  it("stays within triangle limits, bounds (< 10), reach (5..9), body radius (~1), and has no NaN", () => {
    const triStats: Record<0 | 1 | 2, [number, number]> = { 0: [Infinity, 0], 1: [Infinity, 0], 2: [Infinity, 0] };
    let minReach = Infinity;
    let maxReach = 0;
    let minSomaR = Infinity;
    let maxSomaR = 0;

    for (const d of DETAILS) {
      for (let i = 0; i < SEEDS.length; i++) {
        const n = generated[d][i];
        const tris = n.index.length / 3;
        expect(tris, `seed ${SEEDS[i]} detail ${d} tris`).toBeLessThanOrEqual(TRI_LIMIT[d]);
        triStats[d][0] = Math.min(triStats[d][0], tris);
        triStats[d][1] = Math.max(triStats[d][1], tris);

        let nonFinite = 0;
        for (const arr of [n.position, n.normal, n.branch, n.spines]) {
          for (let k = 0; k < arr.length; k++) {
            if (!Number.isFinite(arr[k])) nonFinite++;
          }
        }
        expect(nonFinite, `seed ${SEEDS[i]} detail ${d} finite`).toBe(0);

        let maxR = 0;
        let somaSum = 0;
        let somaCount = 0;
        const vCount = n.position.length / 3;
        for (let v = 0; v < vCount; v++) {
          const r = Math.hypot(n.position[3 * v], n.position[3 * v + 1], n.position[3 * v + 2]);
          if (r > maxR) maxR = r;
          if (n.branch[3 * v] === 0) {
            somaSum += r;
            somaCount++;
          }
        }
        expect(maxR, `seed ${SEEDS[i]} detail ${d} within 10`).toBeLessThan(10);
        if (d === 2) {
          expect(maxR, `seed ${SEEDS[i]} reach >= 5`).toBeGreaterThanOrEqual(5);
          expect(maxR, `seed ${SEEDS[i]} reach <= 9.5`).toBeLessThanOrEqual(9.5);
          minReach = Math.min(minReach, maxR);
          maxReach = Math.max(maxReach, maxR);
          const meanSoma = somaSum / Math.max(1, somaCount);
          minSomaR = Math.min(minSomaR, meanSoma);
          maxSomaR = Math.max(maxSomaR, meanSoma);
          expect(meanSoma, `seed ${SEEDS[i]} soma mean radius`).toBeGreaterThan(0.8);
          expect(meanSoma, `seed ${SEEDS[i]} soma mean radius`).toBeLessThan(1.2);
        }
      }
    }
    console.log(
      `[stats] tris d0=${triStats[0].join("..")} d1=${triStats[1].join("..")} d2=${triStats[2].join("..")}; ` +
      `reach=${minReach.toFixed(2)}..${maxReach.toFixed(2)}; somaR=${minSomaR.toFixed(2)}..${maxSomaR.toFixed(2)}`,
    );
  });

  it("is bit-exact for the same seed, and two seeds differ in shape, not just in size", () => {
    for (const d of DETAILS) {
      const a = growNeuron(7, d);
      const b = growNeuron(7, d);
      expect(a.position).toEqual(b.position);
      expect(a.normal).toEqual(b.normal);
      expect(a.branch).toEqual(b.branch);
      expect(a.index).toEqual(b.index);
      expect(a.spines).toEqual(b.spines);
    }

    // Compare normalized shapes across seed pairs (scaling by max radius removes pure size differences).
    const normalizeCloud = (n: Neuron) => {
      const vCount = n.position.length / 3;
      let maxR = 0;
      for (let v = 0; v < vCount; v++) {
        maxR = Math.max(maxR, Math.hypot(n.position[3 * v], n.position[3 * v + 1], n.position[3 * v + 2]));
      }
      const out = new Float32Array(n.position.length);
      for (let k = 0; k < out.length; k++) out[k] = n.position[k] / maxR;
      return out;
    };

    for (let i = 0; i < 6; i++) {
      const a = normalizeCloud(generated[1][i]);
      const b = normalizeCloud(generated[1][i + 1]);
      const gridB = new VertexGrid(b, 0.1);
      let sumD = 0;
      const vCount = a.length / 3;
      for (let v = 0; v < vCount; v++) {
        sumD += gridB.nearest(a[3 * v], a[3 * v + 1], a[3 * v + 2]).dist;
      }
      const meanDist = sumD / vCount;
      expect(meanDist, `seeds ${SEEDS[i]} vs ${SEEDS[i + 1]} normalized shape diff`).toBeGreaterThan(0.08);
    }
  });

  it("encodes branch taper: mean thickness at along > 0.8 is under 1/4 of along in 0.02..0.2", () => {
    let worstRatio = 0;
    for (const d of DETAILS) {
      for (let i = 0; i < SEEDS.length; i++) {
        const b = generated[d][i].branch;
        let tipSum = 0, tipN = 0;
        let rootSum = 0, rootN = 0;
        let badRange = 0;
        for (let k = 0; k < b.length; k += 3) {
          const along = b[k];
          const thick = b[k + 1];
          const tag = b[k + 2];
          if (along < 0 || along > 1 || tag < 0 || tag > 1 || thick <= 0) badRange++;
          if (along > 0.8) {
            tipSum += thick;
            tipN++;
          } else if (along > 0.02 && along < 0.2) {
            rootSum += thick;
            rootN++;
          }
        }
        expect(badRange, `seed ${SEEDS[i]} detail ${d} branch attr range`).toBe(0);
        expect(tipN, `seed ${SEEDS[i]} detail ${d} tip verts`).toBeGreaterThan(0);
        expect(rootN, `seed ${SEEDS[i]} detail ${d} root verts`).toBeGreaterThan(0);
        const ratio = (tipSum / tipN) / (rootSum / rootN);
        expect(ratio, `seed ${SEEDS[i]} detail ${d} thickness ratio`).toBeLessThan(0.25);
        worstRatio = Math.max(worstRatio, ratio);
      }
    }
    console.log(`[stats] worst branch thickness ratio (along>0.8 / 0.02..0.2)=${worstRatio.toFixed(3)}`);
  });

  it("places 60..400 spines with feet within 0.08 of detail 2 vertices and directions pointing outward", () => {
    let minSpines = Infinity;
    let maxSpines = 0;
    let worstFootDist = 0;
    let worstDirDot = Infinity;

    for (let i = 0; i < SEEDS.length; i++) {
      const n2 = generated[2][i];
      const sp = n2.spines;
      const count = sp.length / 8;
      minSpines = Math.min(minSpines, count);
      maxSpines = Math.max(maxSpines, count);
      expect(count, `seed ${SEEDS[i]} spine count`).toBeGreaterThanOrEqual(60);
      expect(count, `seed ${SEEDS[i]} spine count`).toBeLessThanOrEqual(400);

      // Spines must be identical across details for the same seed.
      expect(generated[0][i].spines).toEqual(sp);
      expect(generated[1][i].spines).toEqual(sp);

      const grid = new VertexGrid(n2.position, 0.12);
      for (let s = 0; s < count; s++) {
        const o = 8 * s;
        const [fx, fy, fz] = [sp[o], sp[o + 1], sp[o + 2]];
        const [dx, dy, dz] = [sp[o + 3], sp[o + 4], sp[o + 5]];
        const len = sp[o + 6];
        const head = sp[o + 7];

        expect(Math.abs(Math.hypot(dx, dy, dz) - 1)).toBeLessThan(1e-4);
        expect(len).toBeGreaterThanOrEqual(0.08 - 1e-6);
        expect(len).toBeLessThanOrEqual(0.25 + 1e-6);
        expect(head).toBeGreaterThanOrEqual(0.02 - 1e-6);
        expect(head).toBeLessThanOrEqual(0.05 + 1e-6);

        const near = grid.nearest(fx, fy, fz);
        worstFootDist = Math.max(worstFootDist, near.dist);
        expect(near.dist, `seed ${SEEDS[i]} spine ${s} foot dist`).toBeLessThanOrEqual(0.08);

        // Direction must point away from the branch (positive dot with nearest surface outward normal).
        const nv = 3 * near.index;
        const dot = dx * n2.normal[nv] + dy * n2.normal[nv + 1] + dz * n2.normal[nv + 2];
        worstDirDot = Math.min(worstDirDot, dot);
        expect(dot, `seed ${SEEDS[i]} spine ${s} outward dot`).toBeGreaterThan(0.2);
      }

      // First quarter of spines should span broadly across the cell (fair prefix selection).
      const prefix = Math.max(10, Math.floor(count * 0.25));
      const octants = new Set<number>();
      for (let s = 0; s < prefix; s++) {
        const o = 8 * s;
        const oct = (sp[o] >= 0 ? 1 : 0) | (sp[o + 1] >= 0 ? 2 : 0) | (sp[o + 2] >= 0 ? 4 : 0);
        octants.add(oct);
      }
      expect(octants.size, `seed ${SEEDS[i]} prefix octant spread`).toBeGreaterThanOrEqual(4);
    }
    console.log(
      `[stats] spines=${minSpines}..${maxSpines}, worst foot dist=${worstFootDist.toFixed(4)}, worst dir dot=${worstDirDot.toFixed(3)}`,
    );
  });

  it("keeps detail 0 outline: >= 95% of detail 0 vertices lie within 0.35 of a detail 2 vertex", () => {
    let worstFrac = 1;
    let worstTipRatio = 1;
    for (let i = 0; i < SEEDS.length; i++) {
      const n0 = generated[0][i];
      const n2 = generated[2][i];
      const grid2 = new VertexGrid(n2.position, 0.25);

      const vCount = n0.position.length / 3;
      let within = 0;
      let maxR0 = 0;
      for (let v = 0; v < vCount; v++) {
        const [x, y, z] = [n0.position[3 * v], n0.position[3 * v + 1], n0.position[3 * v + 2]];
        maxR0 = Math.max(maxR0, Math.hypot(x, y, z));
        if (grid2.nearest(x, y, z).dist <= 0.35) within++;
      }
      let maxR2 = 0;
      for (let v = 0; v < n2.position.length / 3; v++) {
        maxR2 = Math.max(maxR2, Math.hypot(n2.position[3 * v], n2.position[3 * v + 1], n2.position[3 * v + 2]));
      }
      const frac = within / vCount;
      const tipRatio = maxR0 / maxR2;
      worstFrac = Math.min(worstFrac, frac);
      worstTipRatio = Math.min(worstTipRatio, tipRatio);
      expect(frac, `seed ${SEEDS[i]} outline match`).toBeGreaterThanOrEqual(0.95);
      expect(tipRatio, `seed ${SEEDS[i]} detail 0 tip shortening <= 15%`).toBeGreaterThanOrEqual(0.85);
    }
    console.log(`[stats] worst detail0->2 outline match=${(worstFrac * 100).toFixed(2)}%, min reach ratio=${worstTipRatio.toFixed(3)}`);
  });

  it("builds a closed, outward-facing spineShape standing on y = 0 with height 1 and <= 120 triangles", () => {
    const sp = spineShape();
    const s = checkClosedSurface(sp.position, sp.normal, sp.index);
    expect(s.triCount).toBeLessThanOrEqual(120);
    expect(s.badEdges).toBe(0);
    expect(s.connected).toBe(true);
    expect(s.minArea).toBeGreaterThan(1e-8);
    expect(s.signedVolume).toBeGreaterThan(0);
    expect(s.maxNormErr).toBeLessThan(1e-4);
    expect(s.agreeCornerFrac).toBe(1);

    let minY = Infinity, maxY = -Infinity;
    let stalkR = Infinity, headR = 0;
    for (let v = 0; v < sp.position.length / 3; v++) {
      const x = sp.position[3 * v], y = sp.position[3 * v + 1], z = sp.position[3 * v + 2];
      const r = Math.hypot(x, z);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      if (y > 0.2 && y < 0.5) stalkR = Math.min(stalkR, r);
      if (y > 0.65 && y < 0.95) headR = Math.max(headR, r);
    }
    expect(minY).toBeCloseTo(0, 6);
    expect(maxY).toBeCloseTo(1, 6);
    expect(stalkR).toBeLessThan(headR * 0.5);
  });

  it("meets speed targets across 24 seeds (prints medians, fails above 3x target)", () => {
    const m0 = median(timings[0]);
    const m1 = median(timings[1]);
    const m2 = median(timings[2]);
    console.log(
      `[timing] median over 24 seeds: detail 0 = ${m0.toFixed(2)} ms (target <15), ` +
      `detail 1 = ${m1.toFixed(2)} ms (target <40), detail 2 = ${m2.toFixed(2)} ms (target <200)`,
    );
    expect(m0).toBeLessThan(15 * 3);
    expect(m1).toBeLessThan(40 * 3);
    expect(m2).toBeLessThan(200 * 3);
  });
});
