// Engraved star-atlas shader pieces (about 1600, rag paper and burin ink) in TSL for WebGPU and WebGL2.
// Positions `p` are millimetres on a ~420x300 mm sheet centred on 0; `px` is millimetres per screen pixel.
import {
  Fn, PI, TWO_PI, abs, atan, clamp, cos, dot, exp, float, floor, fract, length, max, min, mix, normalize, round,
  select, sin, smoothstep, sqrt, vec2, vec3,
} from "three/tsl";
import type { N } from "./nodes";

// --- Seeded constants and sheet-wide procedural noise ---

/** Small deterministic LCG so every fixed layout constant is reproducible to the last bit. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

/** Deterministic angles and offsets for the four fibre layers, avoiding 0 and 90 deg so they never clash with mould lines. */
const FIBRE_LAYERS = (() => {
  const next = seeded(1603);
  return Array.from({ length: 4 }, (_, i) => ({
    angle: 0.24 + i * (Math.PI / 4) + (next() - 0.5) * 0.14,
    along: 0.16 + next() * 0.08,
    across: 1.9 + next() * 0.9,
    ox: next() * 90 - 45,
    oy: next() * 90 - 45,
    dark: i % 2 === 0,
  }));
})();

/** Rotates a 2D vector node by a constant angle in radians. */
function rot2(p: N, angle: number): N {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c)));
}

/** Pure-float 2D lattice hash in [0, 1); avoids trig and uint bitcasts so WGSL and GLSL match cleanly. */
const hash21: N = Fn(([c]: N) => {
  const a = fract(c.x.mul(0.27182818).add(c.y.mul(0.61803399)));
  const b = fract(c.x.mul(0.73205081).sub(c.y.mul(0.41421356)));
  const m = a.mul(b.add(17.13)).add(b.mul(a.add(29.71)));
  return fract(m.mul(a.add(b).add(1.37)));
}, { c: "vec2", return: "float" });

/** Pair of decorrelated 2D lattice hashes in [0, 1)^2 for jittered grids. */
const hash22: N = Fn(([c]: N) => {
  const a = fract(c.x.mul(0.27182818).add(c.y.mul(0.61803399)));
  const b = fract(c.x.mul(0.73205081).sub(c.y.mul(0.41421356)));
  const m1 = a.mul(b.add(17.13)).add(b.mul(a.add(29.71)));
  const m2 = a.mul(b.add(23.41)).sub(b.mul(a.add(13.89)));
  return vec2(
    fract(m1.mul(a.add(b).add(1.37))),
    fract(m2.mul(a.sub(b).add(2.71))),
  );
}, { c: "vec2", return: "vec2" });

/** Smooth 2D value noise in [0, 1] with quintic interpolation so derivatives stay continuous under raking light. */
const noise2: N = Fn(([p]: N) => {
  const i: N = floor(p);
  const f: N = fract(p);
  const u: N = f.mul(f).mul(f).mul(f.mul(f.mul(6).sub(15)).add(10));
  const a = hash21(i);
  const b = hash21(i.add(vec2(1, 0)));
  const c = hash21(i.add(vec2(0, 1)));
  const d = hash21(i.add(vec2(1, 1)));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}, { p: "vec2", return: "float" });

/** Smooth rounded-V crease profile: broad gutter dip plus tighter fold bottom, anti-aliased by `px`. */
function foldProfile(coord: N, broadDecay: number, tightDecay: number, px: N): { broad: N; tight: N } {
  const a = abs(coord);
  const wBroad = max(float(0.8), px);
  const wTight = max(float(0.35), px.mul(0.75));
  const broad = exp(sqrt(a.mul(a).add(wBroad.mul(wBroad))).div(-broadDecay));
  const tight = exp(sqrt(a.mul(a).add(wTight.mul(wTight))).div(-tightDecay));
  return { broad, tight };
}

/** Falling smoothstep (1 below `lo`, 0 above `hi`); always passes lo < hi so WGSL and GLSL stay well-defined. */
function smoothDown(lo: N | number, hi: N | number, x: N): N {
  return float(1).sub(smoothstep(lo, hi, x));
}

