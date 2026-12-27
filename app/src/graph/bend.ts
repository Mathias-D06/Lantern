// Precomputed light bending round a non-rotating (Schwarzschild) black hole in horizon units (r_s = 1).
// Two small float32 lookup tables hold Phi(e, u) and U(e, phi), plus Turn(e) on the same e axis, so CPU
// picking/labelling and the GPU shader evaluate the exact same lookups at constant cost per pixel.

const EC = 4 / 27; // critical e = 1 / b_c^2 at the photon sphere (u = 2/3, b_c = sqrt(27)/2)
const INV_SQRT3 = 1 / Math.sqrt(3);
const TURN_K = (2 / 3) * INV_SQRT3;

const E_SIZE = 512;
const U_SIZE = 256;
const PHI_SIZE = 256;

// eAxis parameters: blend of linear in r (exact in weak field e -> 0 where U and Turn are linear in sqrt(e))
// and logarithmic in (1 - r) near the photon sphere (e = 4/27).
const E_W = 0.45;
const E_EPS = 1e-6;
const E_LOG = Math.log(1 + 1 / E_EPS);

// uAxis split: [0, uMax(e)] occupies [0, U_SPLIT] with a square-root stretch at the turning point;
// for e > 4/27, [2/3, 1] occupies [U_SPLIT, 1] with a square-root stretch away from u = 2/3.
const U_SPLIT = 0.75;

// phiAxis parameters: logarithmic density at small phi (fast plunging rays and large r), linear at large phi.
const PHI_MAX = 4 * Math.PI;
const PHI_S = 0.04;
const PHI_K = 0.4;
const PHI_DENOM = Math.log(1 + PHI_MAX / PHI_S) + PHI_K * PHI_MAX;

// 4-point Gauss-Legendre nodes and weights on [0, 1].
const GL_X = [
  0.5 - 0.5 * Math.sqrt(3 / 7 + (2 / 7) * Math.sqrt(6 / 5)),
  0.5 - 0.5 * Math.sqrt(3 / 7 - (2 / 7) * Math.sqrt(6 / 5)),
  0.5 + 0.5 * Math.sqrt(3 / 7 - (2 / 7) * Math.sqrt(6 / 5)),
  0.5 + 0.5 * Math.sqrt(3 / 7 + (2 / 7) * Math.sqrt(6 / 5)),
] as const;
const GL_W = [
  (18 - Math.sqrt(30)) / 72,
  (18 + Math.sqrt(30)) / 72,
  (18 + Math.sqrt(30)) / 72,
  (18 - Math.sqrt(30)) / 72,
] as const;

export interface Bend {
  /** Phi, `eSize` wide and `uSize` high; and U, `eSize` wide and `phiSize` high. Row by row. */
  swept: Float32Array;
  radius: Float32Array;
  /** Turn(e) for e below 4/27, `eSize` wide, on the same e axis (repeat the last value above it). */
  turn: Float32Array;
  eSize: number;
  uSize: number;
  phiSize: number;
}

export interface Ray {
  e: number;
  inward: boolean;
  phi0: number;
  falls: boolean;
  /** Angle swept when it's infinitely far away; Infinity if it falls in. */
  end: number;
}

/** Smallest positive root u2 of u^3 - u^2 + e = 0 for 0 <= e <= 4/27, clamped to 2/3 above it.
 *  Uses only + - * / sqrt min max so uAxis translates directly into a shader. */
function turningU(e: number): number {
  const eta = Math.min(1, Math.max(0, e / EC));
  const s = Math.sqrt(eta);
  const c = Math.sqrt(1 - eta);
  // Exact value and slope at eta = 0, 0.5 and 1; three safeguarded Newton steps reach ~5e-13 everywhere.
  // Clamping each step to 0.25 * min(u, 2/3 - u) keeps eta = 0 and eta = 1 bit-exact despite 0/0 at the double roots.
  let u = (1 - eta) * TURN_K * s + eta * (2 / 3 - TURN_K * c);
  const ec = eta * EC;
  for (let i = 0; i < 3; i++) {
    const f = u * u * (u - 1) + ec;
    const lim = 0.25 * Math.min(u, 2 / 3 - u);
    const step = f / Math.min(u * (3 * u - 2), -1e-12);
    u -= Math.min(lim, Math.max(-lim, step));
  }
  return Math.min(2 / 3, Math.max(0, u));
}

