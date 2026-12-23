// Shader pieces that styles share, in TSL, three.js's shader language: it runs on WebGPU and on its WebGL2 backend.
// Page positions reach the shaders through one small data texture, because that works the same on both (X3).
import * as THREE from "three/webgpu";
import * as tsl from "three/tsl";
import {
  Fn, Loop, cos, exp, float, fract, instanceIndex, int, interleavedGradientNoise, ivec2, max, mix, mrt, positionWorld,
  rtt, screenCoordinate, sin, smoothstep, sqrt, textureLoad, uniform, uv, varying, vec2, vec3, vec4,
} from "three/tsl";

/** TSL's types can't follow nodes through our helpers, so nodes are plain here and checked by the shader compiler. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type N = any;
export const TSL = tsl as unknown as Record<string, N>;

// --- What every page's shader needs to know ---

const WIDE = 128;
/** Blocks of one texel per page: where it is and how grown (0..1), where it was last frame, its lean now and then, and
 *  its focus level, flare, radius and seed. */
export const AT = 0, WAS = 1, LEAN = 2, LOOK = 3, TINT = 4;
/** A sixth, for a style that needs it: which way the surface a page lives on faces. */
export const OUT = 5;

export class PageData {
  readonly texture: THREE.DataTexture;
  readonly data: Float32Array;
  private rows: number;
  constructor(n: number, blocks = 5) {
    this.rows = Math.max(1, Math.ceil(n / WIDE));
    this.data = new Float32Array(WIDE * this.rows * blocks * 4);
    this.texture = new THREE.DataTexture(this.data, WIDE, this.rows * blocks, THREE.RGBAFormat, THREE.FloatType);
    this.texture.needsUpdate = true;
  }
  /** Where page i's four numbers of a block start in `data`. */
  slot(i: number, block: number) {
    return 4 * (block * this.rows * WIDE + i);
  }
  read(i: N, block: number): N {
    const k = int(i);
    return textureLoad(this.texture, ivec2(k.mod(WIDE), k.div(WIDE).add(block * this.rows)));
  }
}

// --- Motion ---

/** This frame's and the last frame's camera, without the sub-pixel shake of temporal anti-aliasing. */
export const camNow = uniform(new THREE.Matrix4());
export const camThen = uniform(new THREE.Matrix4());

/** The velocity output for something at `now` in the world that was at `then` a frame ago. */
export function motion(now: N, then: N = now): N {
  const a = varying(camNow.mul(vec4(now, 1)));
  const b = varying(camThen.mul(vec4(then, 1)));
  return vec4(a.xy.div(a.w).sub(b.xy.div(b.w)), 0, 1);
}
export const moves = (now: N, then?: N): N => mrt({ velocity: motion(now, then) });
export const standsStill = (): N => motion(positionWorld);

// --- Small maths ---

/** Turns v by a lean (x, z) in radians: the page's top goes one way and its foot the other. */
export const leanBy = (v: N, lean: N): N => {
  const [sx, cx, sz, cz] = [sin(lean.x), cos(lean.x), sin(lean.y), cos(lean.y)];
  const a = vec3(v.x.mul(cx).add(v.y.mul(sx)), v.y.mul(cx).sub(v.x.mul(sx)), v.z);
  return vec3(a.x, a.y.mul(cz).sub(a.z.mul(sz)), a.z.mul(cz).add(a.y.mul(sz)));
};
/** A fixed random number per instance. */
export const seedOf = (i: N, k: number): N => fract(sin(float(i).mul(12.9898).add(k * 78.233)).mul(43758.5453));
export const instance = instanceIndex;

// --- The image ---

/** Film's curve on brightness alone, so a colour keeps its hue; only what's far too bright goes towards white. */
export const filmic: N = Fn(([c]: N) => {
  const peak = max(c.r, max(c.g, c.b)).max(1e-4).toVar();
  const x = peak.mul(0.82);
  const y = x.mul(x.mul(2.51).add(0.03)).div(x.mul(x.mul(2.43).add(0.59)).add(0.14)).clamp(0, 1);
  const white = smoothstep(1.5, 14, peak).mul(0.85);
  return mix(c.div(peak), vec3(1), white).mul(y);
});

/** Very light grain, strongest in the middle tones, and a soft fall-off towards the corners. */
export const finish: N = Fn(([c, frame, amount]: N) => {
  const p = uv().sub(0.5);
  const shade = float(1).sub(p.dot(p).mul(0.42));
  const g = interleavedGradientNoise(screenCoordinate.xy.add(frame.mul(5.588))).sub(0.5);
  const l = c.dot(vec3(0.3, 0.6, 0.1));
  return c.mul(shade).add(g.mul(amount).mul(sqrt(l.max(0)).add(0.06)));
});

