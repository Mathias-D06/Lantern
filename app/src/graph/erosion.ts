// Hydraulic and thermal erosion for the Topographic archipelago style (docs/research/graph-realism.md).
// Pure TypeScript, deterministic to the last bit, no DOM or three.js: runs in a web worker.

export interface Land {
  size: number;            // cells per side, 128 to 768
  height: Float32Array;    // size * size, row by row, 0 = deep sea, 1 = the highest peak
  sea: number;             // sea level in the same units, about 0.14
  /** Where the pages stand, in cells (fractions allowed), 1 to 1,500 of them. */
  pages: { x: number; y: number }[];
  seed: number;
  /** 0 to 1: how much carving. */
  strength: number;
}

export interface Eroded {
  height: Float32Array;    // the carved land
  /** 0 to 1: how much water ran through each cell. Gullies and stream beds are near 1, ridges near 0. */
  flow: Float32Array;
  /** 0 to 1: loose material that settled here. Beaches, fans at the foot of a gully. */
  silt: Float32Array;
}

interface Brush {
  dx: Int8Array;
  dy: Int8Array;
  w: Float32Array;
  len: number;
}

interface Pin {
  x: number;
  y: number;
  target: number;
  aboveSea: boolean;
  radius: number;
}

const MIN_H = -0.045;
const MAX_H = 1.015;
const EDGE_FRAC = 0.06;

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Bilinear height lookup at fractional cell coordinates (x, y). */
export function heightAt(height: Float32Array, size: number, x: number, y: number): number {
  if (size <= 1) return height[0] ?? 0;
  const cx = Number.isFinite(x) ? clamp(x, 0, size - 1) : 0;
  const cy = Number.isFinite(y) ? clamp(y, 0, size - 1) : 0;
  const ix = Math.min(size - 2, Math.floor(cx));
  const iy = Math.min(size - 2, Math.floor(cy));
  const fx = cx - ix;
  const fy = cy - iy;
  const row0 = iy * size + ix;
  const row1 = row0 + size;
  const top = height[row0] + (height[row0 + 1] - height[row0]) * fx;
  const bot = height[row1] + (height[row1 + 1] - height[row1]) * fx;
  return top + (bot - top) * fy;
}

// --- Seeded generator and ridged noise ---

/** Mulberry32 with an initial integer mix so nearby seeds diverge on the first call. */
function makeRng(seed: number): () => number {
  let s = (Math.imul(seed | 0, 0x9e3779b1) ^ 0x85ebca6b) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 2D gradient noise on a 256-cell periodic lattice, seeded deterministically. */
function makeNoise(rand: () => number) {
  const perm = new Uint8Array(512);
  const gx = new Float32Array(256);
  const gy = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    perm[i] = i;
    const a = rand() * Math.PI * 2;
    gx[i] = Math.cos(a);
    gy[i] = Math.sin(a);
  }
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = perm[i];
    perm[i] = perm[j];
    perm[j] = tmp;
  }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];

  return (x: number, y: number): number => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * xf * (xf * (6 * xf - 15) + 10);
    const v = yf * yf * yf * (yf * (6 * yf - 15) + 10);
    const X = xi & 255;
    const Y = yi & 255;
    const p00 = perm[perm[X] + Y];
    const p10 = perm[perm[X + 1] + Y];
    const p01 = perm[perm[X] + Y + 1];
    const p11 = perm[perm[X + 1] + Y + 1];
    const d00 = gx[p00] * xf + gy[p00] * yf;
    const d10 = gx[p10] * (xf - 1) + gy[p10] * yf;
    const d01 = gx[p01] * xf + gy[p01] * (yf - 1);
    const d11 = gx[p11] * (xf - 1) + gy[p11] * (yf - 1);
    const nx0 = d00 + (d10 - d00) * u;
    const nx1 = d01 + (d11 - d01) * u;
    return nx0 + (nx1 - nx0) * v;
  };
}