/** Maps a [0, 1] coordinate to texel centres so the endpoints sample texels 0 and size - 1 without edge bias. */
const toTexel = (t: number, size: number) => (0.5 + (size - 1) * t) / size;

/** Where e sits on the e axis, 0..1. Symmetric around 0.5 at e = 4/27, linear in sqrt(e) near 0 and 1/sqrt(e) near
 *  infinity, and logarithmic in |e - 4/27| near the critical value. */
export function eAxis(e: number): number {
  const ratio = Math.max(e, 0) / EC;
  const s = Math.sqrt(ratio);
  // r = sqrt(e/ec) below ec, sqrt(ec/e) above ec; side = -1 below, +1 above.
  const r = Math.min(s, 1 / Math.max(s, 1e-30));
  const side = Math.sign(ratio - 1);
  const q = 1 - r;
  const d = (1 - E_W) * q + (E_W * Math.log(1 + q / E_EPS)) / E_LOG;
  const norm = 0.5 + 0.5 * side * d;
  return toTexel(Math.min(1, Math.max(0, norm)), E_SIZE);
}

/** Where u sits on the u axis for a given e, 0..1. Square root near the turning point removes dPhi/du = infinity. */
export function uAxis(e: number, u: number): number {
  const uMax = turningU(e);
  const uc = Math.max(0, u);
  const below = U_SPLIT * (1 - Math.sqrt(Math.max(0, 1 - uc / Math.max(uMax, 1e-30))));
  const above = (1 - U_SPLIT) * Math.sqrt(Math.max(0, 3 * uc - 2));
  const norm = Math.min(1, Math.max(0, below + above));
  return toTexel(norm, U_SIZE);
}

/** Where phi sits on the phi axis, 0..1. Reaches 4 pi, with fine steps at small phi. */
export function phiAxis(phi: number): number {
  const p = Math.min(PHI_MAX, Math.max(0, phi));
  const norm = (Math.log(1 + p / PHI_S) + PHI_K * p) / PHI_DENOM;
  return toTexel(norm, PHI_SIZE);
}

/** Bilinear, clamped at the edges, texel centres at (i + 0.5) / size: exactly what a GPU's linear filter returns. */
export function look(table: Float32Array, w: number, h: number, x: number, y: number): number {
  const u = Math.min(w - 1, Math.max(0, x * w - 0.5));
  const v = Math.min(h - 1, Math.max(0, y * h - 0.5));
  const i0 = Math.floor(u);
  const j0 = Math.floor(v);
  const i1 = Math.min(w - 1, i0 + 1);
  const j1 = Math.min(h - 1, j0 + 1);
  const fx = u - i0;
  const fy = v - j0;
  const r0 = j0 * w;
  const r1 = j1 * w;
  const a = table[r0 + i0] + (table[r0 + i1] - table[r0 + i0]) * fx;
  const b = table[r1 + i0] + (table[r1 + i1] - table[r1 + i0]) * fx;
  return a + (b - a) * fy;
}

// --- Table construction (buildBend) ---

/** Inverse of the half-axis map d(r) = (1 - E_W)(1 - r) + E_W * log(1 + (1 - r)/E_EPS) / E_LOG. */
function invertD(target: number): number {
  let lo = 0;
  let hi = 1;
  for (let k = 0; k < 54; k++) {
    const mid = 0.5 * (lo + hi);
    const val = (1 - E_W) * mid + (E_W * Math.log(1 + mid / E_EPS)) / E_LOG;
    if (val < target) lo = mid;
    else hi = mid;
  }
  return 1 - 0.5 * (lo + hi);
}

