// Procedural neuron geometry: a drawn-out soma, branching tapering dendrites, and spine placements.
// Pure TypeScript: no DOM, no three.js. Deterministic to the last bit for a given seed.

export interface Neuron {
  position: Float32Array;
  normal: Float32Array;
  /** Three per vertex: how far out along its branch (0 on the body to 1 at the tip), thickness there, branch id (0..1). */
  branch: Float32Array;
  index: Uint32Array;
  /** Eight per spine: foot xyz, direction xyz (unit), length, head radius; ordered by importance for fair prefix slicing. */
  spines: Float32Array;
}

type V3 = [number, number, number];

interface Rng {
  u: () => number;
  range: (a: number, b: number) => number;
  int: (a: number, b: number) => number;
}

interface Sample {
  p: V3;
  t: V3;
  r: number;
  s: number;
  along: number;
}

interface ForkGeom {
  dirA: V3;
  dirB: V3;
  uFork: V3;
  vFork: V3;
  rA: number;
  rB: number;
  sCut: number;
  tCut: number;
}

interface Branch {
  id: number;
  rootIndex: number;
  depth: number;
  /** Centerline samples from this branch's start to its fork or tip. */
  samples: Sample[];
  length: number;
  tag: number; // random 0..1 per branch
  fork: ForkGeom | null;
  children: [Branch, Branch] | null;
}

interface SomaCage {
  verts: V3[];
  quads: [number, number, number, number][];
  rootQuads: number[]; // indices into quads claimed by primary dendrites
  rootDirs: V3[];
  rootRadii: number[];
  rootMeanR: number;
}

interface Skeleton {
  soma: SomaCage;
  roots: Branch[];
  branches: Branch[];
  somaTag: number;
  rot: [V3, V3, V3]; // rigid 3D orientation applied to the whole cell
}

interface QuadMesh {
  pos: Float32Array;
  attr: Float32Array; // 3 per vertex: along, thickness, branch tag
  quads: Uint32Array;
  vCount: number;
  qCount: number;
}

/** Regular 4-sided tube shrinks by ~0.93 under Catmull-Clark; pre-inflate the cage so the limit tube matches r. */
const CAGE_SCALE = 1 / 0.93;
const MAX_REACH = 8.75;

// --- Deterministic PRNG and small 3D vector helpers ---

function makeRng(seed: number): Rng {
  let s = (Math.imul(seed | 0, 0x9e3779b1) ^ 0x85ebca6b) >>> 0;
  const u = () => {
    s = (s + 0x9e3779b9) >>> 0;
    let z = s;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    return ((z ^ (z >>> 16)) >>> 0) / 4294967296;
  };
  return {
    u,
    range: (a, b) => a + (b - a) * u(),
    int: (a, b) => a + Math.floor(u() * (b - a + 1)),
  };
}

const vAdd = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const vSub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vScale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const vAddScaled = (a: V3, b: V3, k: number): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const vDot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vCross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const vLen = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const vDistSq = (a: V3, b: V3) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
const vNorm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const vLerp = (a: V3, b: V3, t: number): V3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

function randomRotation(r: Rng): [V3, V3, V3] {
  // Uniform random 3D rotation via unit quaternion.
  const u1 = r.u();
  const u2 = r.u() * Math.PI * 2;
  const u3 = r.u() * Math.PI * 2;
  const s1 = Math.sqrt(1 - u1);
  const s2 = Math.sqrt(u1);
  const [x, y, z, w] = [s1 * Math.sin(u2), s1 * Math.cos(u2), s2 * Math.sin(u3), s2 * Math.cos(u3)];
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
  ];
}

function applyRot(m: [V3, V3, V3], v: V3): V3 {
  return [vDot(m[0], v), vDot(m[1], v), vDot(m[2], v)];
}

/** Parallel-transports frame axis u from tangent t0 to t1, keeping it orthogonal to t1. */
function transport(u: V3, t0: V3, t1: V3): V3 {
  const axis = vCross(t0, t1);
  const sinA = vLen(axis);
  if (sinA < 1e-6) return vNorm(vAddScaled(u, t1, -vDot(u, t1)));
  const k = vScale(axis, 1 / sinA);
  const cosA = clamp(vDot(t0, t1), -1, 1);
  // Rodrigues' formula.
  const ku = vCross(k, u);
  const kDotU = vDot(k, u);
  const rot: V3 = [
    u[0] * cosA + ku[0] * sinA + k[0] * kDotU * (1 - cosA),
    u[1] * cosA + ku[1] * sinA + k[1] * kDotU * (1 - cosA),
    u[2] * cosA + ku[2] * sinA + k[2] * kDotU * (1 - cosA),
  ];
  return vNorm(vAddScaled(rot, t1, -vDot(rot, t1)));
}

/** Rotates vector u around unit axis t by angle rad. */
function rotateAround(u: V3, t: V3, rad: number): V3 {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const tu = vCross(t, u);
  const d = vDot(t, u);
  return [
    u[0] * c + tu[0] * s + t[0] * d * (1 - c),
    u[1] * c + tu[1] * s + t[1] * d * (1 - c),
    u[2] * c + tu[2] * s + t[2] * d * (1 - c),
  ];
}

// --- Soma 3x3x6 cube cage and organic teardrop/pyramidal shaping ---

/** Builds a 3x3x6 subdivided cube (56 vertices, 54 CCW outward quads). */
function buildCube3(): { verts: V3[]; quads: [number, number, number, number][]; faceOf: number[]; cellOf: [number, number][] } {
  const verts: V3[] = [];
  const indexOf = new Map<string, number>();
  const getV = (ix: number, iy: number, iz: number) => {
    const key = `${ix},${iy},${iz}`;
    let id = indexOf.get(key);
    if (id === undefined) {
      id = verts.length;
      verts.push([(ix - 1.5) / 1.5, (iy - 1.5) / 1.5, (iz - 1.5) / 1.5]);
      indexOf.set(key, id);
    }
    return id;
  };

  // Six faces: +Y (0), -Y (1), +X (2), -X (3), +Z (4), -Z (5).
  // Each face has basis (origin, du, dv) whose cross product du x dv points outward.
  const defs: [V3, V3, V3][] = [
    [[0, 3, 3], [1, 0, 0], [0, 0, -1]], // +Y: (+X) x (-Z) = +Y
    [[0, 0, 0], [1, 0, 0], [0, 0, 1]],  // -Y: (+X) x (+Z) = -Y
    [[3, 0, 3], [0, 0, -1], [0, 1, 0]], // +X: (-Z) x (+Y) = +X
    [[0, 0, 0], [0, 0, 1], [0, 1, 0]],  // -X: (+Z) x (+Y) = -X
    [[0, 0, 3], [1, 0, 0], [0, 1, 0]],  // +Z: (+X) x (+Y) = +Z
    [[3, 0, 0], [-1, 0, 0], [0, 1, 0]], // -Z: (-X) x (+Y) = -Z
  ];
  const quads: [number, number, number, number][] = [];
  const faceOf: number[] = [];
  const cellOf: [number, number][] = [];
  for (let f = 0; f < 6; f++) {
    const [o, du, dv] = defs[f];
    const at = (u: number, v: number) =>
      getV(o[0] + du[0] * u + dv[0] * v, o[1] + du[1] * u + dv[1] * v, o[2] + du[2] * u + dv[2] * v);
    for (let v = 0; v < 3; v++) {
      for (let u = 0; u < 3; u++) {
        quads.push([at(u, v), at(u + 1, v), at(u + 1, v + 1), at(u, v + 1)]);
        faceOf.push(f);
        cellOf.push([u, v]);
      }
    }
  }
  return { verts, quads, faceOf, cellOf };
}