/** Breaks up smooth hills with ridged octaves: ragged coves near the shore, sharper spines up high, zero in deep water. */
function applyRidgedNoise(h: Float32Array, size: number, sea: number, strength: number, rand: () => number) {
  const noise = makeNoise(rand);
  const ox = rand() * 37 + 11;
  const oy = rand() * 37 + 19;
  const freqs = [5, 11, 22, 42];
  const weights = [0.46, 0.28, 0.16, 0.10];
  // Drop octaves whose wavelength is under 3 cells so smaller maps don't alias into grid spikes.
  let octaves = 0;
  let weightSum = 0;
  for (let o = 0; o < freqs.length; o++) {
    if (size / freqs[o] < 3) break;
    octaves++;
    weightSum += weights[o];
  }
  if (octaves === 0) return;

  const invSize = 1 / size;
  const deepCut = Math.max(0.005, sea * 0.5);
  const coastFull = Math.max(deepCut + 0.01, sea * 0.98);
  const landSpan = Math.max(0.08, 1 - sea);
  const amp = 0.054 * strength;

  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const idx = row + x;
      const base = h[idx];
      if (base <= deepCut) continue;

      const u = x * invSize;
      let ridged = 0;
      let detail = 1;
      for (let o = 0; o < octaves; o++) {
        const f = freqs[o];
        const n = noise(u * f + ox + o * 17.3, v * f + oy + o * 29.1);
        const r = 1 - Math.abs(n * 1.45);
        const s = (r > 0 ? r * r : 0) * detail;
        ridged += s * weights[o];
        detail = clamp(0.45 + 0.75 * s, 0.35, 1.1);
      }
      // Center around typical ridged mean so coastlines shift both in (coves) and out (headlands).
      const centered = ridged / weightSum - 0.42;
      const coastal = smoothstep(deepCut, coastFull, base);
      const climb = Math.pow(clamp((base - sea) / landSpan, 0, 1), 0.7);
      const mask = coastal * (0.48 + 0.52 * climb);
      h[idx] = clamp(base + centered * amp * mask, MIN_H, MAX_H);
    }
  }
}

// --- Hydraulic droplet carving ---

/** Smooth radial brush so pick-up carves gullies rather than one-cell pits. */
function makeBrush(radius: number): Brush {
  const r = Math.ceil(radius);
  const dxs: number[] = [];
  const dys: number[] = [];
  const ws: number[] = [];
  let sum = 0;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const d = Math.hypot(dx, dy);
      if (d >= radius) continue;
      const w = 1 - d / radius;
      dxs.push(dx);
      dys.push(dy);
      ws.push(w);
      sum += w;
    }
  }
  const norm = Float32Array.from(ws, (w) => w / (sum || 1));
  return { dx: Int8Array.from(dxs), dy: Int8Array.from(dys), w: norm, len: dxs.length };
}