/** Sheet-wide fibre wobble in [-0.12, +0.12] mm; continuous everywhere on the sheet and damped when zoomed out. */
function fibreWobble(p: N, px: N): { wobble: N; grain: N; fade: N } {
  const f1 = noise2(rot2(p, FIBRE_LAYERS[0].angle).mul(vec2(0.34, 1.85))).sub(0.5);
  const f2 = noise2(rot2(p, FIBRE_LAYERS[2].angle).mul(vec2(0.34, 1.85)).add(vec2(13.4, -7.2))).sub(0.5);
  const grain = noise2(p.mul(1.35).add(vec2(11.3, 7.1)));
  const raw = f1.mul(0.1).add(f2.mul(0.08)).add(grain.sub(0.5).mul(0.06));
  const fade = smoothDown(float(0.12), float(1.2), px);
  return { wobble: raw.mul(fade), grain, fade };
}

// --- Paper, lighting, ink and printing ---

/** The sheet: colour (linear RGB) and height in mm. Warm rag paper: a slight mottle at three sizes, long fibres in all
 *  directions, faint chain and laid lines from the mould (about 25 mm and 1 mm apart), a few brown spots, darker towards
 *  the edges, one vertical fold down the middle and one weak horizontal one. */
export function paper(p: N, px: N, detail: boolean): { colour: N; height: N } {
  const pos = vec2(p);
  const pix = max(float(px), float(1e-4));

  // Noise budget: 5 lookups without detail, 10 with detail.
  const mottleL = noise2(pos.mul(0.017).add(vec2(3.1, 7.4)));
  const mottleM = noise2(rot2(pos, 0.42).mul(0.072).add(vec2(-11.2, 5.8)));
  const smallFade = smoothDown(float(0.45), float(2.4), pix);
  const mottleS = mix(float(0.5), noise2(rot2(pos, -0.68).mul(0.29).add(vec2(19.3, -14.7))), smallFade);

  // Warm antique rag base in linear RGB (~sRGB 0.92, 0.87, 0.77).
  const warmTone = mottleL.sub(0.5).mul(0.075).add(mottleM.sub(0.5).mul(0.045)).add(mottleS.sub(0.5).mul(0.032));
  let colour: N = vec3(0.83, 0.74, 0.56).mul(float(1).add(warmTone));
  colour = colour.add(vec3(0.018, 0.008, -0.014).mul(mottleL.sub(0.5)));

  let height: N = mottleL.sub(0.5).mul(0.09).add(mottleM.sub(0.5).mul(0.032)).add(mottleS.sub(0.5).mul(0.014));

  // Long rag fibres in all directions (4 layers with detail, 1 coarse layer without), anti-aliased and faded by `px`.
  const fibreFade = smoothDown(float(0.14), float(0.95), pix);
  const layerCount = detail ? 4 : 1;
  let fibreDark: N = float(0);
  let fibrePale: N = float(0);
  let fibreLift: N = float(0);
  for (let i = 0; i < layerCount; i++) {
    const f = FIBRE_LAYERS[i];
    const q = rot2(pos, f.angle).mul(vec2(f.along, f.across)).add(vec2(f.ox, f.oy));
    const n = noise2(q);
    // Sharp ridge from the middle of the noise range makes long, thin threads; widen & pale when narrower than a pixel.
    const ridge = float(1).sub(abs(n.mul(2).sub(1)));
    const pxSpread = pix.mul(f.across * 1.4);
    const lo = max(float(0), float(0.84).sub(pxSpread));
    const pale = float(0.16).div(pxSpread.add(0.16));
    const strand = smoothstep(lo, float(0.985), ridge).mul(pale);
    if (f.dark) fibreDark = fibreDark.add(strand);
    else fibrePale = fibrePale.add(strand);
    fibreLift = fibreLift.add(strand);
  }
  const fibreScale = fibreFade.div(detail ? 2.2 : 1.0);
  colour = mix(colour, colour.mul(vec3(0.86, 0.80, 0.71)), clamp(fibreDark.mul(fibreScale).mul(0.28), 0, 0.35));
  colour = mix(colour, colour.mul(vec3(1.05, 1.04, 1.01)), clamp(fibrePale.mul(fibreScale).mul(0.22), 0, 0.25));
  height = height.add(fibreLift.mul(fibreScale).mul(0.016));

  // Faint mould lines: laid lines ~1 mm apart (horizontal) and chain lines ~25 mm apart (vertical).
  const wireDrift = mottleL.sub(0.5).mul(0.26);
  const laidFade = smoothDown(float(0.14), float(0.5), pix); // fades cleanly to 0 before Nyquist
  const laidWave = cos(pos.y.add(wireDrift).mul(TWO_PI)).mul(laidFade);
  colour = colour.mul(float(1).add(laidWave.mul(0.016)));
  height = height.add(laidWave.mul(0.01));

  // Chain lines: never narrower than 1 pixel, paler when sub-pixel, fading before Nyquist at 25 mm spacing.
  const chainDist = abs(fract(pos.x.add(wireDrift).div(25).add(0.5)).sub(0.5)).mul(25);
  const chainW = float(0.36);
  const chainHalf = max(chainW.mul(0.5), pix.mul(0.5));
  const chainPale = min(float(1), chainW.div(pix)).mul(smoothDown(float(4.0), float(12.5), pix));
  const chainWire = smoothDown(max(float(0), chainHalf.sub(pix.mul(0.5))), chainHalf.add(pix.mul(0.5)), chainDist).mul(chainPale);
  const chainShadow = exp(chainDist.mul(chainDist).div(-5.5)).mul(smoothDown(float(3.0), float(12.5), pix));
  colour = colour.mul(float(1).sub(chainShadow.mul(0.022)).add(chainWire.mul(0.024)));
  height = height.sub(chainWire.mul(0.022));

  // Sheet edges (~420x300 mm, centred on 0): gentle warm oxidation towards the margins.
  const ex = abs(pos.x).div(210);
  const ey = abs(pos.y).div(150);
  const edgeMetric = mix(max(ex, ey), length(vec2(ex, ey)), 0.35).add(mottleL.sub(0.5).mul(0.1));
  const edgeDark = smoothstep(float(0.56), float(1.12), edgeMetric);
  colour = colour.mul(mix(vec3(1, 1, 1), vec3(0.79, 0.72, 0.61), edgeDark));

  // Sparse brown foxing spots (~20-35 across the 420x300 sheet, slightly likelier near aged margins).
  // Turned and pulled out of shape, else they'd show the noise's square cells.
  const spotN = noise2(rot2(pos, 0.61).mul(0.062).add(vec2(mottleM.sub(0.5), mottleS.sub(0.5)).mul(1.5)).add(vec2(-23.4, 41.7)));
  const spotThreshold = mix(float(0.91), float(0.85), edgeDark);
  let spots: N = smoothstep(spotThreshold, spotThreshold.add(0.12), spotN);
  if (detail) {
    const speckN = noise2(pos.mul(0.36).add(vec2(17.9, -31.2)));
    const speckFade = smoothDown(float(0.18), float(1.1), pix);
    // Irregular spot margins plus occasional pin-specks clustered around damp zones.
    spots = spots.mul(mix(float(1), mix(float(0.45), float(1.25), speckN), speckFade));
    const dampZone = smoothstep(float(0.65), float(0.9), spotN);
    spots = max(spots, smoothstep(float(0.94), float(0.992), speckN).mul(dampZone).mul(0.6).mul(speckFade));
  }
  const foxColour = vec3(0.42, 0.25, 0.11);
  colour = mix(colour, foxColour, clamp(spots.mul(0.38), 0, 0.45));

  // Vertical centre fold (folio gutter) and weak horizontal fold.
  const vFold = foldProfile(pos.x.add(mottleL.sub(0.5).mul(0.7)), 10.5, 1.5, pix);
  const hFold = foldProfile(pos.y.add(mottleM.sub(0.5).mul(0.5)), 7.5, 1.2, pix);
  const foldWear = vFold.broad.mul(0.065).add(vFold.tight.mul(0.055)).add(hFold.broad.mul(0.02)).add(hFold.tight.mul(0.018));
  colour = colour.mul(float(1).sub(foldWear));
  let foldHeight: N = vFold.broad.mul(-1.15).sub(vFold.tight.mul(0.32)).sub(hFold.broad.mul(0.26)).sub(hFold.tight.mul(0.07));
  if (detail) {
    // Extra fine crinkle concentrated along the folds and gentle sheet tooth.
    const crinkle = noise2(pos.mul(vec2(0.12, 0.65)).add(vec2(5.2, -9.1))).sub(0.5);
    const foldZone = max(vFold.broad, hFold.broad.mul(0.5));
    foldHeight = foldHeight.add(crinkle.mul(foldZone).mul(0.06).mul(smallFade));
  }
  height = height.add(foldHeight);

  return { colour, height };
}