/** Picks 1 apical (+Y center) and k-1 basal root quads on the 3x3x6 cube with zero shared vertices. */
function chooseSomaRoots(
  cube: ReturnType<typeof buildCube3>,
  count: number,
  r: Rng,
): { rootQuads: number[]; rootDirs: V3[]; rootRadii: number[] } {
  const quadOf = (f: number, u: number, v: number) => f * 9 + v * 3 + u;
  const apical = quadOf(0, 1, 1);

  // Guaranteed mutually vertex-disjoint basal candidate slots: 4 corners of -Y and 4 side centers.
  // When count <= 6, the center of -Y can replace the -Y corners for variety.
  const bottomCorners = [quadOf(1, 0, 0), quadOf(1, 2, 0), quadOf(1, 0, 2), quadOf(1, 2, 2)];
  const sideCenters = [quadOf(2, 1, 1), quadOf(3, 1, 1), quadOf(4, 1, 1), quadOf(5, 1, 1)];
  const useBottomCenter = count <= 6 && r.u() < 0.45;
  const pool = useBottomCenter ? [quadOf(1, 1, 1), ...sideCenters] : [...bottomCorners, ...sideCenters];

  // Shuffle pool deterministically, then pick count - 1 slots (always keeping at least one on -Y and some on sides).
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(r.u() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const basals: number[] = [];
  const usedVerts = new Set<number>(cube.quads[apical]);
  // Ensure at least one basal comes from the -Y face so the base is anchored.
  const bottomIdx = pool.findIndex((q) => cube.faceOf[q] === 1);
  if (bottomIdx > 0) [pool[0], pool[bottomIdx]] = [pool[bottomIdx], pool[0]];
  for (const q of pool) {
    if (basals.length >= count - 1) break;
    if (cube.quads[q].some((v) => usedVerts.has(v))) continue;
    basals.push(q);
    for (const v of cube.quads[q]) usedVerts.add(v);
  }

  const rootQuads = [apical, ...basals];
  const rootDirs: V3[] = [];
  const rootRadii: number[] = [];

  for (let i = 0; i < rootQuads.length; i++) {
    const q = cube.quads[rootQuads[i]];
    const center = vScale(vAdd(vAdd(cube.verts[q[0]], cube.verts[q[1]]), vAdd(cube.verts[q[2]], cube.verts[q[3]])), 0.25);
    let dir = vNorm(center);
    if (i === 0) {
      // Apical points mostly along +Y with a slight natural tilt.
      dir = vNorm([r.range(-0.14, 0.14), 1, r.range(-0.14, 0.14)]);
      rootRadii.push(r.range(0.45, 0.51));
    } else {
      // Bias basal dendrites slightly downward so they leave from the base and lower sides.
      const tilt: V3 = [r.range(-0.22, 0.22), r.range(-0.34, -0.04), r.range(-0.22, 0.22)];
      dir = vNorm(vAdd(dir, tilt));
      if (dir[1] > 0.25) dir = vNorm([dir[0], 0.25, dir[2]]);
      rootRadii.push(r.range(0.32, 0.42));
    }
    rootDirs.push(dir);
  }
  return { rootQuads, rootDirs, rootRadii };
}

/** Shapes the soma into an organic, slightly lumpy teardrop or pyramid with flares into each root. */
function buildSoma(r: Rng): SomaCage {
  const cube = buildCube3();
  const numRoots = r.int(4, 7);
  const { rootQuads, rootDirs, rootRadii } = chooseSomaRoots(cube, numRoots, r);

  // Per-cell morphological character: teardrop vs pyramid, and 5 organic lump waves.
  const apicalPull = r.range(0.38, 0.68);
  const waistDrop = r.range(0.10, 0.22);
  const pyramidAmp = r.range(0.06, 0.15);
  const pyramidPhase = r.range(0, Math.PI * 2);
  const waves = Array.from({ length: 5 }, () => ({
    k: [r.range(-3.2, 3.2), r.range(-3.2, 3.2), r.range(-3.2, 3.2)] as V3,
    phase: r.range(0, Math.PI * 2),
    amp: r.range(0.035, 0.068),
  }));

  const evalSoma = (dir: V3): V3 => {
    const [dx, dy, dz] = dir;
    const horiz = Math.hypot(dx, dz);
    const phi = Math.atan2(dz, dx);

    // Teardrop / pyramidal silhouette: slightly broad lower body tapering smoothly up into the apical trunk.
    let rad = 1.0;
    const up = Math.max(0, dy);
    rad += apicalPull * up * up * (0.4 + 0.6 * up);
    rad += waistDrop * Math.exp(-(((dy + 0.32) / 0.46) ** 2));
    rad -= 0.16 * up * horiz; // slight conical pinch on the upper shoulders
    rad += pyramidAmp * (1 - dy * dy) * Math.cos(3 * phi + pyramidPhase);

    // Smooth flares pulling the soma skin out toward every primary dendrite root.
    for (let i = 0; i < rootDirs.length; i++) {
      const ang = Math.acos(clamp(vDot(dir, rootDirs[i]), -1, 1));
      const sigma = i === 0 ? 0.55 : 0.38;
      const amp = i === 0 ? 0.42 : 0.18 + 0.22 * (rootRadii[i] / 0.45);
      rad += amp * Math.exp(-(ang * ang) / (2 * sigma * sigma));
    }

    // Subtle multi-frequency lumpiness so the cell body is never a ball or ellipsoid.
    for (const w of waves) {
      rad += w.amp * Math.sin(vDot(dir, w.k) + w.phase);
    }

    return vScale(dir, Math.max(0.55, rad));
  };

  // Project the 56 cube vertices onto the shaped soma, keeping the cage inflated so its Catmull-Clark limit has radius 1.
  const rawVerts = cube.verts.map((v) => evalSoma(vNorm(v)));

  // Gently regularize each root quad to match its dendrite's root thickness without colliding with neighbours.
  for (let i = 0; i < rootQuads.length; i++) {
    const q = cube.quads[rootQuads[i]];
    const dir = rootDirs[i];
    const center = vScale(vAdd(vAdd(rawVerts[q[0]], rawVerts[q[1]]), vAdd(rawVerts[q[2]], rawVerts[q[3]])), 0.25);
    const edge0 = vSub(rawVerts[q[1]], rawVerts[q[0]]);
    const u = vNorm(vAddScaled(edge0, dir, -vDot(edge0, dir)));
    const v = vCross(dir, u);
    // Flare root quad slightly wider than the trunk just past it so the soma flows seamlessly into the dendrite.
    const a = rootRadii[i] * CAGE_SCALE * (i === 0 ? 1.06 : 1.08);
    const targets: V3[] = [
      vAdd(center, vAdd(vScale(u, -a), vScale(v, -a))),
      vAdd(center, vAdd(vScale(u, a), vScale(v, -a))),
      vAdd(center, vAdd(vScale(u, a), vScale(v, a))),
      vAdd(center, vAdd(vScale(u, -a), vScale(v, a))),
    ];
    for (let k = 0; k < 4; k++) {
      rawVerts[q[k]] = vLerp(rawVerts[q[k]], targets[k], 0.72);
    }
  }

  // Center the soma at (0, 0, 0) and normalize its limit-surface mean radius to 1.0.
  const limitVerts = computeQuadLimit(rawVerts, cube.quads);
  let cx = 0, cy = 0, cz = 0;
  for (const p of limitVerts) {
    cx += p[0]; cy += p[1]; cz += p[2];
  }
  const n = limitVerts.length;
  const meanP: V3 = [cx / n, cy / n, cz / n];
  let meanR = 0;
  for (const p of limitVerts) meanR += vLen(vSub(p, meanP));
  meanR /= n;
  const invR = 1 / (meanR || 1);
  const verts = rawVerts.map((p) => vScale(vSub(p, meanP), invR));

  return { verts, quads: cube.quads, rootQuads, rootDirs, rootRadii, rootMeanR: 1 };
}

/** Exact Catmull-Clark limit positions for a small closed quad mesh (used to normalize the soma). */
function computeQuadLimit(verts: V3[], quads: [number, number, number, number][]): V3[] {
  const n = verts.length;
  const val = new Int32Array(n);
  const sumE = new Float64Array(3 * n);
  const sumF = new Float64Array(3 * n);
  for (const q of quads) {
    for (let k = 0; k < 4; k++) {
      const v = q[k];
      const next = q[(k + 1) & 3];
      const opp = q[(k + 2) & 3];
      val[v]++;
      // Each incident edge is visited once as (v -> next) around v's fan in a closed oriented mesh.
      sumE[3 * v] += verts[next][0];
      sumE[3 * v + 1] += verts[next][1];
      sumE[3 * v + 2] += verts[next][2];
      sumF[3 * v] += verts[opp][0];
      sumF[3 * v + 1] += verts[opp][1];
      sumF[3 * v + 2] += verts[opp][2];
    }
  }
  return verts.map((v, i) => {
    const k = val[i];
    const d = k * (k + 5);
    return [
      (k * k * v[0] + 4 * sumE[3 * i] + sumF[3 * i]) / d,
      (k * k * v[1] + 4 * sumE[3 * i + 1] + sumF[3 * i + 1]) / d,
      (k * k * v[2] + 4 * sumE[3 * i + 2] + sumF[3 * i + 2]) / d,
    ];
  });
}

// --- Skeleton generator (seed-only, identical across all details) ---

interface SpatialPt {
  p: V3;
  r: number;
  branchId: number;
  parentId: number;
}

/** Grows the full branching skeleton with wandering, repulsion, forks (25-60 deg), tapering, and swellings. */
function buildSkeleton(seed: number): Skeleton {
  const r = makeRng(seed);
  const soma = buildSoma(r);
  const rot = randomRotation(r);
  const somaTag = r.u();

  const allBranches: Branch[] = [];
  const roots: Branch[] = [];
  const cloud: SpatialPt[] = [];
  let nextBranchId = 0;

  // Decide how many forks each primary dendrite makes (2 to 4 each).
  const numRoots = soma.rootQuads.length;
  const forkBudgets: number[] = [];
  for (let i = 0; i < numRoots; i++) {
    if (i === 0) forkBudgets.push(4);
    else if (numRoots <= 5) forkBudgets.push(r.int(3, 4));
    else forkBudgets.push(r.int(2, 3));
  }

  // Grow a single branch polyline from startP along startDir for targetLen, avoiding existing branches and soma.
  const growSegment = (
    rootIndex: number,
    depth: number,
    parentId: number,
    startP: V3,
    startDir: V3,
    rStart: number,
    rEnd: number,
    targetLen: number,
    startAlong: number,
    endAlong: number,
    isTerminal: boolean,
  ): Branch => {
    const id = nextBranchId++;
    const ds = 0.14;
    const steps = Math.max(4, Math.round(targetLen / ds));
    const stepLen = targetLen / steps;

    // Smoothly varying wander curve and irregular varicosity swellings.
    let dir = vNorm(startDir);
    let bend: V3 = [r.range(-0.18, 0.18), r.range(-0.18, 0.18), r.range(-0.18, 0.18)];
    const swellAmp = r.range(0.07, 0.14);
    const swellF1 = r.range(2.2, 4.4);
    const swellF2 = r.range(4.8, 8.2);
    const swellP1 = r.range(0, Math.PI * 2);
    const swellP2 = r.range(0, Math.PI * 2);

    const samples: Sample[] = [];
    let p: V3 = [...startP];
    let dist = 0;
    samples.push({ p: [...p], t: [...dir], r: rStart, s: 0, along: startAlong });
    cloud.push({ p: [...p], r: rStart, branchId: id, parentId });

    for (let k = 1; k <= steps; k++) {
      const frac = k / steps;
      const baseR = rStart + (rEnd - rStart) * Math.pow(frac, isTerminal ? 0.85 : 1.0);
      // Taper swellings out near endpoints so roots, forks and tips join cleanly.
      const env = Math.sin(Math.PI * frac);
      const swell = 1 + swellAmp * env * (0.65 * Math.sin(swellF1 * dist + swellP1) + 0.35 * Math.sin(swellF2 * dist + swellP2));
      const rad = Math.max(0.026, baseR * swell);

      // Update wander vector: correlated random walk perpendicular to current direction.
      const jitter: V3 = [r.range(-0.42, 0.42), r.range(-0.42, 0.42), r.range(-0.42, 0.42)];
      bend = vAdd(vScale(bend, 0.82), vScale(jitter, 0.18));
      bend = vAddScaled(bend, dir, -vDot(bend, dir));
      const bendLen = vLen(bend);
      if (bendLen > 0.28) bend = vScale(bend, 0.28 / bendLen);

      // Gentle radial outward pull away from the cell body.
      const fromBody = vNorm(p);
      let steer = vAdd(bend, vScale(fromBody, 0.14));

      // Gentle repulsion from non-ancestor branches so branches spread out and never poke through another's skin.
      let blocked = false;
      for (let i = 0; i < cloud.length; i++) {
        const q = cloud[i];
        if (q.branchId === id || q.branchId === parentId) continue;
        // Skip the very beginning of sibling branches sharing our parent fork.
        if (dist < 1.2 && q.parentId === parentId && vDistSq(p, startP) < 1.5) continue;
        const dx = p[0] - q.p[0];
        const dy = p[1] - q.p[1];
        const dz = p[2] - q.p[2];
        const d2 = dx * dx + dy * dy + dz * dz;
        const reach = 2.6 * (rad + q.r) + 0.55;
        if (d2 >= reach * reach || d2 < 1e-8) continue;
        const d = Math.sqrt(d2);
        const minClear = 1.65 * (rad + q.r) + 0.16;
        if (d < minClear) {
          // Strong avoidance when approaching skin clearance.
          const push = ((minClear - d) / minClear) * 1.8 + 0.4;
          steer = vAddScaled(steer, [dx / d, dy / d, dz / d], push);
          if (d < 1.25 * (rad + q.r) + 0.08 && k > 3) blocked = true;
        } else {
          const w = (1 - d / reach) ** 2 * 0.35;
          steer = vAddScaled(steer, [dx / d, dy / d, dz / d], w);
        }
      }

      // Keep away from the soma once we have left it.
      const bodyD = vLen(p);
      if (depth > 0 && bodyD < 1.55 + rad) {
        steer = vAddScaled(steer, fromBody, 1.2);
      }
      // Gently bend inward if approaching the outer reach cap so no vertex ever crosses 10.
      if (bodyD > MAX_REACH - 0.8) {
        const radialDot = vDot(dir, fromBody);
        if (radialDot > 0) steer = vAddScaled(steer, fromBody, -radialDot * 1.5);
      }

      const nextDir = vNorm(vAddScaled(dir, steer, stepLen * 1.45));
      // Cap per-step turn angle so tubes never kink.
      const dot = clamp(vDot(dir, nextDir), -1, 1);
      if (dot < 0.94) {
        const perp = vNorm(vAddScaled(nextDir, dir, -dot));
        dir = vNorm(vAdd(vScale(dir, 0.94), vScale(perp, Math.sqrt(1 - 0.94 * 0.94))));
      } else {
        dir = nextDir;
      }

      const nextP = vAddScaled(p, dir, stepLen);
      if (vLen(nextP) > MAX_REACH || (blocked && isTerminal && k > 4)) break;

      p = nextP;
      dist += stepLen;
      const along = startAlong + (endAlong - startAlong) * (k / steps);
      samples.push({ p: [...p], t: [...dir], r: rad, s: dist, along });
      if ((k & 1) === 0 || k === steps) cloud.push({ p: [...p], r: rad, branchId: id, parentId });
    }

    // Refine tangents from central differences so tube frames align smoothly with the polyline.
    for (let i = 0; i < samples.length; i++) {
      const a = samples[Math.max(0, i - 1)].p;
      const b = samples[Math.min(samples.length - 1, i + 1)].p;
      samples[i].t = vNorm(vSub(b, a));
    }

    const br: Branch = {
      id,
      rootIndex,
      depth,
      samples,
      length: dist,
      tag: r.u(),
      fork: null,
      children: null,
    };
    allBranches.push(br);
    return br;
  };

  // Recursively grow a dendrite subtree placing `forksToPlace` bifurcations (2 to 4 per primary dendrite).
  const growTree = (
    rootIndex: number,
    depth: number,
    parentId: number,
    startP: V3,
    startDir: V3,
    rStart: number,
    remLen: number,
    forksToPlace: number,
  ): Branch => {
    const canFork = forksToPlace > 0 && remLen >= 1.1 && rStart >= 0.052 && vLen(startP) < MAX_REACH - 1.1;
    if (!canFork) {
      const rTip = r.range(0.028, 0.035);
      return growSegment(rootIndex, depth, parentId, startP, startDir, rStart, rTip, Math.max(0.55, remLen), 0, 1, true);
    }

    // Choose segment length before this fork, leaving ample reach for the remaining forks.
    const frac = depth === 0
      ? r.range(0.18, 0.26)
      : forksToPlace === 1
        ? r.range(0.34, 0.48)
        : r.range(0.28, 0.40);
    const segLen = Math.max(0.55, remLen * frac);
    const rEnd = Math.max(0.05, rStart * r.range(0.78, 0.88));
    const br = growSegment(rootIndex, depth, parentId, startP, startDir, rStart, rEnd, segLen, 0, 1, false);

    const tip = br.samples[br.samples.length - 1];
    if (vLen(tip.p) > MAX_REACH - 0.85 || br.length < 0.35) {
      // Stopped early by outer reach cap: taper cleanly to a tip instead of cramping a fork.
      const rTip = r.range(0.028, 0.035);
      const nS = br.samples.length;
      for (let k = 1; k < nS; k++) {
        const f = k / (nS - 1);
        br.samples[k].r = Math.min(br.samples[k].r, rStart + (rTip - rStart) * Math.pow(f, 0.85));
      }
      return br;
    }

    const T = tip.t;
    const arbitrary: V3 = Math.abs(T[1]) < 0.85 ? [0, 1, 0] : [1, 0, 0];
    const b1 = vNorm(vCross(T, arbitrary));
    const b2 = vCross(T, b1);
    const roll = r.range(0, Math.PI * 2);
    let uFork = vNorm(vAdd(vScale(b1, Math.cos(roll)), vScale(b2, Math.sin(roll))));
    if (vDot(uFork, tip.p) < -0.5 * vLen(tip.p)) uFork = vScale(uFork, -1);
    const vFork = vCross(T, uFork);

    // Fork angle between children: strictly 25 to 60 degrees (0.48 to 1.00 rad).
    const theta = r.range(0.48, 1.00);
    const alpha = theta * r.range(0.18, 0.34); // thicker child deflects less
    const beta = theta - alpha;                // thinner child deflects more
    const dirA = vNorm(vAdd(vScale(T, Math.cos(alpha)), vScale(uFork, -Math.sin(alpha))));
    const dirB = vNorm(vAdd(vScale(T, Math.cos(beta)), vScale(uFork, Math.sin(beta))));

    // Both children strictly thinner than parent, and unequal (rB < rA < rP).
    const rA = Math.max(0.042, tip.r * r.range(0.68, 0.78));
    const rB = Math.max(0.036, tip.r * r.range(0.48, 0.62));

    // Exact geometric crotch distances so child tubes separate cleanly without overlapping.
    const aA = rA * CAGE_SCALE;
    const aB = rB * CAGE_SCALE;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    const sCut = (aB + aA * cosT) / sinT;
    const tCut = (aA + aB * cosT) / sinT;
    br.fork = { dirA, dirB, uFork, vFork, rA, rB, sCut, tCut };

    // Distribute remaining forks asymmetrically across the two children.
    const left = forksToPlace - 1;
    let forksA = 0;
    let forksB = 0;
    if (left === 1) {
      if (r.u() < 0.75) forksA = 1;
      else forksB = 1;
    } else if (left === 2) {
      const p = r.u();
      if (p < 0.45) { forksA = 2; forksB = 0; }
      else if (p < 0.90) { forksA = 1; forksB = 1; }
      else { forksA = 0; forksB = 2; }
    } else if (left >= 3) {
      const p = r.u();
      if (p < 0.55) { forksA = 2; forksB = left - 2; }
      else if (p < 0.80) { forksA = left; forksB = 0; }
      else { forksA = 1; forksB = left - 1; }
    }

    const after = Math.max(1.2, remLen - br.length);
    const remLenA = Math.max(0.85, after * r.range(0.95, 1.12) - sCut * 0.6);
    const remLenB = Math.max(0.80, after * r.range(0.76, 0.96) - tCut * 0.6);
    const startA = vAddScaled(tip.p, dirA, sCut);
    const startB = vAddScaled(tip.p, dirB, tCut);

    const childA = growTree(rootIndex, depth + 1, br.id, startA, dirA, rA, remLenA, forksA);
    const childB = growTree(rootIndex, depth + 1, br.id, startB, dirB, rB, remLenB, forksB);
    br.children = [childA, childB];
    return br;
  };

  // Build each primary dendrite tree with its assigned fork budget (2 to 4 forks).
  for (let i = 0; i < numRoots; i++) {
    const q = soma.quads[soma.rootQuads[i]];
    const rootCenter = vScale(vAdd(vAdd(soma.verts[q[0]], soma.verts[q[1]]), vAdd(soma.verts[q[2]], soma.verts[q[3]])), 0.25);
    const totalTarget = i === 0 ? r.range(6.2, 7.2) : r.range(5.0, 6.4);
    const rootBranch = growTree(i, 0, -1, rootCenter, soma.rootDirs[i], soma.rootRadii[i], totalTarget, forkBudgets[i]);
    roots.push(rootBranch);
  }

  // Re-normalize along values monotonically from 0 at soma to 1 at every terminal tip.
  const normalizeAlong = (br: Branch, startDist: number, maxPath: number) => {
    for (const s of br.samples) {
      s.along = clamp((startDist + s.s) / maxPath, 0.01, 1.0);
    }
    if (br.children) {
      const endD = startDist + br.length;
      const maxA = maxPathOf(br.children[0], endD + (br.fork?.sCut ?? 0));
      const maxB = maxPathOf(br.children[1], endD + (br.fork?.tCut ?? 0));
      normalizeAlong(br.children[0], endD + (br.fork?.sCut ?? 0), maxA);
      normalizeAlong(br.children[1], endD + (br.fork?.tCut ?? 0), maxB);
    } else if (br.samples.length > 0) {
      br.samples[br.samples.length - 1].along = 1.0;
    }
  };
  const maxPathOf = (br: Branch, startDist: number): number => {
    const endD = startDist + br.length;
    if (!br.children) return endD;
    return Math.max(
      maxPathOf(br.children[0], endD + (br.fork?.sCut ?? 0)),
      maxPathOf(br.children[1], endD + (br.fork?.tCut ?? 0)),
    );
  };
  for (const root of roots) {
    normalizeAlong(root, 0, maxPathOf(root, 0));
  }

  // Apply the cell's seeded 3D rigid rotation to the soma and every skeleton sample so cells aren't all upright.
  for (let i = 0; i < soma.verts.length; i++) soma.verts[i] = applyRot(rot, soma.verts[i]);
  for (let i = 0; i < soma.rootDirs.length; i++) soma.rootDirs[i] = applyRot(rot, soma.rootDirs[i]);
  for (const br of allBranches) {
    for (const s of br.samples) {
      s.p = applyRot(rot, s.p);
      s.t = applyRot(rot, s.t);
    }
    if (br.fork) {
      br.fork.dirA = applyRot(rot, br.fork.dirA);
      br.fork.dirB = applyRot(rot, br.fork.dirB);
      br.fork.uFork = applyRot(rot, br.fork.uFork);
      br.fork.vFork = applyRot(rot, br.fork.vFork);
    }
  }

  return { soma, roots, branches: allBranches, somaTag, rot };
}

// --- Closed 2-manifold quad cage builder from the skeleton ---

function sampleAt(br: Branch, dist: number): Sample {
  const arr = br.samples;
  if (dist <= 0 || arr.length <= 1) return arr[0];
  if (dist >= br.length) return arr[arr.length - 1];
  let lo = 0;
  let hi = arr.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (arr[mid].s <= dist) lo = mid;
    else hi = mid;
  }
  const a = arr[lo];
  const b = arr[hi];
  const f = (dist - a.s) / Math.max(1e-9, b.s - a.s);
  return {
    p: vLerp(a.p, b.p, f),
    t: vNorm(vLerp(a.t, b.t, f)),
    r: a.r + (b.r - a.r) * f,
    s: dist,
    along: a.along + (b.along - a.along) * f,
  };
}