/** e value at texel column i (0 .. E_SIZE - 1). */
function eOfColumn(i: number): number {
  if (i === 0) return 0;
  if (i === E_SIZE - 1) return Infinity;
  const norm = i / (E_SIZE - 1);
  if (norm < 0.5) {
    const r = invertD(1 - 2 * norm);
    return EC * r * r;
  }
  const r = invertD(2 * norm - 1);
  return EC / (r * r);
}

/** phi value at texel row j (0 .. PHI_SIZE - 1). */
function phiOfRow(j: number): number {
  if (j === 0) return 0;
  if (j === PHI_SIZE - 1) return PHI_MAX;
  const target = (j / (PHI_SIZE - 1)) * PHI_DENOM;
  let p = (j / (PHI_SIZE - 1)) * PHI_MAX;
  for (let k = 0; k < 12; k++) {
    const f = Math.log(1 + p / PHI_S) + PHI_K * p - target;
    const df = 1 / (PHI_S + p) + PHI_K;
    p = Math.max(0, p - f / df);
  }
  return p;
}

/** Integrates fn on [a, b] with 4-point Gauss-Legendre quadrature. */
function quad4(fn: (z: number) => number, a: number, b: number): number {
  const h = b - a;
  let sum = 0;
  for (let q = 0; q < 4; q++) sum += GL_W[q] * fn(a + h * GL_X[q]);
  return h * sum;
}

/** Builds cumulative integral values on a uniform grid over [z0, z1] with m subintervals. */
function buildCum(fn: (z: number) => number, z0: number, z1: number, m: number, out: Float64Array): void {
  const h = (z1 - z0) / m;
  out[0] = 0;
  for (let k = 0; k < m; k++) {
    out[k + 1] = out[k] + quad4(fn, z0 + k * h, z0 + (k + 1) * h);
  }
}

/** Evaluates cumulative integral at any z in [z0, z1] from a precomputed grid. */
function evalCum(fn: (z: number) => number, z0: number, z1: number, m: number, cum: Float64Array, z: number): number {
  if (z <= z0) return 0;
  if (z >= z1) return cum[m];
  const h = (z1 - z0) / m;
  const k = Math.min(m - 1, Math.floor((z - z0) / h));
  return cum[k] + quad4(fn, z0 + k * h, z);
}

/** Inverts cum(z) = target on [z0, z1] using binary search on the grid plus safeguarded Newton steps. */
function invertCum(fn: (z: number) => number, z0: number, z1: number, m: number, cum: Float64Array, target: number): number {
  if (target <= 0) return z0;
  if (target >= cum[m]) return z1;
  let lo = 0;
  let hi = m;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= target) lo = mid;
    else hi = mid;
  }
  const h = (z1 - z0) / m;
  const a = z0 + lo * h;
  const b = z0 + hi * h;
  let z = a + h * ((target - cum[lo]) / Math.max(cum[hi] - cum[lo], 1e-30));
  for (let iter = 0; iter < 5; iter++) {
    const err = cum[lo] + quad4(fn, a, z) - target;
    const dz = err / fn(z);
    z = Math.min(b, Math.max(a, z - dz));
    if (Math.abs(dz) < 1e-13 * (1 + Math.abs(z))) break;
  }
  return z;
}

/** Fills column i for a scattering ray (0 < e < 4/27).
 *  Substitution u = u2 - a sinh^2(z) (with a = u3 - u2, c = u2 - u1) removes both the turning-point
 *  square-root singularity and the near-critical logarithmic spike: dphi/dz = 2 / sqrt(c - a sinh^2 z). */