export interface Focus {
  near: N;
  far: N;
  /** Biggest blur, as a share of the picture's height. */
  most: N;
}

/** Depth of field at half size: one spiral gather with a soft edge, a fraction of the ready-made pass's cost.
 *  Everything between near and far stays exactly as sharp as it was drawn. */
export function softFocus(colour: N, viewZ: N, focus: Focus, frame: N, taps: number, height: N) {
  const blurOf = (z: N) => {
    const d = z.negate();
    const behind = d.sub(focus.far).div(d.max(1)).max(0);
    const before = focus.near.sub(d).div(d.max(0.5)).max(0);
    return behind.sub(before).mul(2.2).clamp(-1, 1);
  };
  const half = rtt(Fn(() => vec4(colour.sample(uv()).rgb.min(60), blurOf(viewZ)))(), null, null, { resolutionScale: 0.5, depthBuffer: false });
  const wide = rtt(Fn(() => {
    const here = half.sample(uv()).toVar();
    const turn = interleavedGradientNoise(screenCoordinate.xy.add(frame.mul(5.588))).mul(6.2831);
    const sum = vec4(here.rgb, here.a.abs()).toVar();
    const weight = float(1).toVar();
    const size: N = vec2((half as N).size());
    const reach = focus.most.mul(size.y);
    Loop(taps, ({ i }: N) => {
      const r = sqrt(float(i).add(0.5).div(taps));
      const a = float(i).mul(2.39996).add(turn);
      const s = half.sample(uv().add(vec2(cos(a), sin(a)).mul(r.mul(reach)).div(size)));
      // What's behind never spills over what's in front of it; what's in front spills as far as it is blurred.
      const c = s.a.greaterThan(here.a).select(s.a.abs().min(here.a.abs().mul(1.5)), s.a.abs());
      const w = smoothstep(r.mul(reach).sub(1.2), r.mul(reach).add(1.2), c.mul(reach));
      sum.addAssign(vec4(s.rgb, s.a.abs()).mul(w));
      weight.addAssign(w);
    });
    return sum.div(weight);
  })(), null, null, { resolutionScale: 0.5, depthBuffer: false });
  const out = Fn(() => {
    const c = colour.sample(uv());
    const b = wide.sample(uv());
    const own = blurOf(viewZ).abs();
    const px = max(own, b.a.mul(smoothstep(0, 0.35, b.a))).mul(focus.most).mul(height);
    return vec4(mix(c.rgb, b.rgb, smoothstep(0.6, 2, px)), 1);
  })();
  return { node: out as N, buffers: [half, wide] as N[] };
}

/** Light lost and gained along `d` units of air. */
export const throughAir = (colour: N, air: N, d: N, thick: N): N => mix(air, colour, exp(d.mul(thick).negate()));

/** Light shafts: how much open sky lies between here and the sun on screen, so lanterns and hills cast gaps in it. */
export const shafts = (scene: N, depth: N, sun: N, seen: N, frame: N) => {
  const { Fn, Loop, float, dot, exp, interleavedGradientNoise, screenCoordinate, step, uv, vec2, vec3, vec4, length } = TSL;
  return Fn(() => {
    const to = sun.sub(uv()).toVar();
    const shake = interleavedGradientNoise(screenCoordinate.xy.add(frame.mul(5.588)));
    const sum = vec3(0).toVar();
    Loop(28, ({ i }: N) => {
      const k = float(i).add(shake).div(28);
      const at = uv().add(to.mul(k)).toVar();
      const inside = step(0, at.x).mul(step(at.x, 1)).mul(step(0, at.y)).mul(step(at.y, 1));
      const near = at.sub(sun).mul(vec2(1.7, 1));
      const open = step(0.99999, depth.sample(at).level(0).r); // nothing but sky there
      sum.addAssign(scene.sample(at).level(0).rgb.sub(0.9).clamp(0, 4).mul(open).mul(inside).mul(exp(dot(near, near).mul(-60))).mul(k.mul(0.7).add(0.3)));
    });
    return vec4(sum.div(28).mul(seen).mul(exp(length(to.mul(vec2(1.7, 1))).mul(-3.2))), 1); // strongest near the sun, gone across the picture
  })();
};