/** Allocates how many rings each branch gets so the final triangle count stays strictly inside detail's limit. */
function allocateRings(skeleton: Skeleton, detail: 0 | 1 | 2): Map<number, number> {
  const numRoots = skeleton.soma.rootQuads.length;
  let numForks = 0;
  let numTips = 0;
  for (const br of skeleton.branches) {
    if (br.children) numForks++;
    else numTips++;
  }
  // Exact overhead quads: soma non-root faces + 3 per fork box + 5 per rounded tip (4 taper + 1 cap).
  const overhead = 54 - numRoots + 3 * numForks + 5 * numTips;
  // Final triangle counts: detail 0 = 2*Q, detail 1 = 8*Q, detail 2 = 32*Q.
  const maxBaseQuads = detail === 0 ? 575 : detail === 1 ? 1080 : 2050;
  const ringBudget = Math.max(skeleton.branches.length, Math.floor((maxBaseQuads - overhead) / 4));

  // Weight each branch by length + curvature (and at detail 2, extra weight on post-fork thicker segments for spine proximity).
  const weights = skeleton.branches.map((br) => {
    const avgR = 0.5 * (br.samples[0].r + br.samples[br.samples.length - 1].r);
    let bend = 0;
    for (let k = 1; k < br.samples.length; k++) {
      bend += Math.acos(clamp(vDot(br.samples[k - 1].t, br.samples[k].t), -1, 1));
    }
    const curveFactor = 1 + 1.2 * bend;
    const spineBonus = detail === 2 && br.depth >= 1 ? 1.35 + 2.5 * avgR : 1.0;
    return Math.max(0.25, br.length * curveFactor * spineBonus);
  });
  const totalW = weights.reduce((a, b) => a + b, 0) || 1;

  const rings = new Map<number, number>();
  let used = 0;
  for (let i = 0; i < skeleton.branches.length; i++) {
    const br = skeleton.branches[i];
    // Forking segments get >= 2 rings even at detail 0 so the fork alignment twist stays gentle.
    const minR = detail === 0 ? (br.fork ? 2 : 1) : detail === 1 ? 2 : 3;
    const want = Math.max(minR, Math.round((ringBudget * weights[i]) / totalW));
    rings.set(br.id, want);
    used += want;
  }

  // Trim to fit strictly inside ringBudget while preferring to keep >= 2 rings on forking segments.
  while (used > ringBudget) {
    let bestId = -1;
    let bestRatio = -1;
    for (let i = 0; i < skeleton.branches.length; i++) {
      const br = skeleton.branches[i];
      const cur = rings.get(br.id)!;
      const floor = detail === 0 && br.fork && ringBudget >= skeleton.branches.length + numForks ? 2 : 1;
      if (cur <= floor) continue;
      const ratio = cur / weights[i];
      if (ratio > bestRatio) {
        bestRatio = ratio;
        bestId = br.id;
      }
    }
    if (bestId < 0) break;
    rings.set(bestId, rings.get(bestId)! - 1);
    used--;
  }
  return rings;
}