function fillScatter(
  swept: Float32Array,
  radius: Float32Array,
  turn: Float32Array,
  phis: Float64Array,
  cum: Float64Array,
  col: number,
  e: number,
): void {
  const eta = e / EC;
  let u2: number;
  let u3: number;
  let a: number;
  if (eta <= 0.5) {
    const alpha = (2 / 3) * Math.asin(Math.sqrt(eta));
    u2 = (2 / 3) * Math.sin(0.5 * alpha) ** 2 + Math.sin(alpha) * INV_SQRT3;
    u3 = 0.5 * (1 - u2 + Math.sqrt((1 - u2) * (1 + 3 * u2)));
    a = u3 - u2;
  } else {
    const beta = (2 / 3) * Math.asin(Math.sqrt(1 - eta));
    u2 = 2 / 3 - (4 / 3) * Math.sin(0.5 * beta) * Math.sin(Math.PI / 3 + 0.5 * beta);
    a = 2 * INV_SQRT3 * Math.sin(beta);
    u3 = u2 + a;
  }
  const u1 = -e / (u2 * u3);
  const c = u2 - u1;
  const sMax = Math.sqrt(u2 / a);
  const zMax = Math.asinh(sMax);
  const fn = (z: number) => {
    const sh = Math.sinh(z);
    return 2 / Math.sqrt(Math.max(1e-30, c - a * sh * sh));
  };
  const m = cum.length - 1;
  buildCum(fn, 0, zMax, m, cum);
  const turnVal = cum[m];
  turn[col] = turnVal;

  for (let j = 0; j < U_SIZE; j++) {
    const yNorm = j / (U_SIZE - 1);
    if (yNorm <= U_SPLIT) {
      const t = 1 - yNorm / U_SPLIT;
      const z = Math.asinh(t * sMax);
      swept[j * E_SIZE + col] = turnVal - evalCum(fn, 0, zMax, m, cum, z);
    } else {
      // Odd reflection across the turning point so linear interpolation at yNorm = U_SPLIT hits Turn(e) cleanly.
      const t = Math.min(1, yNorm / U_SPLIT - 1);
      const z = Math.asinh(t * sMax);
      swept[j * E_SIZE + col] = turnVal + evalCum(fn, 0, zMax, m, cum, z);
    }
  }

  for (let j = 0; j < PHI_SIZE; j++) {
    const phi = phis[j];
    if (phi <= 0 || phi >= 2 * turnVal) {
      radius[j * E_SIZE + col] = 0;
    } else {
      const d = Math.abs(phi - turnVal);
      const z = invertCum(fn, 0, zMax, m, cum, d);
      const sh = Math.sinh(z);
      radius[j * E_SIZE + col] = Math.max(0, u2 - a * sh * sh);
    }
  }
}

/** Fills column i for a plunging ray (e > 4/27).
 *  Substitution u = 2/3 + sqrt(e - 4/27) sinh(z) removes the near-photon-sphere spike uniformly for all e > 4/27:
 *  dphi/dz = 1 / sqrt(sech^2(z) + (1 + s) tanh^2(z)), bounded in [sqrt(3)/2, sqrt(3)]. */