function carveDroplets(
  h: Float32Array,
  flow: Float32Array,
  silt: Float32Array,
  size: number,
  sea: number,
  strength: number,
  rand: () => number,
) {
  // Spawn droplets across land cells so every island gets even rainfall regardless of sea area.
  const landCells: number[] = [];
  const margin = Math.max(2, Math.floor(size * 0.04));
  for (let y = margin; y < size - margin; y++) {
    const row = y * size;
    for (let x = margin; x < size - margin; x++) {
      if (h[row + x] > sea * 0.96) landCells.push(row + x);
    }
  }
  if (landCells.length === 0) return;

  const broadBrush = makeBrush(2.8);
  const fineBrush = makeBrush(2.2);
  // Scale droplet count with map area so runtime grows ~O(size^2) and coverage stays steady.
  const totalDroplets = Math.max(4000, Math.round(size * size * 0.42 * strength));
  const broadCount = size > 192 ? Math.round(totalDroplets * 0.2) : 0;
  const recordStart = Math.round(totalDroplets * 0.55);
  const maxSteps = Math.min(150, Math.max(55, Math.round(size * 0.42)));

  // Normalize slope to a 256-cell reference so carving depth doesn't weaken on larger grids.
  const slopeScale = size / 256;
  const inertia = 0.25;
  const minSlope = 0.003;
  // Keep per-droplet pick-up gentle (~0.001-0.003/step) so hundreds of droplets carve smooth gullies
  // from peak to shore without saturating mid-slope or building washboard dams.
  const capacityFactor = 2.8 * (0.4 + 0.6 * strength);
  const erodeRate = 0.085;
  const depositRate = 0.07;
  const seaDepositRate = 0.58;
  const gravity = 4.5;
  const evaporate = 0.004;
  const limit = size - 2.001;
  const landLen = landCells.length;

  for (let d = 0; d < totalDroplets; d++) {
    const cell = landCells[Math.floor(rand() * landLen)];
    let x = (cell % size) + rand();
    let y = Math.floor(cell / size) + rand();
    if (x < 1 || x >= limit || y < 1 || y >= limit) continue;

    let dx = 0;
    let dy = 0;
    let speed = 1.0;
    let water = 1.0;
    let sediment = 0.0;
    let submerged = 0;
    let uphill = 0;
    const brush = d < broadCount ? broadBrush : fineBrush;
    // Record flow during the second half of droplets once gullies are established.
    const recordFlow = d >= recordStart;

    for (let step = 0; step < maxSteps; step++) {
      const ix = x | 0;
      const iy = y | 0;
      const fx = x - ix;
      const fy = y - iy;
      const idx = iy * size + ix;

      const h00 = h[idx];
      const h10 = h[idx + 1];
      const h01 = h[idx + size];
      const h11 = h[idx + size + 1];
      const gx = (h10 - h00) * (1 - fy) + (h11 - h01) * fy;
      const gy = (h01 - h00) * (1 - fx) + (h11 - h10) * fx;
      const here = (h00 * (1 - fx) + h10 * fx) * (1 - fy) + (h01 * (1 - fx) + h11 * fx) * fy;

      const prevDx = dx;
      const prevDy = dy;
      const gLen = Math.hypot(gx, gy);
      if (gLen > 1e-7) {
        // Normalize gradient before blending with unit direction so inertia stays scale-independent.
        const invG = (1 - inertia) / gLen;
        dx = dx * inertia - gx * invG;
        dy = dy * inertia - gy * invG;
      } else if (step === 0) {
        const a = rand() * Math.PI * 2;
        dx = Math.cos(a);
        dy = Math.sin(a);
      }
      const len = Math.hypot(dx, dy);
      if (len > 1e-6) {
        dx /= len;
        dy /= len;
      } else {
        const a = rand() * Math.PI * 2;
        dx = Math.cos(a);
        dy = Math.sin(a);
      }

      // A droplet that reverses direction is trapped in a closed dip: stop instead of ping-ponging in place.
      if (step > 0 && dx * prevDx + dy * prevDy < -0.35) break;

      const nx = x + dx;
      const ny = y + dy;
      if (nx < 1 || nx >= limit || ny < 1 || ny >= limit) break;

      const nix = nx | 0;
      const niy = ny | 0;
      const nfx = nx - nix;
      const nfy = ny - niy;
      const nIdx = niy * size + nix;
      const nh =
        (h[nIdx] * (1 - nfx) + h[nIdx + 1] * nfx) * (1 - nfy) +
        (h[nIdx + size] * (1 - nfx) + h[nIdx + size + 1] * nfx) * nfy;
      const dh = nh - here;

      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      // Below sea level: slow down rapidly and dump sediment into the shallow water to build beaches and shelves.
      if (nh < sea) {
        submerged++;
        speed *= 0.45;
        if (sediment > 1e-6) {
          const drop = submerged >= 5 ? sediment : sediment * seaDepositRate;
          sediment -= drop;
          const nw00 = (1 - nfx) * (1 - nfy);
          const nw10 = nfx * (1 - nfy);
          const nw01 = (1 - nfx) * nfy;
          const nw11 = nfx * nfy;
          h[nIdx] = Math.min(MAX_H, h[nIdx] + drop * nw00);
          h[nIdx + 1] = Math.min(MAX_H, h[nIdx + 1] + drop * nw10);
          h[nIdx + size] = Math.min(MAX_H, h[nIdx + size] + drop * nw01);
          h[nIdx + size + 1] = Math.min(MAX_H, h[nIdx + size + 1] + drop * nw11);
          silt[nIdx] += drop * nw00 * 2.4;
          silt[nIdx + 1] += drop * nw10 * 2.4;
          silt[nIdx + size] += drop * nw01 * 2.4;
          silt[nIdx + size + 1] += drop * nw11 * 2.4;
        }
        if (submerged >= 6 || sediment < 1e-6) break;
        x = nx;
        y = ny;
        continue;
      }

      if (dh > 0) {
        // Climbing into a pit wall: fill the dip with carried sediment and stop if trapped.
        const drop = Math.min(dh, sediment);
        sediment -= drop;
        h[idx] = Math.min(MAX_H, h[idx] + drop * w00);
        h[idx + 1] = Math.min(MAX_H, h[idx + 1] + drop * w10);
        h[idx + size] = Math.min(MAX_H, h[idx + size] + drop * w01);
        h[idx + size + 1] = Math.min(MAX_H, h[idx + size + 1] + drop * w11);
        silt[idx] += drop * w00;
        silt[idx + 1] += drop * w10;
        silt[idx + size] += drop * w01;
        silt[idx + size + 1] += drop * w11;
        uphill++;
        if (uphill >= 2) break;
        speed *= 0.5;
        x = nx;
        y = ny;
        continue;
      }
      uphill = 0;

      // Only active downhill flow counts toward stream channels; ramp from spawn so hilltops stay near 0.
      if (recordFlow && step >= 2) {
        const fw = step < 8 ? (step - 1) / 7 : 1;
        flow[idx] += fw * w00;
        flow[idx + 1] += fw * w10;
        flow[idx + size] += fw * w01;
        flow[idx + size + 1] += fw * w11;
      }

      const cap = Math.max(-dh * slopeScale, minSlope) * speed * water * capacityFactor;
      if (sediment > cap) {
        const drop = (sediment - cap) * depositRate;
        sediment -= drop;
        h[idx] = Math.min(MAX_H, h[idx] + drop * w00);
        h[idx + 1] = Math.min(MAX_H, h[idx + 1] + drop * w10);
        h[idx + size] = Math.min(MAX_H, h[idx + size] + drop * w01);
        h[idx + size + 1] = Math.min(MAX_H, h[idx + size + 1] + drop * w11);
        silt[idx] += drop * w00;
        silt[idx + 1] += drop * w10;
        silt[idx + size] += drop * w01;
        silt[idx + size + 1] += drop * w11;
      } else {
        // Never dig deeper than the downhill drop ahead, preventing pits and oscillation.
        const take = Math.min((cap - sediment) * erodeRate, -dh * 0.92);
        if (take > 1e-7) {
          const cx = Math.round(x);
          const cy = Math.round(y);
          let taken = 0;
          const bdx = brush.dx;
          const bdy = brush.dy;
          const bw = brush.w;
          const blen = brush.len;
          for (let k = 0; k < blen; k++) {
            const bx = cx + bdx[k];
            const by = cy + bdy[k];
            if (bx <= 0 || bx >= size - 1 || by <= 0 || by >= size - 1) continue;
            const bi = by * size + bx;
            const cut = Math.min(take * bw[k], Math.max(0, h[bi] - MIN_H));
            h[bi] -= cut;
            taken += cut;
          }
          sediment += taken;
        }
      }

      speed = Math.min(4.0, Math.sqrt(Math.max(0.04, speed * speed * 0.97 + Math.max(0, -dh) * gravity * slopeScale)));
      water *= 1 - evaporate;
      if (water < 0.04) break;
      x = nx;
      y = ny;
    }
  }
}