function buildCage(skeleton: Skeleton, detail: 0 | 1 | 2): QuadMesh {
  const { soma } = skeleton;
  const ringsOf = allocateRings(skeleton, detail);

  const posArr: number[] = [];
  const attrArr: number[] = [];
  const quadArr: number[] = [];

  const addVert = (p: V3, along: number, thick: number, tag: number) => {
    const id = posArr.length / 3;
    posArr.push(p[0], p[1], p[2]);
    attrArr.push(along, thick, tag);
    return id;
  };
  const addQuad = (a: number, b: number, c: number, d: number) => {
    quadArr.push(a, b, c, d);
  };

  // 1. Add soma vertices and all non-root soma quads.
  const rootSet = new Set(soma.rootQuads);
  for (let i = 0; i < soma.verts.length; i++) {
    addVert(soma.verts[i], 0, 0.95, skeleton.somaTag);
  }
  for (let qi = 0; qi < soma.quads.length; qi++) {
    if (rootSet.has(qi)) continue;
    const q = soma.quads[qi];
    addQuad(q[0], q[1], q[2], q[3]);
  }

  // Recursive tube + Y-fork builder: takes an open CCW loop [v0, v1, v2, v3] whose outward normal is along the branch.
  const extrudeBranch = (br: Branch, startLoop: [number, number, number, number], startU: V3) => {
    const numRings = ringsOf.get(br.id) ?? 1;
    // Slight tip shortening allowed at detail 0 (at most 10%, well under the 15% cap) only if terminal.
    const endDist = !br.children && detail === 0 ? br.length * 0.92 : br.length;

    // Precompute parallel-transported frame at the end of the segment so we can smoothly align a side face with a fork.
    let uPreview = startU;
    let tPrev = br.samples[0].t;
    for (let k = 1; k <= numRings; k++) {
      const s = sampleAt(br, (endDist * k) / numRings);
      uPreview = transport(uPreview, tPrev, s.t);
      tPrev = s.t;
    }

    let twistPerRing = 0;
    let forkShift = 0;
    if (br.fork) {
      const vPreview = vCross(tPrev, uPreview);
      // Four side face directions: side 0 (-V), side 1 (+U), side 2 (+V), side 3 (-U).
      const sides: V3[] = [vScale(vPreview, -1), uPreview, vPreview, vScale(uPreview, -1)];
      let bestSide = 1;
      let bestDot = -2;
      for (let si = 0; si < 4; si++) {
        const d = vDot(sides[si], br.fork.uFork);
        if (d > bestDot) {
          bestDot = d;
          bestSide = si;
        }
      }
      // Angle from the chosen side to br.fork.uFork around tPrev (always within +/- 45 deg).
      const chosen = sides[bestSide];
      const sinA = vDot(vCross(chosen, br.fork.uFork), tPrev);
      const cosA = clamp(vDot(chosen, br.fork.uFork), -1, 1);
      twistPerRing = Math.atan2(sinA, cosA) / numRings;
      forkShift = (bestSide + 3) & 3;
    }

    let prevLoop = startLoop;
    let u = startU;
    let tCur = br.samples[0].t;

    for (let k = 1; k <= numRings; k++) {
      const dist = (endDist * k) / numRings;
      const samp = sampleAt(br, dist);
      u = transport(u, tCur, samp.t);
      if (twistPerRing !== 0) u = vNorm(rotateAround(u, samp.t, twistPerRing));
      tCur = samp.t;
      const v = vCross(tCur, u);
      const a = samp.r * CAGE_SCALE;

      const r0 = addVert(vAdd(samp.p, vAdd(vScale(u, -a), vScale(v, -a))), samp.along, samp.r, br.tag);
      const r1 = addVert(vAdd(samp.p, vAdd(vScale(u, a), vScale(v, -a))), samp.along, samp.r, br.tag);
      const r2 = addVert(vAdd(samp.p, vAdd(vScale(u, a), vScale(v, a))), samp.along, samp.r, br.tag);
      const r3 = addVert(vAdd(samp.p, vAdd(vScale(u, -a), vScale(v, a))), samp.along, samp.r, br.tag);
      const ring: [number, number, number, number] = [r0, r1, r2, r3];

      // Connect prevLoop -> ring with 4 outward quads.
      for (let side = 0; side < 4; side++) {
        const next = (side + 1) & 3;
        addQuad(prevLoop[side], prevLoop[next], ring[next], ring[side]);
      }
      prevLoop = ring;
    }

    if (br.children && br.fork) {
      const f = br.fork;
      const tip = br.samples[br.samples.length - 1];
      // Shift ring indices cyclically so (b1, b2) is the Right face aligned with +uFork.
      const b0 = prevLoop[forkShift];
      const b1 = prevLoop[(forkShift + 1) & 3];
      const b2 = prevLoop[(forkShift + 2) & 3];
      const b3 = prevLoop[(forkShift + 3) & 3];

      // Place the 4 front vertices of the junction box: (f0, f3) on A's outer wall, (f1, f2) at the exact fork crotch.
      const aA = f.rA * CAGE_SCALE;
      const uA = vNorm(vAddScaled(f.uFork, f.dirA, -vDot(f.uFork, f.dirA)));
      const vF = f.vFork; // orthogonal to T, dirA, and dirB
      const cA = vAddScaled(tip.p, f.dirA, f.sCut);
      const alongA = br.children[0].samples[0].along;
      const tagA = br.children[0].tag;
      const tagMid = 0.5 * (br.children[0].tag + br.children[1].tag);

      const f0 = addVert(vAdd(cA, vAdd(vScale(uA, -aA), vScale(vF, -aA))), alongA, f.rA, tagA);
      const f1 = addVert(vAdd(cA, vAdd(vScale(uA, aA), vScale(vF, -aA))), alongA, 0.5 * (f.rA + f.rB), tagMid);
      const f2 = addVert(vAdd(cA, vAdd(vScale(uA, aA), vScale(vF, aA))), alongA, 0.5 * (f.rA + f.rB), tagMid);
      const f3 = addVert(vAdd(cA, vAdd(vScale(uA, -aA), vScale(vF, aA))), alongA, f.rA, tagA);

      // Three closed faces of the junction box (Bottom, Top, Left). Front opens to Child A; Right opens to Child B.
      addQuad(b0, b1, f1, f0); // Bottom (-vF)
      addQuad(b2, b3, f3, f2); // Top (+vF)
      addQuad(b3, b0, f0, f3); // Left (-uFork)

      // Child A continues out of the Front port (f0, f1, f2, f3) with u = uA.
      extrudeBranch(br.children[0], [f0, f1, f2, f3], uA);

      // Child B continues out of the Right port (b1, b2, f2, f1) with u = +vF (checked: dirB x vF = -uB).
      extrudeBranch(br.children[1], [b1, b2, f2, f1], vF);
    } else {
      // Rounded tip cap: one tapered ring forward, closed with a single quad face.
      const endSamp = sampleAt(br, endDist);
      const v = vCross(tCur, u);
      const aTip = endSamp.r * CAGE_SCALE * 0.58;
      const pTip = vAddScaled(endSamp.p, tCur, Math.max(0.025, endSamp.r * 0.9));
      const t0 = addVert(vAdd(pTip, vAdd(vScale(u, -aTip), vScale(v, -aTip))), 1, endSamp.r * 0.85, br.tag);
      const t1 = addVert(vAdd(pTip, vAdd(vScale(u, aTip), vScale(v, -aTip))), 1, endSamp.r * 0.85, br.tag);
      const t2 = addVert(vAdd(pTip, vAdd(vScale(u, aTip), vScale(v, aTip))), 1, endSamp.r * 0.85, br.tag);
      const t3 = addVert(vAdd(pTip, vAdd(vScale(u, -aTip), vScale(v, aTip))), 1, endSamp.r * 0.85, br.tag);
      const cap: [number, number, number, number] = [t0, t1, t2, t3];
      for (let side = 0; side < 4; side++) {
        const next = (side + 1) & 3;
        addQuad(prevLoop[side], prevLoop[next], cap[next], cap[side]);
      }
      addQuad(t0, t1, t2, t3);
    }
  };

  // 2. Extrude each primary dendrite directly from its open soma root quad.
  for (let i = 0; i < skeleton.roots.length; i++) {
    const q = soma.quads[soma.rootQuads[i]];
    const br = skeleton.roots[i];
    const t0 = br.samples[0].t;
    const edge0 = vSub(soma.verts[q[1]], soma.verts[q[0]]);
    const u0 = vNorm(vAddScaled(edge0, t0, -vDot(edge0, t0)));
    extrudeBranch(br, [q[0], q[1], q[2], q[3]], u0);
  }

  return {
    pos: Float32Array.from(posArr),
    attr: Float32Array.from(attrArr),
    quads: Uint32Array.from(quadArr),
    vCount: posArr.length / 3,
    qCount: quadArr.length / 4,
  };
}