function fillPlunge(
  swept: Float32Array,
  radius: Float32Array,
  phis: Float64Array,
  cumA: Float64Array,
  cumB: Float64Array,
  col: number,
  e: number,
): void {
  const sigma = Math.sqrt(e - EC);
  const zMin = -Math.asinh(2 / (3 * sigma));
  const zMax = Math.asinh(1 / (3 * sigma));
  const fn = (z: number) => {
    const s = sigma * Math.sinh(z);
    const th = Math.tanh(z);
    const sech = 1 / Math.cosh(z);
    return 1 / Math.sqrt(sech * sech + (1 + s) * th * th);
  };
  const mA = cumA.length - 1;
  const mB = cumB.length - 1;
  buildCum(fn, zMin, 0, mA, cumA);
  buildCum(fn, 0, zMax, mB, cumB);
  const phiMid = cumA[mA];
  const phiHor = phiMid + cumB[mB];

  for (let j = 0; j < U_SIZE; j++) {
    const yNorm = j / (U_SIZE - 1);
    if (yNorm <= U_SPLIT) {
      const t = 1 - yNorm / U_SPLIT;
      const s = -(2 / 3) * t * t;
      const z = Math.asinh(s / sigma);
      swept[j * E_SIZE + col] = evalCum(fn, zMin, 0, mA, cumA, z);
    } else {
      const v = (yNorm - U_SPLIT) / (1 - U_SPLIT);
      const s = (1 / 3) * v * v;
      const z = Math.asinh(s / sigma);
      swept[j * E_SIZE + col] = phiMid + evalCum(fn, 0, zMax, mB, cumB, z);
    }
  }

  for (let j = 0; j < PHI_SIZE; j++) {
    const phi = phis[j];
    if (phi <= 0) {
      radius[j * E_SIZE + col] = 0;
    } else if (phi >= phiHor) {
      radius[j * E_SIZE + col] = 1;
    } else if (phi <= phiMid) {
      const z = invertCum(fn, zMin, 0, mA, cumA, phi);
      radius[j * E_SIZE + col] = Math.min(1, Math.max(0, 2 / 3 + sigma * Math.sinh(z)));
    } else {
      const z = invertCum(fn, 0, zMax, mB, cumB, phi - phiMid);
      radius[j * E_SIZE + col] = Math.min(1, Math.max(0, 2 / 3 + sigma * Math.sinh(z)));
    }
  }
}

export function buildBend(): Bend {
  const swept = new Float32Array(E_SIZE * U_SIZE);
  const radius = new Float32Array(E_SIZE * PHI_SIZE);
  const turn = new Float32Array(E_SIZE);
  const phis = new Float64Array(PHI_SIZE);
  for (let j = 0; j < PHI_SIZE; j++) phis[j] = phiOfRow(j);

  // Column 0 (e = 0, flat-space limit): Phi(0+, u2(1 - t^2)) = asin(1 - t^2), Turn = pi/2, U = 0.
  turn[0] = Math.PI / 2;
  for (let j = 0; j < U_SIZE; j++) {
    const yNorm = j / (U_SIZE - 1);
    if (yNorm <= U_SPLIT) {
      const t = 1 - yNorm / U_SPLIT;
      swept[j * E_SIZE] = Math.asin(Math.min(1, Math.max(0, 1 - t * t)));
    } else {
      const t = Math.min(1, yNorm / U_SPLIT - 1);
      swept[j * E_SIZE] = Math.PI - Math.asin(Math.min(1, Math.max(0, 1 - t * t)));
    }
  }

  const cum = new Float64Array(65);
  const cumA = new Float64Array(49);
  const cumB = new Float64Array(33);
  let lastTurn = Math.PI / 2;

  for (let i = 1; i < E_SIZE - 1; i++) {
    const e = eOfColumn(i);
    if (e < EC) {
      fillScatter(swept, radius, turn, phis, cum, i, e);
      lastTurn = turn[i];
    } else {
      fillPlunge(swept, radius, phis, cumA, cumB, i, e);
      turn[i] = lastTurn;
    }
  }

  // Last column (e = Infinity, straight radial ray): Phi = 0, U(0) = 0 and U(phi > 0) = 1.
  turn[E_SIZE - 1] = lastTurn;
  for (let j = 1; j < PHI_SIZE; j++) radius[j * E_SIZE + E_SIZE - 1] = 1;

  return { swept, radius, turn, eSize: E_SIZE, uSize: U_SIZE, phiSize: PHI_SIZE };
}

// --- Pure table lookups (no ODE solving past this point) ---