/** The light falls low from the upper left. Takes height as a function so that it can take differences: returns
 *  brightness, about 0.75 to 1.1. */
export function raking(heightAt: (p: N) => N, p: N, px: N): N {
  const pos = vec2(p);
  const h = max(float(px).mul(0.75), float(0.12));
  const half = h.mul(0.5);
  // Three-point centred L-stencil: unbiased near p while keeping height evaluations to 3.
  const h0 = heightAt(pos.add(vec2(half.negate(), half.negate())));
  const hx = heightAt(pos.add(vec2(half, half.negate())));
  const hy = heightAt(pos.add(vec2(half.negate(), half)));
  const dhdx = hx.sub(h0).div(h);
  const dhdy = hy.sub(h0).div(h);

  const normal = normalize(vec3(dhdx.negate(), dhdy.negate(), float(1)));
  // Low raking light (~20 deg elevation) from upper left (-x, +y, +z).
  const light = normalize(vec3(-0.78, 0.52, 0.34));
  const flatDot = float(0.34 / Math.hypot(-0.78, 0.52, 0.34));
  const delta = dot(normal, light).sub(flatDot).div(flatDot);

  // Smooth C1 compression around 1.0: shadows dip toward 0.75, lit facets rise toward 1.10.
  const lit = float(1).add(delta.mul(0.1).div(delta.add(0.25)));
  const shaded = float(1).add(delta.mul(0.25).div(delta.negate().add(0.625)));
  const slopeShade = select(delta.greaterThanEqual(0), lit, shaded);

  // Gentle upper-left to lower-right falloff across the 420x300 sheet.
  const sheetGrad = pos.x.div(-210).mul(0.015).add(pos.y.div(150).mul(0.012));
  return clamp(slopeShade.add(sheetGrad), float(0.75), float(1.1));
}