// --- Thermal slumping ---

const NBR_DX = new Int8Array([-1, 0, 1, -1, 1, -1, 0, 1]);
const NBR_DY = new Int8Array([-1, -1, -1, 0, 0, 1, 1, 1]);
const NBR_DIST = new Float32Array([Math.SQRT2, 1, Math.SQRT2, 1, 1, Math.SQRT2, 1, Math.SQRT2]);

/** Slumps slopes steeper than `talus` per cell so sharp peaks and cliffs relax without spikes. */
function slump(h: Float32Array, silt: Float32Array | null, size: number, talus: number, passes: number) {
  const delta = new Float32Array(h.length);
  const exc = new Float32Array(8);
  const off = new Int32Array(8);
  for (let k = 0; k < 8; k++) off[k] = NBR_DY[k] * size + NBR_DX[k];

  for (let p = 0; p < passes; p++) {
    delta.fill(0);
    let moved = false;
    for (let y = 1; y < size - 1; y++) {
      const row = y * size;
      for (let x = 1; x < size - 1; x++) {
        const i = row + x;
        const hi = h[i];
        let maxE = 0;
        let sumE = 0;
        for (let k = 0; k < 8; k++) {
          const e = hi - h[i + off[k]] - talus * NBR_DIST[k];
          if (e > 0) {
            exc[k] = e;
            sumE += e;
            if (e > maxE) maxE = e;
          } else {
            exc[k] = 0;
          }
        }
        if (maxE <= 0) continue;
        moved = true;
        const slide = 0.45 * maxE;
        delta[i] -= slide;
        const scale = slide / sumE;
        for (let k = 0; k < 8; k++) {
          if (exc[k] <= 0) continue;
          const add = exc[k] * scale;
          const ni = i + off[k];
          delta[ni] += add;
          if (silt) silt[ni] += add * 0.25;
        }
      }
    }
    if (!moved) return;
    for (let i = 0; i < h.length; i++) h[i] = clamp(h[i] + delta[i], MIN_H, MAX_H);
  }
}