// --- Typed-array Catmull-Clark subdivision and exact limit projection ---

function subdivide(mesh: QuadMesh): QuadMesh {
  const { pos, attr, quads, vCount: V, qCount: Q } = mesh;
  const E = 2 * Q; // closed 2-manifold quad mesh always has exactly 2Q undirected edges
  const outV = V + Q + E;
  const outPos = new Float32Array(3 * outV);
  const outAttr = new Float32Array(3 * outV);
  const outQuads = new Uint32Array(16 * Q);

  // 1. Face points at indices [V .. V + Q - 1].
  for (let q = 0; q < Q; q++) {
    const a = quads[4 * q];
    const b = quads[4 * q + 1];
    const c = quads[4 * q + 2];
    const d = quads[4 * q + 3];
    const o = 3 * (V + q);
    for (let k = 0; k < 3; k++) {
      outPos[o + k] = 0.25 * (pos[3 * a + k] + pos[3 * b + k] + pos[3 * c + k] + pos[3 * d + k]);
      outAttr[o + k] = 0.25 * (attr[3 * a + k] + attr[3 * b + k] + attr[3 * c + k] + attr[3 * d + k]);
    }
  }

  // 2. Hash all undirected edges to pair adjacent quads without string allocations.
  let cap = 16;
  while (cap < 4 * Q) cap <<= 1;
  const mask = cap - 1;
  const keyLo = new Int32Array(cap).fill(-1);
  const keyHi = new Int32Array(cap);
  const slotEdge = new Int32Array(cap);
  const edgeU = new Uint32Array(E);
  const edgeV = new Uint32Array(E);
  const edgeQ0 = new Uint32Array(E);
  const edgeQ1 = new Uint32Array(E);
  const quadEdges = new Uint32Array(4 * Q);
  let eCount = 0;

  for (let q = 0; q < Q; q++) {
    const base = 4 * q;
    for (let k = 0; k < 4; k++) {
      const u = quads[base + k];
      const v = quads[base + ((k + 1) & 3)];
      const lo = u < v ? u : v;
      const hi = u < v ? v : u;
      let h = (Math.imul(lo, 73856093) ^ Math.imul(hi, 19349663)) & mask;
      let e = -1;
      while (true) {
        const cur = keyLo[h];
        if (cur === -1) {
          e = eCount++;
          keyLo[h] = lo;
          keyHi[h] = hi;
          slotEdge[h] = e;
          edgeU[e] = lo;
          edgeV[e] = hi;
          edgeQ0[e] = q;
          break;
        }
        if (cur === lo && keyHi[h] === hi) {
          e = slotEdge[h];
          edgeQ1[e] = q;
          break;
        }
        h = (h + 1) & mask;
      }
      quadEdges[base + k] = e;
    }
  }

  // 3. Edge points at indices [V + Q .. V + Q + E - 1], and accumulate midpoints for vertex update.
  const sumF = new Float64Array(3 * V);
  const sumM = new Float64Array(3 * V);
  const sumFA = new Float64Array(3 * V);
  const sumMA = new Float64Array(3 * V);
  const val = new Int32Array(V);

  for (let e = 0; e < eCount; e++) {
    const u = edgeU[e];
    const v = edgeV[e];
    const f0 = V + edgeQ0[e];
    const f1 = V + edgeQ1[e];
    const o = 3 * (V + Q + e);
    for (let k = 0; k < 3; k++) {
      const pu = pos[3 * u + k];
      const pv = pos[3 * v + k];
      outPos[o + k] = 0.25 * (pu + pv + outPos[3 * f0 + k] + outPos[3 * f1 + k]);
      const mp = 0.5 * (pu + pv);
      sumM[3 * u + k] += mp;
      sumM[3 * v + k] += mp;

      const au = attr[3 * u + k];
      const av = attr[3 * v + k];
      outAttr[o + k] = 0.25 * (au + av + outAttr[3 * f0 + k] + outAttr[3 * f1 + k]);
      const ma = 0.5 * (au + av);
      sumMA[3 * u + k] += ma;
      sumMA[3 * v + k] += ma;
    }
  }

  // 4. Accumulate face points per original vertex and update original vertices [0 .. V - 1].
  for (let q = 0; q < Q; q++) {
    const f = 3 * (V + q);
    for (let c = 0; c < 4; c++) {
      const v = quads[4 * q + c];
      val[v]++;
      const o = 3 * v;
      sumF[o] += outPos[f];
      sumF[o + 1] += outPos[f + 1];
      sumF[o + 2] += outPos[f + 2];
      sumFA[o] += outAttr[f];
      sumFA[o + 1] += outAttr[f + 1];
      sumFA[o + 2] += outAttr[f + 2];
    }
  }

  for (let v = 0; v < V; v++) {
    const n = val[v];
    const inv = 1 / n;
    const inv2 = inv * inv;
    const keep = (n - 3) * inv;
    const o = 3 * v;
    for (let k = 0; k < 3; k++) {
      outPos[o + k] = (sumF[o + k] + 2 * sumM[o + k]) * inv2 + pos[o + k] * keep;
      outAttr[o + k] = (sumFA[o + k] + 2 * sumMA[o + k]) * inv2 + attr[o + k] * keep;
    }
  }

  // 5. Emit 4 sub-quads per original quad, preserving CCW outward winding.
  for (let q = 0; q < Q; q++) {
    const base = 4 * q;
    const v0 = quads[base];
    const v1 = quads[base + 1];
    const v2 = quads[base + 2];
    const v3 = quads[base + 3];
    const e0 = V + Q + quadEdges[base];
    const e1 = V + Q + quadEdges[base + 1];
    const e2 = V + Q + quadEdges[base + 2];
    const e3 = V + Q + quadEdges[base + 3];
    const fc = V + q;

    const o = 16 * q;
    outQuads[o] = v0; outQuads[o + 1] = e0; outQuads[o + 2] = fc; outQuads[o + 3] = e3;
    outQuads[o + 4] = v1; outQuads[o + 5] = e1; outQuads[o + 6] = fc; outQuads[o + 7] = e0;
    outQuads[o + 8] = v2; outQuads[o + 9] = e2; outQuads[o + 10] = fc; outQuads[o + 11] = e1;
    outQuads[o + 12] = v3; outQuads[o + 13] = e3; outQuads[o + 14] = fc; outQuads[o + 15] = e2;
  }

  return { pos: outPos, attr: outAttr, quads: outQuads, vCount: outV, qCount: 4 * Q };
}