/** Ink on paper: a signed distance to the stroke's edge in mm (negative inside) becomes coverage 0..1. Edges wobble
 *  along the fibres by up to 0.12 mm, the middle of a broad stroke is a little paler and mottled, thin strokes break up
 *  slightly. */
export function ink(distance: N, p: N, px: N): N {
  const pos = vec2(p);
  const dist = float(distance);
  const pix = max(float(px), float(1e-4));

  const { wobble, grain, fade } = fibreWobble(pos, pix);
  // Keep wobble active across strokes and their edges, fading out far into blank paper.
  const nearStroke = smoothDown(float(0), float(0.45), dist);
  const d = dist.add(wobble.mul(nearStroke));

  // Smooth ~1.2 px edge filter matches a 1-px box slope without ringing or aliasing.
  const edge = smoothDown(pix.mul(-0.6), pix.mul(0.6), d);

  // Broad strokes: ink pools darkest near the bevel and is slightly paler and mottled in the middle.
  const depth = max(float(0), dist.negate());
  const interior = smoothstep(float(0.18), float(0.65), depth);
  const broadMottle = noise2(pos.mul(0.45).add(vec2(-8.3, 14.6))).mul(0.65).add(grain.mul(0.35));
  const body = mix(float(0.98), mix(float(0.8), float(0.94), broadMottle), interior);

  // Thin strokes break up slightly along the paper tooth; damped when zoomed out so nothing sparkles.
  const thin = float(1).sub(smoothstep(float(0.05), float(0.22), depth));
  const tooth = smoothstep(float(0.16), float(0.56), grain);
  const breakup = mix(float(1), mix(float(0.68), float(1), tooth), thin.mul(fade));

  return clamp(edge.mul(body).mul(breakup), float(0), float(1));
}