// --- Edge fade and page pinning ---

/** Smooth 0..1 mask: 0 on the outer boundary, 1 inside the inner 88 % of the map. */
function buildEdgeFade(size: number): Float32Array {
  const fade = new Float32Array(size * size);
  const margin = Math.max(2, EDGE_FRAC * (size - 1));
  for (let y = 0; y < size; y++) {
    const dy = Math.min(y, size - 1 - y);
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const d = Math.min(dy, x, size - 1 - x);
      fade[row + x] = d >= margin ? 1 : smoothstep(0, margin, d);
    }
  }
  return fade;
}

/** Deduplicates identical page positions and computes each page's smooth pinning radius from its nearest neighbour. */
function buildPins(pages: { x: number; y: number }[], input: Float32Array, size: number, sea: number): Pin[] {
  const pins: Pin[] = [];
  const maxCoord = size - 1;
  // Sort indices by x so deduplication and nearest-neighbour lookup stay fast even at 1,500 pages.
  const coords = pages.map((p) => ({
    x: Number.isFinite(p.x) ? clamp(p.x, 0, maxCoord) : 0,
    y: Number.isFinite(p.y) ? clamp(p.y, 0, maxCoord) : 0,
  }));
  coords.sort((a, b) => a.x - b.x || a.y - b.y);

  for (let i = 0; i < coords.length; i++) {
    const c = coords[i];
    let dup = false;
    for (let j = pins.length - 1; j >= 0 && c.x - pins[j].x < 1e-4; j--) {
      if (Math.hypot(c.x - pins[j].x, c.y - pins[j].y) < 1e-4) {
        dup = true;
        break;
      }
    }
    if (dup) continue;
    const raw = heightAt(input, size, c.x, c.y);
    const aboveSea = raw > sea;
    // If a page sits hair-thin above sea level, nudge its pin target slightly above sea so it stays dry.
    const target = aboveSea ? Math.max(raw, sea + 2e-4) : raw;
    pins.push({ x: c.x, y: c.y, target, aboveSea, radius: size * 0.1 });
  }

  const m = pins.length;
  const maxR = Math.max(4, size * 0.11);
  if (m === 1) {
    pins[0].radius = maxR;
    return pins;
  }
  for (let i = 0; i < m; i++) {
    const pi = pins[i];
    let best2 = Infinity;
    for (let j = i - 1; j >= 0; j--) {
      const dx = pi.x - pins[j].x;
      if (dx * dx >= best2) break;
      const dy = pi.y - pins[j].y;
      const d2 = dx * dx + dy * dy;
      if (d2 < best2) best2 = d2;
    }
    for (let j = i + 1; j < m; j++) {
      const dx = pins[j].x - pi.x;
      if (dx * dx >= best2) break;
      const dy = pins[j].y - pi.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < best2) best2 = d2;
    }
    const nearest = Math.sqrt(best2);
    pins[i].radius = clamp(nearest * 0.8, 3.0, maxR);
  }
  return pins;
}

/** Raised-cosine bump on [0, 1]: broad dome with zero slope at center and rim so pinning never creates spikes. */
const cosBump = (t: number) => 0.5 * (1 + Math.cos(Math.PI * t));

