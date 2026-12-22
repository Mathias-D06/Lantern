// Stars far behind everything, worked out from the direction alone, so that they can be bent, mirrored or tilted.
import { TSL, type N } from "./nodes";

const { abs, asin, atan, dot, exp, float, floor, fract, max, mix, normalize, pow, select, sin, smoothstep, texture, vec2, vec3 } = TSL;

const rand = (p: N, k: number): N => fract(sin(dot(p, vec3(12.9898, 78.233, 37.719)).add(k)).mul(43758.5453));

/** One size of star: a jittered grid on the six faces of a cube, one star in a `share` of the cells. `px` is how wide a
 *  pixel is in radians; a star never gets smaller than that, so nothing sparkles. */
function layer(dir: N, cells: number, share: number, px: N, power: number, twinkle: (own: N) => N): N {
  const a = abs(dir);
  const x = a.x.greaterThan(a.y).and(a.x.greaterThan(a.z));
  const y = a.y.greaterThan(a.z);
  const face = select(x, float(1), select(y, float(2), float(3))).mul(select(select(x, dir.x, select(y, dir.y, dir.z)).greaterThan(0), 1, -1));
  const flat = select(x, dir.yz.div(a.x), select(y, dir.zx.div(a.y), dir.xy.div(a.z)));
  const at = flat.mul(cells);
  const cell = vec3(floor(at), face.mul(17));
  const [r1, r2, r3, r4] = [rand(cell, 0), rand(cell, 1.7), rand(cell, 3.1), rand(cell, 5.3)];
  const off = at.sub(floor(at)).sub(vec2(r1, r2).mul(0.7).add(0.15)).div(cells);
  const near = off.div(max(px, 1e-5));
  const bright = pow(r3, 9).mul(power).add(power * 0.02);
  const tone = mix(mix(vec3(1, 0.72, 0.5), vec3(1, 0.95, 0.88), smoothstep(0, 0.45, r4)), vec3(0.66, 0.79, 1), smoothstep(0.5, 1, r4));
  const colour = mix(vec3(0.8, 0.85, 0.95), tone, smoothstep(0.1, 0.8, r3)); // colour shows only in the bright ones
  return colour.mul(exp(dot(near, near).mul(-0.9)).mul(bright).mul(r2.lessThan(share).select(1, 0)).mul(twinkle(r1)));
}

/** Thousands of faint stars, few bright ones. */
export const starfield = (dir: N, px: N, twinkle: (own: N) => N = () => float(1), layers = 3): N => {
  let sum = layer(dir, 22, 0.3, px.mul(1.3), 3, twinkle);
  if (layers > 1) sum = sum.add(layer(dir, 70, 0.45, px, 0.9, twinkle));
  if (layers > 2) sum = sum.add(layer(dir.yzx, 170, 0.5, px, 0.4, twinkle));
  return sum;
};

/** The Milky Way: a mottled grey band across `pole`, split by dark dust, with a few small pink patches. */
export function milkyWay(dir: N, noise: N, pole: readonly [number, number, number]): N {
  const m = normalize(vec3(...pole));
  const side = normalize(vec3(m.z, 0, m.x.negate()));
  const lat = asin(dot(dir, m).clamp(-1, 1));
  const lon = atan(dot(dir, side), dot(dir, m.cross(side))).div(6.28319);
  const at = (k: number, w: number, l = 1): N => texture(noise, vec2(lon.mul(k), lat.mul(w))).level(l);
  const [big, mid, fine] = [at(2, 0.55), at(5, 1.3), at(13, 3.3)];
  const wide = lat.add(big.r.sub(0.5).mul(0.22));
  const band = exp(wide.mul(wide).mul(-26)).mul(0.75).add(exp(wide.mul(wide).mul(-160)).mul(0.6));
  const cloud = mid.g.mul(0.9).add(fine.b.mul(0.55)).add(0.1);
  const core = lat.add(mid.b.sub(0.5).mul(0.2));
  const dust = exp(core.mul(core).mul(-210)).mul(smoothstep(0.36, 0.62, big.g.mul(0.5).add(fine.r.mul(0.5)))).mul(0.9);
  const glow = mix(vec3(0.62, 0.68, 0.84), vec3(1, 0.86, 0.7), exp(lat.mul(lat).mul(-40)));
  const pink = smoothstep(0.74, 0.86, mid.r).mul(exp(lat.mul(lat).mul(-120))).mul(0.5);
  return glow.mul(band).mul(cloud).mul(dust.oneMinus()).add(vec3(1, 0.32, 0.42).mul(pink).mul(band));
}