/** Projects every vertex of a closed quad mesh onto its exact Catmull-Clark limit position. */
function projectToLimit(mesh: QuadMesh): void {
  const { pos, quads, vCount: V, qCount: Q } = mesh;
  const val = new Int32Array(V);
  const sumE = new Float64Array(3 * V);
  const sumF = new Float64Array(3 * V);

  for (let q = 0; q < Q; q++) {
    const base = 4 * q;
    for (let k = 0; k < 4; k++) {
      const v = quads[base + k];
      const next = quads[base + ((k + 1) & 3)];
      const opp = quads[base + ((k + 2) & 3)];
      val[v]++;
      const ov = 3 * v;
      const on = 3 * next;
      const oo = 3 * opp;
      sumE[ov] += pos[on];
      sumE[ov + 1] += pos[on + 1];
      sumE[ov + 2] += pos[on + 2];
      sumF[ov] += pos[oo];
      sumF[ov + 1] += pos[oo + 1];
      sumF[ov + 2] += pos[oo + 2];
    }
  }

  for (let v = 0; v < V; v++) {
    const n = val[v];
    const inv = 1 / (n * (n + 5));
    const o = 3 * v;
    const nn = n * n;
    pos[o] = (nn * pos[o] + 4 * sumE[o] + sumF[o]) * inv;
    pos[o + 1] = (nn * pos[o + 1] + 4 * sumE[o + 1] + sumF[o + 1]) * inv;
    pos[o + 2] = (nn * pos[o + 2] + 4 * sumE[o + 2] + sumF[o + 2]) * inv;
  }
}