/** Smoothly blends a tight page cluster toward the smooth input height, converging monotonically without spikes. */
function blendTowardInput(
  h: Float32Array,
  input: Float32Array,
  fade: Float32Array,
  size: number,
  p: Pin,
  strength: number,
) {
  const r = clamp(p.radius, 3.5, 6.5);
  const invR = 1 / r;
  const x0 = Math.max(1, Math.floor(p.x - r));
  const x1 = Math.min(size - 2, Math.ceil(p.x + r));
  const y0 = Math.max(1, Math.floor(p.y - r));
  const y1 = Math.min(size - 2, Math.ceil(p.y + r));

  for (let y = y0; y <= y1; y++) {
    const dy = y - p.y;
    const row = y * size;
    for (let x = x0; x <= x1; x++) {
      const t = Math.hypot(x - p.x, dy) * invR;
      if (t >= 1) continue;
      const idx = row + x;
      const w = strength * cosBump(t) * fade[idx];
      if (w > 0) h[idx] += (input[idx] - h[idx]) * w;
    }
  }
}

/** Brings every page back to its input height smoothly via partition-of-unity bumps, never double-counting tight clusters. */
function pinPages(
  h: Float32Array,
  input: Float32Array,
  fade: Float32Array,
  pins: Pin[],
  size: number,
  sea: number,
) {
  if (pins.length === 0) return;

  const n = size * size;
  const num = new Float32Array(n);
  const den = new Float32Array(n);
  const maxW = new Float32Array(n);

  const pinError = (p: Pin) => {
    const cur = heightAt(h, size, p.x, p.y);
    const err = p.target - cur;
    if (p.aboveSea && cur <= sea) return Math.max(err, sea + 2e-4 - cur);
    return err;
  };

  // Phase 1: Shepard / partition-of-unity passes weight overlapping pages by their average error rather than summing them,
  // so 1,500 packed pages lift smoothly together without oscillations or needle spikes.
  for (let pass = 0; pass < 10; pass++) {
    num.fill(0);
    den.fill(0);
    maxW.fill(0);
    let worst = 0;
    let active = 0;

    for (let i = 0; i < pins.length; i++) {
      const p = pins[i];
      const err = pinError(p);
      const ae = Math.abs(err);
      if (ae > worst) worst = ae;
      if (ae <= 2.5e-4) continue;
      active++;

      const r = p.radius;
      const invR = 1 / r;
      const x0 = Math.max(1, Math.floor(p.x - r));
      const x1 = Math.min(size - 2, Math.ceil(p.x + r));
      const y0 = Math.max(1, Math.floor(p.y - r));
      const y1 = Math.min(size - 2, Math.ceil(p.y + r));
      for (let y = y0; y <= y1; y++) {
        const dy = y - p.y;
        const row = y * size;
        for (let x = x0; x <= x1; x++) {
          const t = Math.hypot(x - p.x, dy) * invR;
          if (t >= 1) continue;
          const idx = row + x;
          const w = cosBump(t);
          num[idx] += w * err;
          den[idx] += w;
          if (w > maxW[idx]) maxW[idx] = w;
        }
      }
    }

    if (active === 0 || worst < 6e-4) break;
    for (let i = 0; i < n; i++) {
      if (den[i] > 1e-6) {
        h[i] = clamp(h[i] + maxW[i] * (num[i] / den[i]) * fade[i], MIN_H, MAX_H);
      }
    }
  }

  // Phase 2: any colliding sub-cell cluster that still disagrees blends smoothly toward `input` (exact and spike-free).
  for (let pass = 0; pass < 16; pass++) {
    let worst = 0;
    for (let i = 0; i < pins.length; i++) {
      const p = pins[i];
      const cur = heightAt(h, size, p.x, p.y);
      const dryFail = p.aboveSea && cur <= sea;
      const ae = Math.abs(p.target - cur);
      if (ae > worst) worst = ae;
      if (ae > 8e-4 || dryFail) {
        blendTowardInput(h, input, fade, size, p, pass < 6 ? 0.5 : 0.85);
      }
    }
    if (worst < 9e-4) break;
  }

  // Final smooth guarantee for cells containing colliding pages or hair-thin coastal pages.
  for (let pass = 0; pass < 8; pass++) {
    let any = false;
    for (let i = 0; i < pins.length; i++) {
      const p = pins[i];
      const cur = heightAt(h, size, p.x, p.y);
      if (Math.abs(p.target - cur) <= 1.2e-3 && (!p.aboveSea || cur > sea)) continue;
      any = true;
      blendTowardInput(h, input, fade, size, p, 0.95);
    }
    if (!any) break;
  }

  // Soften any remaining local spike (> 0.025 above all 8 neighbours) and re-verify nearby pins.
  for (let round = 0; round < 3; round++) {
    let fixed = false;
    for (let y = 1; y < size - 1; y++) {
      const row = y * size;
      for (let x = 1; x < size - 1; x++) {
        const i = row + x;
        const hi = h[i];
        if (hi <= sea) continue;
        const maxNbr = Math.max(
          h[i - size - 1], h[i - size], h[i - size + 1],
          h[i - 1], h[i + 1],
          h[i + size - 1], h[i + size], h[i + size + 1],
        );
        if (hi - maxNbr > 0.025) {
          // Relax both the spike and its moat slightly so pinned peaks stay at height while cliffs soften.
          const excess = hi - maxNbr - 0.022;
          h[i] -= excess * 0.4;
          const lift = excess * 0.6;
          for (let k = 0; k < 8; k++) {
            const ni = i + NBR_DY[k] * size + NBR_DX[k];
            if (fade[ni] > 0 && h[ni] < maxNbr + lift) h[ni] = Math.min(MAX_H, h[ni] + lift * fade[ni]);
          }
          fixed = true;
        }
      }
    }
    if (!fixed) break;
    for (let i = 0; i < pins.length; i++) {
      const p = pins[i];
      const cur = heightAt(h, size, p.x, p.y);
      if (Math.abs(p.target - cur) > 1.2e-3 || (p.aboveSea && cur <= sea)) {
        blendTowardInput(h, input, fade, size, p, 0.8);
      }
    }
  }
}