/** The printed page's colour; ink also presses a very slight dent into the paper (returned as a height to add). */
export function print(paperColour: N, inkColour: N, coverage: N): { colour: N; dent: N } {
  const paperC = vec3(paperColour);
  const inkC = vec3(inkColour);
  const cov = clamp(float(coverage), float(0), float(1));
  // Thin ink stains subtractively so rag mottle shows through; heavy ink also sits slightly opaque on top.
  const absorbed = paperC.mul(mix(vec3(1, 1, 1), inkC, cov));
  const opaque = mix(paperC, inkC, cov);
  const colour = mix(absorbed, opaque, cov.mul(0.35));
  const dent = cov.mul(-0.035);
  return { colour, dent };
}

// --- Engraved marks and fills (each matched by a plain TypeScript twin in atlas.test.ts) ---

/** Signed distance to an engraved star: `points` rays (6 or 8, a node), each a thin wedge that tapers to nothing, uneven
 *  by a few percent from the seed; a small open circle in the middle when `open` is 1. `q` is relative to the star's
 *  middle, `r` its radius in mm. */
export function starMark(q: N, r: N, points: N, seed: N, open: N): N {
  const pos = vec2(q);
  const radius = float(r);
  const n = max(float(3), round(float(points)));
  const s = float(seed);
  const holeAmt = clamp(float(open), float(0), float(1));

  const dist = length(pos);
  const safeX = select(pos.x.equal(0).and(pos.y.equal(0)), float(1e-7), pos.x);
  const ang = atan(pos.y, safeX);

  const sector = TWO_PI.div(n);
  const rawIdx = floor(ang.div(sector).add(0.5));
  const k = rawIdx.sub(n.mul(floor(rawIdx.div(n))));
  const da = ang.sub(rawIdx.mul(sector));

  // Per-ray unevenness of a few percent from the seed and ray index.
  const h1 = hash21(vec2(k, s)).mul(2).sub(1);
  const h2 = hash21(vec2(k.add(11.3), s.add(3.7))).mul(2).sub(1);
  const rayLen = radius.mul(float(1).add(h1.mul(0.06)));
  const w0 = radius.mul(0.11).mul(float(1).add(h2.mul(0.05)));

  // Local coordinates of the nearest ray: u along the ray, v perpendicular to it.
  const u = dist.mul(cos(da));
  const v = abs(dist.mul(sin(da)));

  // Exact Euclidean signed distance to the tapering wedge edge from (0, w0) to (rayLen, 0).
  const ex = rayLen;
  const ey = w0.negate();
  const pxRel = u;
  const pyRel = v.sub(w0);
  const edgeLen2 = max(ex.mul(ex).add(ey.mul(ey)), float(1e-12));
  const t = clamp(pxRel.mul(ex).add(pyRel.mul(ey)).div(edgeLen2), float(0), float(1));
  const dEdge = length(vec2(pxRel.sub(ex.mul(t)), pyRel.sub(ey.mul(t))));
  const inside = u.mul(w0).add(v.mul(rayLen)).sub(rayLen.mul(w0));
  const dWedge = dEdge.mul(select(inside.lessThan(0), float(-1), float(1)));

  // Small central ring with an open circle when `open` is 1.
  const dRingOuter = min(dWedge, dist.sub(radius.mul(0.24)));
  const dOuter = mix(dWedge, dRingOuter, holeAmt);
  const dHole = radius.mul(0.14).sub(dist);
  const dStar = mix(dOuter, max(dOuter, dHole), holeAmt);

  return select(radius.lessThanEqual(1e-5), dist.add(10), dStar);
}

/** Signed distance to a line from a to b that swells in the middle and tapers at both ends like a burin's cut; `w` its
 *  greatest width in mm; `drawn` 0..1 how much of it has been drawn so far, from a. */