/** The camera ray at r0 (1.5 < r0 < 1000) whose angle with the direction to the hole is delta, 0..pi. */
export function ray(t: Bend, r0: number, delta: number): Ray {
  const u0 = 1 / r0;
  const s = Math.sin(delta);
  const e = s > 1e-12 ? (u0 * u0 * (1 - u0)) / (s * s) : Infinity;
  const inward = delta < Math.PI / 2;
  const falls = inward && e > EC;
  const ex = eAxis(e);
  let phi0 = look(t.swept, t.eSize, t.uSize, ex, uAxis(e, u0));
  if (!inward) {
    return { e, inward, phi0, falls, end: phi0 };
  }
  if (falls) {
    return { e, inward, phi0, falls, end: Infinity };
  }
  const turn = look(t.turn, t.eSize, 1, ex, 0.5);
  if (phi0 > turn) phi0 = turn;
  return { e, inward, phi0, falls, end: 2 * turn - phi0 };
}

/** 1 / r once the ray has swept psi; 0 when it's gone, 1 when it has fallen in.
 *  Folding inward scattering rays via min(phi0 + psi, end - psi) uses the incoming branch of U(e, phi), where
 *  phiAxis is densest near 0 and adjacent e columns never straddle the U = 0 cutoff at 2 * Turn(e). */
export function along(t: Bend, r: Ray, psi: number): number {
  const phi = r.inward ? Math.min(r.phi0 + psi, r.end - psi) : r.phi0 - psi;
  if (phi <= 0) return 0;
  return look(t.radius, t.eSize, t.phiSize, eAxis(r.e), phiAxis(phi));
}

/** The delta at which a camera at r0 sees a point at r1 (1.2 < r1 < 1000), when the angle between them as seen from
 *  the hole is psi, 0..pi: its main image.
 *
 *  Bracketing: for every psi in (0, pi], u(psi; delta) decreases monotonically from 1 at delta = 0 (radial plunge)
 *  to 0 at delta = pi (radial escape), because the variation v = du/d(delta) obeys v'' + (1 - 3u)v = 0 with v(0) = 0,
 *  v'(0) < 0 and 1 - 3u < 1 strictly, so Sturm comparison guarantees no focal zero in (0, pi]. Thus [0, pi] always
 *  brackets the unique main image, and we narrow it before bisecting:
 *   - Inside the photon sphere (r1 <= 1.5, u1 >= 2/3): only plunging inward rays reach u >= 2/3 -> [0, delta_c].
 *   - Closer than the camera (r1 <= r0, in front of or alongside the hole): outward rays only decrease u below u0,
 *     so the ray must start inward -> [0, pi/2], then split at delta_c between plunging and scattering rays.
 *   - Farther than the camera (r1 > r0, beside or behind the hole, including psi close to pi for an Einstein ring):
 *     test delta = pi/2. If u(psi; pi/2) > u1 (beside the camera), the ray starts outward in [pi/2, pi]; otherwise
 *     (behind the hole and rings near psi = pi, where light must bend round the hole) it starts inward in [0, pi/2],
 *     then split at delta_c (rings lie just above delta_c in [delta_c, pi/2]). */
export function aim(t: Bend, r0: number, r1: number, psi: number): number {
  const u0 = 1 / r0;
  const u1 = 1 / r1;
  if (psi <= 0) return u1 > u0 ? 0 : u1 < u0 ? Math.PI : Math.PI / 2;

  const sinCrit = Math.min(1, (1 / Math.sqrt(EC)) * u0 * Math.sqrt(1 - u0));
  const deltaC = Math.asin(sinCrit);
  const at = (d: number) => along(t, ray(t, r0, d), psi);

  let lo = 0;
  let hi = Math.PI;
  if (u1 >= 2 / 3) {
    hi = deltaC;
  } else if (u1 >= u0) {
    hi = Math.PI / 2;
    if (at(deltaC) > u1) lo = deltaC;
    else hi = deltaC;
  } else if (at(Math.PI / 2) > u1) {
    lo = Math.PI / 2;
  } else {
    hi = Math.PI / 2;
    if (at(deltaC) > u1) lo = deltaC;
    else hi = deltaC;
  }

  for (let k = 0; k < 20; k++) {
    const mid = 0.5 * (lo + hi);
    if (at(mid) > u1) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}