/** Triangulates a closed quad mesh and computes smooth outward unit vertex normals. */
function finishMesh(mesh: QuadMesh): { position: Float32Array; normal: Float32Array; branch: Float32Array; index: Uint32Array } {
  const { pos, attr, quads, vCount: V, qCount: Q } = mesh;
  const index = new Uint32Array(6 * Q);
  const nAcc = new Float64Array(3 * V);

  const triNormal = (a: number, b: number, c: number, out: [number, number, number]) => {
    const ax = pos[3 * a], ay = pos[3 * a + 1], az = pos[3 * a + 2];
    const ex = pos[3 * b] - ax, ey = pos[3 * b + 1] - ay, ez = pos[3 * b + 2] - az;
    const fx = pos[3 * c] - ax, fy = pos[3 * c + 1] - ay, fz = pos[3 * c + 2] - az;
    out[0] = ey * fz - ez * fy;
    out[1] = ez * fx - ex * fz;
    out[2] = ex * fy - ey * fx;
    return out[0] * out[0] + out[1] * out[1] + out[2] * out[2];
  };

  const n1: [number, number, number] = [0, 0, 0];
  const n2: [number, number, number] = [0, 0, 0];
  const m1: [number, number, number] = [0, 0, 0];
  const m2: [number, number, number] = [0, 0, 0];

  for (let q = 0; q < Q; q++) {
    const base = 4 * q;
    const a = quads[base];
    const b = quads[base + 1];
    const c = quads[base + 2];
    const d = quads[base + 3];

    // Pick the diagonal (a-c vs b-d) that gives the cleaner pair of non-degenerate triangles.
    const ac1 = triNormal(a, b, c, n1);
    const ac2 = triNormal(a, c, d, n2);
    const bd1 = triNormal(a, b, d, m1);
    const bd2 = triNormal(b, c, d, m2);

    const useAC = Math.min(ac1, ac2) >= Math.min(bd1, bd2);
    const o = 6 * q;
    if (useAC) {
      index[o] = a; index[o + 1] = b; index[o + 2] = c;
      index[o + 3] = a; index[o + 4] = c; index[o + 5] = d;
    } else {
      index[o] = a; index[o + 1] = b; index[o + 2] = d;
      index[o + 3] = b; index[o + 4] = c; index[o + 5] = d;
    }

    // Equal-weight unit quad normal avoids diagonal bias so every incident quad at a fork crotch gets an equal vote.
    const dx1 = pos[3 * c] - pos[3 * a], dy1 = pos[3 * c + 1] - pos[3 * a + 1], dz1 = pos[3 * c + 2] - pos[3 * a + 2];
    const dx2 = pos[3 * d] - pos[3 * b], dy2 = pos[3 * d + 1] - pos[3 * b + 1], dz2 = pos[3 * d + 2] - pos[3 * b + 2];
    const qnx = dy1 * dz2 - dz1 * dy2;
    const qny = dz1 * dx2 - dx1 * dz2;
    const qnz = dx1 * dy2 - dy1 * dx2;
    const ql = Math.hypot(qnx, qny, qnz);
    if (ql > 1e-12) {
      const ux = qnx / ql, uy = qny / ql, uz = qnz / ql;
      nAcc[3 * a] += ux; nAcc[3 * a + 1] += uy; nAcc[3 * a + 2] += uz;
      nAcc[3 * b] += ux; nAcc[3 * b + 1] += uy; nAcc[3 * b + 2] += uz;
      nAcc[3 * c] += ux; nAcc[3 * c + 1] += uy; nAcc[3 * c + 2] += uz;
      nAcc[3 * d] += ux; nAcc[3 * d + 1] += uy; nAcc[3 * d + 2] += uz;
    }
  }

  const normal = new Float32Array(3 * V);
  for (let v = 0; v < V; v++) {
    const o = 3 * v;
    const nx = nAcc[o], ny = nAcc[o + 1], nz = nAcc[o + 2];
    const l = Math.hypot(nx, ny, nz) || 1;
    normal[o] = nx / l;
    normal[o + 1] = ny / l;
    normal[o + 2] = nz / l;
  }

  // Clamp branch attributes cleanly to expected ranges.
  for (let v = 0; v < V; v++) {
    const o = 3 * v;
    attr[o] = clamp(attr[o], 0, 1);
    attr[o + 1] = Math.max(0.01, attr[o + 1]);
    attr[o + 2] = clamp(attr[o + 2], 0, 1);
  }

  return { position: pos, normal, branch: attr, index };
}

function addNormal(acc: Float64Array, a: number, b: number, c: number, n: [number, number, number]) {
  acc[3 * a] += n[0]; acc[3 * a + 1] += n[1]; acc[3 * a + 2] += n[2];
  acc[3 * b] += n[0]; acc[3 * b + 1] += n[1]; acc[3 * b + 2] += n[2];
  acc[3 * c] += n[0]; acc[3 * c + 1] += n[1]; acc[3 * c + 2] += n[2];
}

// --- Dendritic spines: placement past the first fork and importance ordering ---

interface RawSpine {
  foot: V3;
  dir: V3;
  length: number;
  head: number;
  weight: number;
}