// --- Output normalisation ---

/** Compresses heavy-tailed accumulation (flow or silt) into 0..1 using a scale-invariant log knee at the 99th percentile. */
function normaliseField(field: Float32Array, fade: Float32Array, size: number) {
  const n = size * size;
  const stride = Math.max(1, Math.floor(n / 8192));
  const sample: number[] = [];
  for (let i = 0; i < n; i += stride) {
    const v = field[i] * fade[i];
    if (v > 1e-6) sample.push(v);
  }
  if (sample.length === 0) {
    field.fill(0);
    return;
  }
  sample.sort((a, b) => a - b);
  // Scale by the 99th percentile before applying log1p so ridges stay near 0 and gullies/beaches read near 1.
  const ref = sample[Math.min(sample.length - 1, Math.floor(sample.length * 0.99))] || 1;
  const invRef = 1 / ref;
  const invLog = 1 / Math.log1p(3);
  for (let i = 0; i < n; i++) {
    const v = field[i] * fade[i];
    field[i] = v > 0 ? clamp(Math.log1p(v * invRef * 3) * invLog, 0, 1) : 0;
  }
}

/** Carves ridges, gullies and beaches into an archipelago height map while keeping every page at its input height. */
export function erode(land: Land): Eroded {
  const { size, sea, pages, seed } = land;
  const n = size * size;
  const strength = clamp(Number.isFinite(land.strength) ? land.strength : 0, 0, 1);
  const height = new Float32Array(n);
  const flow = new Float32Array(n);
  const silt = new Float32Array(n);
  height.set(land.height.subarray(0, n));

  if (strength <= 0 || size < 4) return { height, flow, silt };

  const rand = makeRng(seed);
  const fade = buildEdgeFade(size);

  // 1. Seeded ridged noise breaks up smooth hills and roughens coastlines.
  applyRidgedNoise(height, size, sea, strength, rand);

  // 2. Hydraulic droplets carve gullies on land and deposit beaches/shelves below sea level.
  carveDroplets(height, flow, silt, size, sea, strength, rand);

  // 3. Thermal slumping relaxes steep cliffs so nothing becomes a spike.
  const talus = Math.min(0.022, 7.5 / size);
  slump(height, silt, size, talus, 6);

  // 4. Fade the outer 6 % smoothly back to the input so the sea stays flat at the map edge.
  for (let i = 0; i < n; i++) {
    const f = fade[i];
    if (f < 1) height[i] = land.height[i] + (height[i] - land.height[i]) * f;
  }

  // 5. Pin every page smoothly back to its input height without disturbing the outer edge.
  const pins = buildPins(pages, land.height, size, sea);
  pinPages(height, land.height, fade, pins, size, sea);

  // 6. Scale flow and silt into 0..1 with edge fade applied.
  normaliseField(flow, fade, size);
  normaliseField(silt, fade, size);

  return { height, flow, silt };
}