export function burinLine(p: N, a: N, b: N, w: N, drawn: N): N {
  const pos = vec2(p);
  const pa = pos.sub(vec2(a));
  const ab = vec2(b).sub(vec2(a));
  const len = length(ab);
  const safeLen = max(len, float(1e-6));
  const dir = ab.div(safeLen);

  const width = max(float(w), float(0));
  const dLim = clamp(float(drawn), float(0), float(1));

  const along = dot(pa, dir);
  const u = along.div(safeLen);
  const t = clamp(u, float(0), dLim);
  const segDist = length(pa.sub(dir.mul(t.mul(safeLen))));

  // Swells to full `w` at t = 0.5 and tapers smoothly to 0 at t = 0 and t = 1.
  const hw = width.mul(0.5).mul(sin(PI.mul(t)));
  const slope = width.mul(0.5).mul(PI).div(safeLen).mul(cos(PI.mul(t)));
  const norm = float(1).div(sqrt(float(1).add(slope.mul(slope))));
  // Clip at the drawn front so width is strictly zero beyond `drawn`.
  const dClip = along.sub(dLim.mul(safeLen));
  const dLine = max(segDist.sub(hw).mul(norm), dClip);

  const empty = dLim.lessThanEqual(1e-5).or(width.lessThanEqual(1e-5)).or(len.lessThanEqual(1e-5));
  return select(empty, length(pa).add(10), dLine);
}

/** Stippling: dots on a jittered grid whose size follows `tone` 0..1. Returns a signed distance. For the Milky Way. */
export function stipple(p: N, tone: N, spacing: N): N {
  const pos = vec2(p);
  const t = clamp(float(tone), float(0), float(1));
  const s = max(float(spacing), float(1e-4));
  const grid = pos.div(s);
  const base = floor(grid);
  const baseRadius = s.mul(0.5).mul(sqrt(t));

  // Search all 3x3 neighbouring cells so jittered dots never clip against cell edges.
  let best: N = s.mul(4);
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const cell = base.add(vec2(ox, oy));
      const jitter = hash22(cell).sub(0.5).mul(0.64);
      const center = cell.add(0.5).add(jitter).mul(s);
      const sizeVar = hash21(cell.add(vec2(19.7, 7.3))).mul(0.16).add(0.92);
      const d = length(pos.sub(center)).sub(baseRadius.mul(sizeVar));
      best = min(best, d);
    }
  }

  return select(t.lessThanEqual(1e-5), s, best);
}

/** Ruled sky: parallel lines along direction `dir` (unit vec2), `spacing` mm apart, whose width follows `tone` 0..1 and
 *  which waver by a few hundredths of a mm. Signed distance. */
export function ruled(p: N, dir: N, tone: N, spacing: N): N {
  const pos = vec2(p);
  const d = vec2(dir);
  const t = clamp(float(tone), float(0), float(1));
  const s = max(float(spacing), float(1e-4));

  const perp = vec2(d.y.negate(), d.x);
  const along = dot(pos, d);
  const across = dot(pos, perp);

  // Hand-ruled lines waver gently along their length by up to ~0.04 mm.
  const waver = noise2(vec2(along.mul(0.08), across.mul(0.35))).sub(0.5).mul(0.08);
  const distToLine = abs(fract(across.add(waver).div(s).add(0.5)).sub(0.5)).mul(s);
  const halfW = t.mul(0.42).mul(s);

  return select(t.lessThanEqual(1e-5), s, distToLine.sub(halfW));
}

/** Thin watercolour laid by hand: a soft, uneven edge that pools darker just inside it. `distance` to the area's outline
 *  in mm (negative inside). Returns 0..1 strength. */
export function wash(distance: N, p: N, seed: N): N {
  const pos = vec2(p);
  const dist = float(distance);
  const s = float(seed);
  const off = vec2(s.mul(37.13), s.mul(53.71));

  const n1 = noise2(pos.mul(0.11).add(off));
  const n2 = noise2(pos.mul(0.42).add(off.mul(1.7)).add(vec2(9.2, -4.8)));
  const n3 = noise2(pos.mul(0.035).add(off.mul(0.5)).add(vec2(-14.1, 21.3)));

  // Uneven hand-brushed edge and soft pigment boundary.
  const d = dist.add(n1.sub(0.5).mul(1.5)).add(n2.sub(0.5).mul(0.55));
  const mask = smoothDown(float(-0.75), float(0.95), d);

  // Pigment pools darker in a soft band just inside the drying edge.
  const rimPos = d.add(1.4).div(1.5);
  const rim = exp(rimPos.mul(rimPos).negate()).mul(mix(float(0.65), float(1), n2));
  const body = mix(float(0.42), float(0.68), n1.mul(0.55).add(n3.mul(0.45)));

  return clamp(mask.mul(clamp(body.add(rim.mul(0.32)), float(0), float(1))), float(0), float(1));
}