function growSpines(skeleton: Skeleton, seed: number): Float32Array {
  const r = makeRng(seed ^ 0x51a7e3);
  const raw: RawSpine[] = [];

  // Target uneven spine density per unit of length across eligible post-fork branches (0.5 to 3 per unit).
  const cellRateScale = r.range(0.95, 1.35);

  for (const br of skeleton.branches) {
    if (br.depth < 1) continue; // spines sit strictly past the first fork
    const marginStart = Math.min(0.22, Math.max(0.10, br.samples[0].r * 0.85));
    const marginEnd = br.children ? 0.08 : 0.10;
    if (br.length <= marginStart + marginEnd + 0.05) continue;

    // Smoothly clustered local density rate between 0.5 and 3.0 spines/unit.
    const baseRate = r.range(1.45, 2.55) * cellRateScale;
    const modFreq = r.range(1.8, 4.2);
    const modPhase = r.range(0, Math.PI * 2);
    const maxRate = 3.0;

    // Track a smooth orthonormal frame along the branch for radial placement.
    const t0 = br.samples[0].t;
    const ref: V3 = Math.abs(t0[1]) < 0.85 ? [0, 1, 0] : [1, 0, 0];
    let u = vNorm(vCross(t0, ref));
    let tPrev = t0;

    let s = marginStart;
    while (s < br.length - marginEnd) {
      const step = -Math.log(Math.max(1e-6, 1 - r.u())) / maxRate;
      s += step;
      if (s >= br.length - marginEnd) break;
      const rate = clamp(baseRate * (1.0 + 0.65 * Math.sin(modFreq * s + modPhase)), 0.5, 3.0);
      if (r.u() > rate / maxRate) continue;

      const samp = sampleAt(br, s);
      u = transport(u, tPrev, samp.t);
      tPrev = samp.t;
      const v = vCross(samp.t, u);

      const phi = r.range(0, Math.PI * 2);
      const radial = vNorm(vAdd(vScale(u, Math.cos(phi)), vScale(v, Math.sin(phi))));
      const foot = vAddScaled(samp.p, radial, samp.r);

      // Slight organic tilt along the branch while still pointing clearly outward from the centerline.
      const tilt = r.range(-0.28, 0.28);
      const dir = vNorm(vAddScaled(radial, samp.t, tilt));
      const length = r.range(0.08, 0.25);
      const head = r.range(0.02, 0.05);
      const weight = length * head * (0.75 + 0.25 * (1 - samp.along));
      raw.push({ foot, dir, length, head, weight });
    }
  }

  // Keep total spine count in a biological range (60 to 400); cap if extraordinarily dense.
  const limit = Math.min(raw.length, 380);
  const ordered = orderSpinesByImportance(raw, limit);

  const out = new Float32Array(ordered.length * 8);
  for (let i = 0; i < ordered.length; i++) {
    const sp = ordered[i];
    const o = 8 * i;
    out[o] = sp.foot[0];
    out[o + 1] = sp.foot[1];
    out[o + 2] = sp.foot[2];
    out[o + 3] = sp.dir[0];
    out[o + 4] = sp.dir[1];
    out[o + 5] = sp.dir[2];
    out[o + 6] = sp.length;
    out[o + 7] = sp.head;
  }
  return out;
}

/** Orders spines with weighted farthest-point sampling so any prefix covers the whole cell fairly. */
function orderSpinesByImportance(raw: RawSpine[], limit: number): RawSpine[] {
  const n = raw.length;
  if (n <= 1) return raw.slice(0, limit);

  let maxW = 0;
  let first = 0;
  for (let i = 0; i < n; i++) {
    if (raw[i].weight > maxW) {
      maxW = raw[i].weight;
      first = i;
    }
  }
  const invW = 1 / (maxW || 1);
  const minD2 = new Float64Array(n).fill(Infinity);
  const used = new Uint8Array(n);
  const result: RawSpine[] = [];

  let last = first;
  for (let step = 0; step < limit; step++) {
    used[last] = 1;
    result.push(raw[last]);
    const p = raw[last].foot;
    let bestIdx = -1;
    let bestScore = -1;
    for (let i = 0; i < n; i++) {
      if (used[i]) continue;
      const d2 = vDistSq(raw[i].foot, p);
      if (d2 < minD2[i]) minD2[i] = d2;
      const score = minD2[i] * (0.45 + 0.55 * raw[i].weight * invW);
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) break;
    last = bestIdx;
  }
  return result;
}

// --- Public API ---

/** Generates a closed neuron mesh and spine list for the given seed and level of detail (0, 1, or 2). */
export function growNeuron(seed: number, detail: 0 | 1 | 2): Neuron {
  const skeleton = buildSkeleton(seed);
  let cage = buildCage(skeleton, detail);
  for (let s = 0; s < detail; s++) cage = subdivide(cage);
  projectToLimit(cage);
  const mesh = finishMesh(cage);
  const spines = growSpines(skeleton, seed);
  return { ...mesh, spines };
}

/** One closed mushroom-shaped dendritic spine standing on y = 0, height 1, 112 triangles. */
export function spineShape(): { position: Float32Array; normal: Float32Array; index: Uint32Array } {
  const segs = 8;
  // Profile rings (y, radius) from flared foot through narrow stalk to bulbous round head.
  const rings: [number, number][] = [
    [0.0, 0.16],
    [0.12, 0.088],
    [0.36, 0.075],
    [0.56, 0.095],
    [0.68, 0.215],
    [0.82, 0.275],
    [0.94, 0.185],
  ];
  const nRings = rings.length;
  const vCount = 2 + nRings * segs; // bottom pole (0), rings (1..nRings*segs), top pole (vCount - 1)
  const position = new Float32Array(3 * vCount);
  const normal = new Float32Array(3 * vCount);

  // Bottom pole at (0, 0, 0) and top pole at (0, 1, 0).
  position[0] = 0; position[1] = 0; position[2] = 0;
  normal[0] = 0; normal[1] = -1; normal[2] = 0;
  const topPole = vCount - 1;
  position[3 * topPole] = 0; position[3 * topPole + 1] = 1; position[3 * topPole + 2] = 0;
  normal[3 * topPole] = 0; normal[3 * topPole + 1] = 1; normal[3 * topPole + 2] = 0;

  // Fill ring positions.
  for (let ri = 0; ri < nRings; ri++) {
    const [y, rad] = rings[ri];
    for (let si = 0; si < segs; si++) {
      const a = (si / segs) * Math.PI * 2;
      const v = 1 + ri * segs + si;
      position[3 * v] = Math.cos(a) * rad;
      position[3 * v + 1] = y;
      position[3 * v + 2] = Math.sin(a) * rad;
    }
  }

  // Build outward-facing triangles: 8 bottom + 6*16 side + 8 top = 112 triangles.
  const triCount = segs * (2 + 2 * (nRings - 1));
  const index = new Uint32Array(3 * triCount);
  let ptr = 0;
  const pushTri = (a: number, b: number, c: number) => {
    index[ptr++] = a; index[ptr++] = b; index[ptr++] = c;
  };

  // Note: as angle a increases from 0 (+X) to pi/2 (+Z), ring runs clockwise viewed from +Y;
  // so (a -> next -> up) faces outward.
  for (let si = 0; si < segs; si++) {
    const next = (si + 1) % segs;
    // Bottom cap: normal -Y.
    pushTri(0, 1 + si, 1 + next);
  }
  for (let ri = 0; ri < nRings - 1; ri++) {
    const r0 = 1 + ri * segs;
    const r1 = 1 + (ri + 1) * segs;
    for (let si = 0; si < segs; si++) {
      const next = (si + 1) % segs;
      pushTri(r0 + si, r1 + si, r1 + next);
      pushTri(r0 + si, r1 + next, r0 + next);
    }
  }
  const lastRing = 1 + (nRings - 1) * segs;
  for (let si = 0; si < segs; si++) {
    const next = (si + 1) % segs;
    // Top cap: normal +Y.
    pushTri(lastRing + si, topPole, lastRing + next);
  }

  // Compute smooth area-weighted outward normals from the triangles (exact for poles too).
  const nAcc = new Float64Array(3 * vCount);
  for (let t = 0; t < triCount; t++) {
    const a = index[3 * t], b = index[3 * t + 1], c = index[3 * t + 2];
    const ax = position[3 * a], ay = position[3 * a + 1], az = position[3 * a + 2];
    const ex = position[3 * b] - ax, ey = position[3 * b + 1] - ay, ez = position[3 * b + 2] - az;
    const fx = position[3 * c] - ax, fy = position[3 * c + 1] - ay, fz = position[3 * c + 2] - az;
    const nx = ey * fz - ez * fy;
    const ny = ez * fx - ex * fz;
    const nz = ex * fy - ey * fx;
    addNormal(nAcc, a, b, c, [nx, ny, nz]);
  }
  for (let v = 0; v < vCount; v++) {
    const o = 3 * v;
    const l = Math.hypot(nAcc[o], nAcc[o + 1], nAcc[o + 2]) || 1;
    normal[o] = nAcc[o] / l;
    normal[o + 1] = nAcc[o + 1] / l;
    normal[o + 2] = nAcc[o + 2] / l;
  }

  return { position, normal, index };
}
