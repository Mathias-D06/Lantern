// Topographic: an archipelago from the air. Height = how many pages stand there and how well linked they are (relief.ts),
// then weather. A page is a lighthouse: the paint and the lamp are its cluster or group. The links of the page in focus
// are routes: by boat over the sea, on foot over the passes. Dark is moonlight, light is day. Written from the
// photographs listed in docs/research/graph-realism.md.
import * as THREE from "three/webgpu";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { heightAt } from "../erosion";
import { AT, LEAN, leanBy, LOOK, motion, seedOf, TINT, TSL, WAS, type N } from "../nodes";
import { Crowd, ids, quads } from "../parts";
import { separate, type Feel } from "../physics";
import { cellOf, Rule, SEA, type Landscape, type Plot, type Wish } from "../relief";
import type { View } from "../rig";
import { routes, WAY_POINTS } from "../routes";
import { starfield } from "../sky";
import { StageStyle } from "../stage";
import { noiseTexture } from "../textures";
import { nodeColours } from "../tokens";
import type { Data } from "../types";

const {
  Fn, Loop, abs, atan, attribute, cameraPosition, cos, cross, dot, exp, float, floor, fract, fwidth, interleavedGradientNoise,
  length, max, min, mix, mrt, normalize, positionGeometry, positionWorld, pow, reflect, rtt, screenCoordinate, select, sin,
  smoothstep, sqrt, step, texture, textureLoad, uniform, uv, varying, vec2, vec3, vec4, ivec2,
} = TSL;
type V3 = [number, number, number];

const RISE = 96; // the timeline's own coarse map: how much of each place has risen
const GLOW = 128; // lamplight over the map, texels a side
const ROWS = 160; // routes drawn at most
const TOWERS = [36, 11, 0]; // levels of detail, from this radius in px
const FEEL: Feel = {
  homeHz: 1.3, homeDamping: 0.3, linkHz: 0.12, drag: 0.04, gap: 0, most: 260,
  tilt: { hz: 0.8, damping: 0.13, lean: 0.0016 }, // a planted reed
};
const DAY = {
  sun: [-0.8, 0.52, 0.1], light: [3.7, 3.2, 2.5], sky: [0.27, 0.39, 0.62], air: [0.33, 0.49, 0.72], top: [0.055, 0.16, 0.44],
} as const;
const NIGHT = {
  sun: [-0.86, 0.5, -0.08], light: [0.8, 0.96, 1.3], sky: [0.042, 0.06, 0.105], air: [0.019, 0.03, 0.054], top: [0.0028, 0.006, 0.018],
} as const;

/** Weathered land takes a second or so to make, and both modes and some presets share it. */
const made = new WeakMap<Data, Map<string, Promise<Landscape>>>();
function weather(data: Data, plot: Plot, wish: Wish): Promise<Landscape> {
  const all = made.get(data) ?? new Map<string, Promise<Landscape>>();
  made.set(data, all);
  const key = JSON.stringify(wish);
  let p = all.get(key);
  if (!p) {
    p = new Promise<Landscape>((resolve, reject) => {
      const w = new Worker(new URL("../relief.worker.ts", import.meta.url), { type: "module" });
      w.onmessage = (e: MessageEvent<Landscape>) => {
        w.terminate();
        resolve(e.data);
      };
      w.onerror = (e) => {
        w.terminate();
        all.delete(key);
        reject(new Error(`relief worker: ${e.message || "failed to start"}`));
      };
      w.postMessage({ plot, wish });
    });
    all.set(key, p);
  }
  return p;
}

export class TopographicStyle extends StageStyle {
  protected slim = 0.4;
  private E = 100; // half the map's side
  private peak = 20;
  private big = 1;
  private plot!: Plot;
  private land!: Landscape;
  private rule!: Rule;
  private whole!: Float32Array;
  /** Of each place: the share of its height that has risen from the sea so far, now and when it's done. */
  private risen = new Float32Array(RISE * RISE).fill(1);
  private rising: Float32Array | null = null;
  private riseMap!: THREE.DataTexture;
  private groundMap!: THREE.DataTexture;
  private coverMap!: THREE.DataTexture;
  private glowMap!: THREE.DataTexture;
  private noise!: THREE.Texture;
  private towers!: Crowd;
  private each: THREE.Mesh[] = []; // one instance per page
  private trees: { mesh: THREE.Mesh; at: THREE.Vector3 } | null = null;
  private ways!: { points: THREE.DataTexture; roads: THREE.InstancedBufferAttribute; meshes: THREE.Mesh[]; main: number | null; shown: number };
  private pixel = uniform(0.001);
  private ring = uniform(new THREE.Vector3(0, 0, -99)); // where a pulse started, and when
  private eye = uniform(new THREE.Vector3());
  private ahead = uniform(new THREE.Vector3());
  private toWorld = uniform(new THREE.Matrix4());
  private lit = true;

  private get tone() {
    return this.night ? NIGHT : DAY;
  }
  private get sun(): N {
    const [x, y, z] = this.tone.sun;
    const l = Math.hypot(x, y, z);
    return vec3(x / l, y / l, z / l);
  }

  // --- The scene ---

  protected async build() {
    const { data, f, night } = this;
    const n = data.nodes.length;
    const flat = await this.ctx.layout(2);
    const box = new THREE.Box3().setFromArray(flat);
    const mid = box.getCenter(new THREE.Vector3());
    const wide = Math.max(...box.getSize(new THREE.Vector3()).toArray());
    const span = wide * 0.62 + 20;
    const few = Math.exp(-n / 120);
    this.big = THREE.MathUtils.clamp(span / 130, 0.75, 1.5);
    const links = data.nodes.map((p) => p.links_in);
    const radius = Float32Array.from(links, (l) => (1.7 + 0.72 * Math.sqrt(l)) * this.big);
    const home = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) home.set([flat[3 * i] - mid.x, 0, mid.y - flat[3 * i + 1]], 3 * i); // not mirrored
    separate(home, radius.map((r) => 0.42 * r), 0.3, [1, 0, 1]);
    const sigma = 0.026 * span + 7 * Math.exp(-n / 150);
    let far = 0;
    for (let i = 0; i < n; i++) far = Math.max(far, Math.abs(home[3 * i]), Math.abs(home[3 * i + 2]));
    const E = (this.E = Math.max(span, far + sigma * 4.4));
    this.peak = span * (0.09 + 0.075 * few);
    this.plot = {
      x: Float32Array.from({ length: n }, (_, i) => home[3 * i]), z: Float32Array.from({ length: n }, (_, i) => home[3 * i + 2]), links, extent: E, sigma, peak: this.peak, pad: radius.map((v) => 0.62 * v),
    };
    const sun = new THREE.Vector3(...this.tone.sun).normalize().toArray() as V3;
    const trees = Math.min([0, 5000, 14_000, 28_000, 46_000][f.environment], Math.round((1.1 * E * E) / this.big ** 2));
    this.land = await weather(data, this.plot, { size: [192, 256, 384, 512, 512][f.material], seed: 11, strength: 0.85, trees, sun });
    this.rule = new Rule(this.plot, RISE);
    this.whole = this.rule.at(n);
    for (let i = 0; i < n; i++) home[3 * i + 1] = this.footAt(home[3 * i], home[3 * i + 2]) + radius[i];
    this.makeWorld({ home, radius, pairs: data.pairs, mass: new Float32Array(n).fill(1) }, { ...FEEL, ground: (x, z) => this.footAt(x, z) });

    this.camera.near = 0.35;
    this.camera.far = E * 34;
    this.rig.ground = (x, z) => this.footAt(x, z) + 1.4;
    this.contact = 0.9 * this.big;
    this.bokeh = 26;
    this.glow = night ? { strength: 0.4, radius: 0.55, threshold: 1.3 } : { strength: 0.12, radius: 0.5, threshold: 2.6 };
    this.noise = this.own(noiseTexture());
    this.makeMaps();
    this.makeSky();
    this.makeGround();
    this.makeWater();
    if (trees) this.makeTrees();
    this.makeTowers(n);
    this.makeWays();
  }

  protected homeView(): View {
    const v = this.fit(0.12, 0.92, 0.84, this.data.nodes.length > 60 ? 1.6 : 4);
    return { ...v, dist: Math.max(v.dist, 26 * this.big) };
  }
  protected openingView(): View {
    const h = this.homeView();
    return { ...h, dist: h.dist * 1.5, theta: h.theta - 0.5, phi: 1.25 };
  }
  protected viewOf(i: number): View {
    const at = this.at(i);
    const r = this.radius[i];
    const target: V3 = [at[0], at[1] + 0.15 * r, at[2]];
    const dist = r * 7 + 5;
    const { theta } = this.rig.view;
    // The lowest view, nearest to where the camera is now, that no hill or tower stands in.
    let [best, least] = [{ theta, phi: 1.3 }, Infinity];
    for (const phi of [1.36, 1.24, 1.1, 0.95]) for (const turn of [0, 0.4, -0.4, 0.8, -0.8, 1.3, -1.3, 1.9, -1.9, 2.6]) {
      let cost = 0.05 * Math.abs(turn) + 0.7 * (1.36 - phi) + 1.5 * this.hiddenBy(i, theta + turn, phi, dist);
      for (let k = 1; k <= 14; k++) {
        const d = (dist * k) / 14;
        const [x, z] = [at[0] + d * Math.sin(phi) * Math.sin(theta + turn), at[2] + d * Math.sin(phi) * Math.cos(theta + turn)];
        cost += Math.max(0, this.footAt(x, z) + 0.5 * r - at[1] - d * Math.cos(phi)) / r;
      }
      if (cost < least) [best, least] = [{ theta: theta + turn, phi }, cost];
    }
    return { target, dist, ...best };
  }
  /** Lighthouses are built from the ground up. */
  protected birthplace(i: number): V3 {
    const [x, y, z] = this.at(i);
    return [x, y - 2.2 * this.radius[i], z];
  }
  protected pulseAt(from: THREE.Vector3, along: THREE.Vector3): V3 {
    return from.clone().addScaledVector(along, along.y < -0.02 ? Math.min(3 * this.rig.dist, -from.y / along.y) : this.rig.dist).toArray() as V3;
  }
  protected pulsed(at: V3) {
    this.ring.value.set(at[0], at[2], this.time);
  }

  // --- The land, on the computer's side ---

  /** The height a foot stands at: the land's, or a rock that just clears the water. */
  private footAt(x: number, z: number) {
    const { E, land, risen } = this;
    const h = heightAt(land.height, land.size, cellOf(x, E, land.size), cellOf(z, E, land.size)) * heightAt(risen, RISE, cellOf(x, E, RISE), cellOf(z, E, RISE));
    return Math.max(0.12, (h - SEA) * this.peak);
  }

  private stand() {
    const { home } = this.world;
    for (let i = 0; i < this.radius.length; i++) home[3 * i + 1] = this.footAt(home[3 * i], home[3 * i + 2]) + this.radius[i];
    const out = this.riseMap.image.data as unknown as Uint16Array;
    for (let k = 0; k < out.length; k++) out[k] = THREE.DataUtils.toHalfFloat(this.risen[k]);
    this.riseMap.needsUpdate = true;
    this.world.wake();
  }

  private makeMaps() {
    const { land } = this;
    const half = (size: number, data: Uint16Array, format: THREE.PixelFormat) => {
      const t = this.own(new THREE.DataTexture(data, size, size, format, THREE.HalfFloatType));
      t.magFilter = t.minFilter = THREE.LinearFilter;
      t.needsUpdate = true;
      return t;
    };
    this.groundMap = half(land.size, Uint16Array.from(land.ground, (v) => THREE.DataUtils.toHalfFloat(v)), THREE.RGBAFormat);
    this.riseMap = half(RISE, new Uint16Array(RISE * RISE).fill(0x3c00), THREE.RedFormat);
    this.glowMap = half(GLOW, new Uint16Array(4 * GLOW * GLOW), THREE.RGBAFormat);
    this.coverMap = this.own(new THREE.DataTexture(land.cover, land.size, land.size, THREE.RGBAFormat));
    this.coverMap.magFilter = this.coverMap.minFilter = THREE.LinearFilter;
    this.coverMap.needsUpdate = true;
  }

  // --- The land, the air and the light, for shaders ---

  private on(xz: N, size: number): N {
    return xz.add(this.E).div(2 * this.E).mul(size - 1).add(0.5).div(size);
  }
  /** Height, running water, sand and sunlight at a place. */
  private ground(xz: N): N {
    const g = texture(this.groundMap, this.on(xz, this.land.size)).level(0);
    const up = texture(this.riseMap, this.on(xz, RISE)).level(0).r;
    return vec4(g.r.mul(up).sub(SEA).mul(this.peak), g.yzw);
  }

  /** The noise texture at a place, `size` units a tile: two of them, turned and shared out unevenly, so no repeats show. */
  private loose(xz: N, size: number, move: N = vec2(0)): N {
    const at = (turn: number, by: number): N => {
      const [c, s] = [Math.cos(turn) / (size * by), Math.sin(turn) / (size * by)];
      return texture(this.noise, vec2(xz.x.mul(c).add(xz.y.mul(s)), xz.y.mul(c).sub(xz.x.mul(s))).add(move));
    };
    return mix(at(0.5, 1), at(2.1, 0.77), smoothstep(0.42, 0.58, texture(this.noise, xz.div(size * 2.7)).a));
  }

  /** 0 to 1: how much cloud is over a place. Thinner over the pages, so that it never hides many. */
  private cloud(xz: N, soft = 0.13): N {
    const { E } = this;
    const t = this.u.time;
    const n = texture(this.noise, xz.div(E * 2.1).add(vec2(t.mul(0.0011), t.mul(0.0004)))).level(0).r.mul(0.62)
      .add(texture(this.noise, xz.div(E * 0.62).add(vec2(t.mul(0.0019), t.mul(0.0011)))).level(0).g.mul(0.38));
    const least = mix(0.6, 0.53, smoothstep(0.5 * E, 1.5 * E, length(xz)));
    return smoothstep(least, least.add(soft), n);
  }
  /** The share of sunlight that the clouds let through. */
  private under(p: N): N {
    const s = this.sun;
    return this.cloud(p.xz.add(s.xz.div(s.y).mul(float(this.roof).sub(p.y)))).mul(-0.62).add(1);
  }
  private get roof() {
    return this.peak * 1.25 + this.E * 0.1;
  }

  /** The light on a surface: the sun or moon, the sky, what the ground throws back, and lamps near by. */
  private light(n: N, shade: N, open: N, p: N): N {
    const { light, sky } = this.tone;
    const face = dot(n, this.sun).max(0);
    const up = n.y.mul(0.5).add(0.5);
    return vec3(...light).mul(face).mul(shade).add(vec3(...sky).mul(up).mul(open)).add(vec3(...light).mul(vec3(0.05, 0.045, 0.03)).mul(up.oneMinus()).mul(open)).add(this.lamplight(p).mul(up));
  }
  private lamplight(p: N): N {
    return this.night ? texture(this.glowMap, this.on(p.xz, GLOW)).level(0).rgb : vec3(0);
  }

  /** Distance turns everything the colour of the air. */
  private far(c: N, p: N): N {
    const d = length(p.sub(cameraPosition));
    return mix(vec3(...this.tone.air), c, exp(d.div(this.E * (this.night ? 12 : 15)).negate()));
  }

  private sky(dir: N, stars = false): N {
    const up = dir.y.max(0);
    const { top, air } = this.tone;
    const toSun = dot(dir, this.sun).max(0);
    let c: N = mix(vec3(...air), vec3(...top), pow(up, 0.42));
    if (this.night) {
      c = c.add(vec3(0.05, 0.06, 0.08).mul(pow(toSun, 24)));
      if (stars) {
        const px = this.pixel.mul(0.9);
        const off = length(cross(dir, this.sun));
        const face = texture(this.noise, dir.xy.mul(9)).level(1).r;
        c = c.add(starfield(dir, px, (own: N) => sin(this.u.time.mul(own.mul(2).add(1)).add(own.mul(50))).mul(0.2).add(0.8), 3).mul(smoothstep(0.02, 0.4, up)).mul(0.5));
        c = c.add(vec3(1.5, 1.45, 1.3).mul(smoothstep(0.02, 0.0185, off)).mul(step(0, dot(dir, this.sun))).mul(face.mul(0.7).add(0.5)));
      }
    } else {
      c = c.add(vec3(1, 0.85, 0.6).mul(pow(toSun, 9).mul(0.12)));
      if (stars) c = c.add(vec3(30, 27, 21).mul(smoothstep(0.99993, 0.99997, toSun)));
    }
    // Banks of cloud far out, flat underneath.
    const at = dir.xz.div(up.add(0.1));
    const blur = stars ? 0 : 3; // waves mirror no outlines
    const turned = (a: number): N => vec2(at.x.mul(Math.cos(a)).add(at.y.mul(Math.sin(a))), at.y.mul(Math.cos(a)).sub(at.x.mul(Math.sin(a))));
    const bank = texture(this.noise, at.mul(0.13).add(this.u.time.mul(0.0002))).level(blur).b.mul(0.5).add(texture(this.noise, turned(0.7).mul(0.41)).level(blur).r.mul(0.3)).add(texture(this.noise, turned(1.9).mul(1.27)).level(blur).g.mul(0.2));
    const lit = this.night ? vec3(0.045, 0.058, 0.09) : vec3(0.86, 0.88, 0.92);
    return mix(c, lit, smoothstep(stars ? 0.53 : 0.42, stars ? 0.72 : 0.78, bank).mul(smoothstep(0.015, stars ? 0.09 : 0.45, up)).mul(0.75));
  }

  private makeSky() {
    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
    mat.colorNode = Fn(() => this.sky(normalize(positionWorld.sub(cameraPosition)), true))();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(this.E * 24, 32, 24), mat);
    dome.renderOrder = -10;
    dome.frustumCulled = false;
    this.scene.add(dome);
  }

  // --- Islands ---

  private makeGround() {
    const { E, land, night, f } = this;
    const m = f.material;
    const M = [128, 192, 320, 448, 512][m];
    const p = new Float32Array(3 * M * M);
    const dry = new Uint8Array(M * M);
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
      const k = j * M + i;
      p.set([(2 * E * i) / (M - 1) - E, 0, (2 * E * j) / (M - 1) - E], 3 * k);
      dry[k] = heightAt(land.height, land.size, (i * (land.size - 1)) / (M - 1), (j * (land.size - 1)) / (M - 1)) > SEA - 0.03 ? 1 : 0;
    }
    const index: number[] = [];
    for (let j = 0; j < M - 1; j++) for (let i = 0; i < M - 1; i++) {
      const k = j * M + i;
      if (dry[k] + dry[k + 1] + dry[k + M] + dry[k + M + 1]) index.push(k, k + M, k + 1, k + 1, k + M, k + M + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(p, 3));
    geo.setIndex(index);
    const mat = new THREE.MeshBasicNodeMaterial();
    mat.positionNode = vec3(positionGeometry.x, this.ground(positionGeometry.xz).x, positionGeometry.z);
    mat.colorNode = Fn(() => {
      const at = positionWorld;
      const g = this.ground(at.xz).toVar();
      const c = texture(this.coverMap, this.on(at.xz, land.size)).toVar();
      const d = length(at.sub(cameraPosition));
      const s = c.xy.mul(2).sub(1);
      const n = vec3(s.x, sqrt(dot(s, s).oneMinus().max(0.02)), s.y).toVar();
      const tex = (size: number): N => this.loose(at.xz, size * this.big);
      const [wide, mid] = [tex(53), tex(15)];
      const small: N = m >= 1 ? tex(4.7) : mid;
      const tiny: N = m >= 3 ? tex(1.5) : small;
      const h = at.y.div(this.peak * (1 - SEA)).toVar();
      const steep = n.y.oneMinus().toVar();
      const layers = texture(this.noise, vec2(at.x.add(at.z).mul(0.021), at.y.mul(0.19).add(wide.r.mul(0.3)))); // rock lies in beds

      const crack = smoothstep(0.07, 0, abs(mid.a.sub(0.5))).add(smoothstep(0.09, 0, abs(small.a.sub(0.5))).mul(0.7)).clamp(0, 1).toVar();
      const rock = mix(vec3(0.06, 0.054, 0.05), vec3(0.19, 0.162, 0.135), smoothstep(0.3, 0.7, layers.r.mul(0.6).add(small.g.mul(0.4)))).mul(tiny.b.mul(0.7).add(0.65))
        .mul(crack.mul(-0.5).add(1)).mul(smoothstep(0.15, 0.8, g.y).mul(-0.35).add(1)).toVar();
      const grass = mix(vec3(0.05, 0.068, 0.02), vec3(0.135, 0.13, 0.048), mid.r.mul(0.6).add(small.b.mul(0.4))).mul(tiny.r.mul(0.6).add(0.7));
      const wood = mix(vec3(0.014, 0.026, 0.011), vec3(0.042, 0.062, 0.022), small.r.mul(0.7).add(mid.g.mul(0.3)));
      const sand = mix(vec3(0.44, 0.35, 0.235), vec3(0.62, 0.53, 0.39), small.r.mul(0.5).add(tiny.g.mul(0.5)));
      const ice = vec3(0.56, 0.6, 0.66).mul(small.g.mul(0.2).add(mid.b.mul(0.16)).add(0.8));

      const bare = smoothstep(0.17, 0.36, steep.add(mid.b.sub(0.5).mul(0.22)).add(g.y.mul(0.05)));
      const green = smoothstep(0.62, 0.4, h.add(wide.g.sub(0.5).mul(0.3)));
      let base: N = mix(rock, grass, green.mul(bare.oneMinus()));
      base = mix(base, wood, smoothstep(0.3, 0.62, c.w.add(small.b.sub(0.5).mul(0.35))));
      const bay = smoothstep(0.4, 0.62, this.loose(at.xz, 61 * this.big).r.add(g.z.mul(0.2))).mul(0.036).add(0.003);
      const beach = smoothstep(1.35, 0.7, h.add(mid.r.sub(0.5).mul(0.012)).div(bay)).mul(smoothstep(0.34, 0.16, steep));
      base = mix(base, rock.mul(0.7), smoothstep(0.03, 0.008, h)); // the sea keeps the lowest rocks bare
      base = mix(base, sand, beach);
      const snow = smoothstep(0.8, 0.9, h.add(wide.r.sub(0.5).mul(0.26)).add(g.y.mul(0.05))).mul(smoothstep(0.34, 0.16, steep.add(small.r.sub(0.5).mul(0.3))));
      base = mix(base, ice, snow);
      base = base.mul(smoothstep(0.03 * this.peak, 0, at.y).mul(-0.5).add(1)); // wet by the last wave
      // A trodden, bare circle and the shine of a stream bed.
      base = mix(base, vec3(0.05, 0.05, 0.045), smoothstep(0.62, 0.95, g.y).mul(green).mul(0.35));

      const near = exp(d.div(-90 * this.big));
      const lump = wide.yz.sub(0.5).mul(mix(0.2, 0.8, bare)).add(mid.xy.sub(0.5).mul(mix(0.28, 1.1, bare))).add(small.zw.sub(0.5).mul(mix(0.45, 0.9, bare)).mul(near)).add(m >= 3 ? tiny.xy.sub(0.5).mul(0.5).mul(exp(d.div(-40 * this.big))) : vec2(0));
      n.addAssign(vec3(lump.x, 0, lump.y).mul(smoothstep(0, 0.4, snow).mul(-0.7).add(1)));
      const shade = g.w.mul(this.under(at));
      const lit = base.mul(this.light(normalize(n), shade, c.z.mul(c.z), at)).toVar();
      // The map in the landscape: faint contour lines, every fifth a little stronger.
      const line = (every: number, w: number) => {
        const x = at.y.div(this.peak * (1 - SEA)).mul(16 / every);
        return smoothstep(w, 0, abs(fract(x.sub(0.5)).sub(0.5)).div(fwidth(x).max(1e-5)));
      };
      const lines = line(1, 1.1).mul(night ? 0.1 : 0.18).add(line(5, 1.5).mul(night ? 0.14 : 0.26)).mul(smoothstep(6 * this.big, 40 * this.big, d)).mul(smoothstep(0, 0.02, h));
      const drawn = mix(lit, night ? vec3(0.1, 0.13, 0.19) : vec3(0.03, 0.025, 0.02), lines);
      return this.far(drawn, at);
    })();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  // --- The sea ---

  private makeWater() {
    const { E, night, f, peak } = this;
    const m = f.material;
    const looks = [0, 0, 0, 10, 18][f.environment];
    const deepest = SEA * peak;
    const mat = new THREE.MeshBasicNodeMaterial();
    mat.colorNode = Fn(() => {
      const p = positionWorld;
      const t = this.u.time;
      const to = cameraPosition.sub(p);
      const d = length(to);
      const look = to.div(d);
      const b = this.big;
      // Waves in four sizes, each its own way, fading as they get smaller than a pixel.
      const wave = (size: number, speed: number, ch: "xy" | "zw"): N =>
        this.loose(p.xz, size * b, vec2(t.mul(speed), t.mul(speed * 0.31)))[ch].sub(0.5).mul(exp(d.div(size * b * -13)));
      const gust = smoothstep(0.32, 0.68, this.loose(p.xz, E * 1.3, vec2(t.mul(0.0012))).r);
      const slope = wave(46, 0.006, "xy").mul(0.09).add(wave(15, 0.013, "zw").mul(0.13)).toVar();
      if (m >= 1) slope.addAssign(wave(4.6, 0.03, "xy").mul(gust.mul(0.2).add(0.1)));
      if (m >= 2) slope.addAssign(wave(1.5, 0.07, "zw").mul(gust.mul(0.16).add(0.08)));

      // What lies below: the seabed, seen through water that takes the red out first.
      const g = this.ground(p.xz).toVar();
      const depth = g.x.negate().max(0);
      const bent = this.ground(p.xz.add(slope.mul(depth.min(2)).mul(1.4)).sub(look.xz.div(look.y.max(0.25)).mul(depth.mul(0.3)))).toVar();
      const deep = bent.x.negate().max(0).div(deepest).toVar();
      const [reef, reefs] = [this.loose(p.xz, 0.46 * E), this.loose(p.xz, 0.11 * E)];
      const bed = mix(vec3(0.5, 0.43, 0.31), vec3(0.1, 0.12, 0.075), smoothstep(0.42, 0.66, reef.g.mul(0.55).add(reefs.r.mul(0.45))).mul(smoothstep(0.05, 0.3, deep))).toVar();
      if (m >= 3) {
        // Sunlight, gathered into a net of lines on the sand.
        const net = (o: number): N => abs(texture(this.noise, p.xz.div(5.2 * b).add(slope.mul(0.12)).add(vec2(t.mul(0.011 * o), t.mul(0.007)))).r.sub(0.5));
        bed.mulAssign(exp(net(1).add(net(-1)).mul(-26)).mul(1.5).mul(smoothstep(0.45, 0.05, deep)).mul(exp(d.div(-60 * b))).add(0.9));
      }
      const lit = this.light(vec3(0, 1, 0), g.w.mul(this.under(p)), float(1), p).toVar();
      const through = exp(deep.mul(vec3(9, 3.1, 2.3)).negate());
      const body = night ? vec3(0.006, 0.022, 0.034) : vec3(0.002, 0.021, 0.042);
      const inside = bed.mul(through).add(mix(vec3(0.01, 0.11, 0.115), body, smoothstep(0.05, 0.75, deep)).mul(through.b.oneMinus())).mul(lit).mul(0.62);

      // What it mirrors: the sky, islands, and the sun on thousands of small faces.
      const n = normalize(vec3(slope.x.negate(), 1, slope.y.negate()));
      const back = reflect(look.negate(), n).toVar();
      back.y.assign(sqrt(back.y.mul(back.y).add(0.012))); // no edge where a wave turns past the horizon
      const mirror = this.sky(normalize(back)).toVar();
      if (looks) {
        const hit = float(0).toVar();
        const shake = interleavedGradientNoise(screenCoordinate.xy.add(this.u.frame.mul(5.588)));
        Loop(looks, ({ i }: N) => {
          const k = float(i).add(shake).div(looks);
          const q = p.add(back.mul(k.mul(k).mul(0.9 * E).add(0.3)));
          hit.assign(max(hit, smoothstep(0, 0.5, this.ground(q.xz).x.sub(q.y))));
        });
        mirror.assign(mix(mirror, vec3(...this.tone.sky).mul(0.12).add(vec3(...this.tone.light).mul(0.014)), hit.mul(0.9)));
      }
      const facing = max(dot(look, n), 0.03);
      const fresnel = pow(facing.oneMinus(), 5).mul(0.9).add(0.02).min(0.8);
      const half = normalize(this.sun.add(look));
      const lace = this.loose(p.xz.add(slope.mul(0.6)), 4.1 * b, vec2(t.mul(0.004))).toVar();
      const lace2 = m >= 2 ? this.loose(p.xz, 1.3 * b, vec2(t.mul(-0.009))) : lace;
      const tight = mix(170, 46, smoothstep(0.4 * E, 4 * E, d));
      const glint: N = pow(dot(normalize(vec3(slope.x.mul(-1.7), 1, slope.y.mul(-1.7))), half).max(0), tight).mul(night ? 1.1 : 2.2).mul(gust.mul(0.7).add(0.3)).mul(mix(0.6, lace2.b.mul(2).sub(0.35).max(0.1), exp(d.div(-70 * b)))).mul(this.under(p));
      const c = inside.mul(fresnel.oneMinus()).add(mirror.mul(fresnel)).add(vec3(...this.tone.light).mul(glint).mul(night ? 0.8 : 0.3)).toVar();

      // Foam: one thin broken line that runs up the shore, a second behind it, and crests far out where it blows.
      const torn = lace.r.mul(0.6).add(lace2.g.mul(0.4)).toVar();
      const off = depth.div(max(length(vec2(texture(this.coverMap, this.on(p.xz, this.land.size)).xy.sub(0.5))).mul(2), 0.08)).div(b); // about how far from the shore
      const beat = off.mul(0.55).add(t.mul(0.16)).add(lace.b.mul(0.9)).add(texture(this.noise, p.xz.div(37 * b)).g.mul(4));
      const front = smoothstep(0.55, 0.98, fract(beat)).mul(smoothstep(1, 0.985, fract(beat)));
      const wash = smoothstep(0.75, 0.1, off.add(sin(t.mul(0.7).add(lace.b.mul(9))).mul(0.25)));
      const surf = front.mul(smoothstep(4.2, 0.9, off)).mul(smoothstep(0.42, 0.58, torn)).add(wash.mul(smoothstep(0.3, 0.5, torn))).clamp(0, 1);
      const crest = smoothstep(0.7, 0.78, torn.mul(0.7).add(this.loose(p.xz, 31 * b).b.mul(0.3))).mul(smoothstep(0.5, 0.95, gust)).mul(smoothstep(0.5, 0.9, deep)).mul(exp(d.div(-90 * b))).mul(lace2.r.mul(1.6).sub(0.4).clamp(0, 1)).mul(0.9);
      const age = t.sub(this.ring.z);
      const ringAt = length(p.xz.sub(this.ring.xy)).sub(age.mul(this.E * 0.42));
      const pulse = exp(ringAt.mul(ringAt).div(E * E * 0.0011).negate()).mul(smoothstep(2.6, 0.3, age)).mul(step(0, age)).mul(smoothstep(0.35, 0.6, torn));
      c.assign(mix(c, vec3(0.86, 0.9, 0.92).mul(lit.mul(0.42)), surf.mul(0.88).add(crest).add(pulse.mul(0.7)).clamp(0, 0.92)));
      return this.far(c, p);
    })();
    const water = new THREE.Mesh(new THREE.CircleGeometry(E * 23, 96).rotateX(-Math.PI / 2), mat);
    water.frustumCulled = false;
    this.scene.add(water);
  }

  // --- Clouds ---

  protected air(colour: N, viewZ: N): N {
    const steps = [0, 4, 8, 14, 24][this.f.environment];
    if (!steps) return colour;
    const { E, night } = this;
    const [low, high] = [this.roof, this.roof + 0.13 * E];
    const fine = this.f.material >= 3;
    const dense = (p: N): N => {
      const h = p.y.sub(low).div(high - low).clamp(0, 1);
      const puff = texture(this.noise, p.xz.div(E * 0.34).add(vec2(p.y.div(E * 0.42), p.y.div(E * -0.5).add(this.u.time.mul(0.002))))).level(0);
      let edge: N = puff.r.mul(0.7).add(puff.b.mul(0.3)).sub(0.5);
      if (fine) edge = edge.add(texture(this.noise, p.xz.div(E * 0.11).add(vec2(p.y.div(E * 0.13), p.y.div(E * 0.17)))).level(0).g.sub(0.5).mul(0.45));
      return smoothstep(0.3, 0.56, this.cloud(p.xz, 0.3).mul(1.4).add(edge.mul(0.55)).sub(pow(abs(h.sub(0.22)), 1.6).mul(1.35)));
    };
    const drift = Fn(() => {
      const end = this.toWorld.mul(vec4(uv().mul(vec2(2, -2)).add(vec2(-1, 1)), 0.5, 1));
      const dir = normalize(end.xyz.div(end.w).sub(this.eye)).toVar();
      const stop = viewZ.negate().div(dot(dir, this.ahead).max(0.05)).min(E * 9);
      const slant = select(abs(dir.y).lessThan(1e-3), 1e-3, dir.y);
      const [a, b] = [float(low).sub(this.eye.y).div(slant), float(high).sub(this.eye.y).div(slant)];
      const start = min(a, b).max(0).toVar();
      const len = max(a, b).min(stop).sub(start).max(0).min(E * 1.5).toVar();
      const shake = interleavedGradientNoise(screenCoordinate.xy.add(this.u.frame.mul(5.588)));
      const left = float(1).toVar();
      const sum = vec3(0).toVar();
      const toSun = this.sun.mul(0.05 * E);
      const across = pow(dot(dir, this.sun).max(0), 6);
      Loop(steps, ({ i }: N) => {
        const s = start.add(len.mul(float(i).add(shake).div(steps)));
        const p = this.eye.add(dir.mul(s));
        const rho = dense(p).mul(smoothstep(0.1 * E, 0.55 * E, s)).toVar(); // none in the camera's face
        const thick = dense(p.add(toSun)).add(dense(p.add(toSun.mul(2.4))));
        const lit = exp(thick.mul(-1.5)).mul(across.mul(1.6).add(0.75));
        const h = p.y.sub(low).div(high - low);
        const c = vec3(...this.tone.light).mul(lit).mul(night ? 0.11 : 0.33).add(vec3(...this.tone.sky).mul(h.mul(0.5).add(0.45)));
        const pass = exp(rho.mul(len.div(steps)).mul(-60 / E));
        sum.addAssign(mix(vec3(...this.tone.air), c, exp(s.div(E * -15))).mul(pass.oneMinus()).mul(left));
        left.mulAssign(pass);
      });
      return vec4(sum, left);
    })();
    const half = this.own(rtt(drift, null, null, { depthBuffer: false }));
    this.sized(half, 0.5);
    return vec4(colour.rgb.mul(half.a).add(half.rgb), 1);
  }

  // --- Forest ---

  private makeTrees() {
    const { land, big, f } = this;
    const count = land.trees.length / 4;
    if (!count) return;
    const mat = (near: boolean) => {
      const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
      const tree = attribute("aTree", "vec4");
      const foot = this.ground(tree.xy);
      const gone = length(vec3(tree.x, foot.x, tree.y).sub(cameraPosition));
      const edge = 34 * big;
      const here = near ? smoothstep(edge, edge * 0.94, gone) : smoothstep(edge * 0.94, edge, gone);
      const turn = tree.w.mul(6.28);
      const q = positionGeometry;
      const local = vec3(q.x.mul(cos(turn)).sub(q.z.mul(sin(turn))), q.y, q.z.mul(cos(turn)).add(q.x.mul(sin(turn))));
      const tall = tree.z.mul(big * 1.15).mul(step(0.05, foot.x));
      const sway = sin(this.u.time.mul(1.3).add(tree.x.mul(0.2)).add(tree.w.mul(9))).mul(q.y.mul(q.y)).mul(near && f.field ? 0.025 : 0);
      m.positionNode = vec3(tree.x, foot.x.sub(0.06), tree.y).add(local.mul(vec3(0.3, 1, 0.3)).add(vec3(sway, 0, 0)).mul(tall).mul(step(0.001, here)));
      const n = attribute("normal", "vec3");
      const vn = varying(vec3(n.x.mul(cos(turn)).sub(n.z.mul(sin(turn))), n.y, n.z.mul(cos(turn)).add(n.x.mul(sin(turn)))));
      const v = varying(vec4(foot.w, tree.w, q.y, 0));
      m.colorNode = Fn(() => {
        const leaf = mix(vec3(0.018, 0.034, 0.014), vec3(0.05, 0.075, 0.024), v.y.mul(0.6).add(texture(this.noise, positionWorld.xz.mul(0.9).add(positionWorld.y)).r.mul(0.4)));
        const c = leaf.mul(v.z.mul(0.9).add(0.35)).mul(this.light(normalize(vn), v.x.mul(this.under(positionWorld)), v.z.mul(0.6).add(0.4), positionWorld)).mul(1.15);
        return this.far(c, positionWorld);
      })();
      return m;
    };
    const cloneOf = (g: THREE.BufferGeometry, a: THREE.InstancedBufferAttribute, n: number) => {
      const out = new THREE.InstancedBufferGeometry();
      out.index = g.index;
      out.setAttribute("position", g.attributes.position);
      out.setAttribute("normal", g.attributes.normal);
      out.setAttribute("aTree", a);
      out.instanceCount = n;
      return out;
    };
    const add = (g: THREE.InstancedBufferGeometry, near: boolean) => {
      const mesh = new THREE.Mesh(g, mat(near));
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      return mesh;
    };
    add(cloneOf(new THREE.ConeGeometry(1, 1, 5, 1, true).translate(0, 0.5, 0), new THREE.InstancedBufferAttribute(land.trees, 4), count), false);
    const close = new THREE.InstancedBufferAttribute(new Float32Array(4 * 2500), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    this.trees = { mesh: add(cloneOf(conifer(f.material >= 3 ? 5 : 3, f.material >= 3 ? 11 : 7), close, 0), true), at: new THREE.Vector3(1e9, 0, 0) };
  }

  /** Trees near the camera are drawn branch by branch. */
  private groveNear() {
    const { trees, land, big } = this;
    if (!trees) return;
    const c = this.camera.position;
    if (c.distanceTo(trees.at) < 1.5 * big) return;
    trees.at.copy(c);
    const geo = trees.mesh.geometry as THREE.InstancedBufferGeometry;
    const a = geo.getAttribute("aTree") as THREE.InstancedBufferAttribute;
    const out = a.array as Float32Array;
    const reach = (38 * big) ** 2;
    let n = 0;
    if (c.y < 45 * big + this.peak) for (let k = 0; k < land.trees.length && n < out.length; k += 4) {
      if ((land.trees[k] - c.x) ** 2 + (land.trees[k + 1] - c.z) ** 2 < reach) {
        for (let q = 0; q < 4; q++) out[n + q] = land.trees[k + q];
        n += 4;
      }
    }
    geo.instanceCount = n / 4;
    trees.mesh.visible = n > 0;
    a.needsUpdate = true;
  }

  // --- Lighthouses ---

  /** Something of lighthouse `id` in its own space (its foot at y = -1), in the world, now and a frame ago. */
  private planted(id: N, local: N) {
    const [at, was, lean] = [this.pages.read(id, AT), this.pages.read(id, WAS), this.pages.read(id, LEAN)];
    const r = this.pages.read(id, LOOK).z;
    const own = local.add(vec3(0, 1, 0)).mul(r); // it leans about its foot
    const down = vec3(0, r, 0);
    return { now: at.xyz.sub(down).add(leanBy(own, lean.xy)), then: was.xyz.sub(down).add(leanBy(own, lean.zw)), turn: (v: N) => leanBy(v, lean.xy) };
  }
  /** How bright its lamp is. */
  private burning(id: N): N {
    const look = this.pages.read(id, LOOK);
    return mix(0.25, 1, smoothstep(0.3, 1, look.x)).add(look.x.sub(1).max(0).mul(0.6)).add(look.y.mul(1.6)).mul(smoothstep(0.6, 1, this.pages.read(id, AT).w));
  }

  private makeTowers(n: number) {
    const { night, f } = this;
    const m = f.material;
    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    const id = attribute("aId", "float");
    const part = attribute("aPart", "float");
    const house = step(5.5, part);
    const [s1, s2, s3] = [seedOf(id, 1), seedOf(id, 2), seedOf(id, 3)];
    const tiny = smoothstep(17, 7, this.pages.read(id, LOOK).z.div(length(cameraPosition.sub(this.pages.read(id, AT).xyz)).mul(this.pixel)));
    const slim = s1.mul(0.3).add(0.85).mul(tiny.mul(0.45).add(1));
    const inHouse = positionGeometry.mul(step(this.data.nodes.length > 60 ? 0.9 : 0.5, s2)).add(vec3(0, step(this.data.nodes.length > 60 ? 0.9 : 0.5, s2).sub(1), 0)); // some have none
    const local = mix(positionGeometry.mul(vec3(slim, 1, slim)), inHouse, house);
    const spin = s3.mul(6.28);
    const round = (v: N): N => vec3(v.x.mul(cos(spin)).sub(v.z.mul(sin(spin))), v.y, v.z.mul(cos(spin)).add(v.x.mul(sin(spin))));
    const place = this.planted(id, round(local));
    mat.positionNode = place.now;
    if (f.temporal) mat.mrtNode = mrt({ velocity: motion(place.now, place.then) });
    const vq = varying(positionGeometry);
    const vn = varying(place.turn(round(attribute("normal", "vec3"))));
    const kind = varying(part);
    const tint = varying(this.pages.read(id, TINT).xyz);
    const seed = varying(vec4(s1, s2, s3, this.burning(id)));
    const foot = this.pages.read(id, AT);
    const shade = varying(this.ground(foot.xz).w);
    const level = varying(vec2(this.pages.read(id, LOOK).x, tiny));
    mat.colorNode = Fn(() => {
      const p = positionWorld;
      const look = normalize(cameraPosition.sub(p));
      const n0 = normalize(vn);
      const n1 = n0.mul(select(dot(n0, look).lessThan(0), -1, 1)).toVar();
      const is = (k: number): N => step(abs(kind.sub(k)), 0.4);
      const a = atan(vq.x, vq.z).div(6.28319);
      const stain = texture(this.noise, vec2(a.mul(2), vq.y.mul(0.55)).add(seed.x.mul(5)));
      const grit: N = m >= 2 ? texture(this.noise, vec2(a.mul(7), vq.y.mul(2.1)).add(seed.y.mul(3))) : stain;
      // Three ways to paint a tower: bands, a spiral, or the upper half.
      const y = vq.y.add(0.95).div(1.57);
      const bands = step(0.5, fract(y.mul(floor(seed.x.mul(2.99)).mul(0.5).add(2)).add(0.02)));
      const twist = step(0.5, fract(y.mul(1.7).add(a)));
      const upper = smoothstep(0.38, 0.385, y);
      const paint = select(seed.z.lessThan(0.5), bands, select(seed.z.lessThan(0.78), twist, upper)).max(level.y);
      const dye = tint.mul(level.y.mul(0.2).add(night ? 0.62 : 0.55));
      const lime = vec3(0.74, 0.72, 0.67);
      const rust = smoothstep(0.62, 0.8, stain.r).mul(smoothstep(0.9, 0.4, fract(y.mul(2)))).mul(0.35);
      const plaster = mix(mix(lime, dye, paint), vec3(0.2, 0.12, 0.07), rust).mul(grit.g.mul(0.3).add(0.82));
      // A door at the foot and small windows up the stair.
      const slot = (at: number, high: number, wide: number, tall: number): N => step(abs(fract(a.sub(at).add(0.5)).sub(0.5)), wide).mul(step(abs(vq.y.sub(high)), tall));
      const glass = slot(0.02, -0.45, 0.022, 0.05).add(slot(0.3, -0.12, 0.024, 0.045)).add(slot(0.62, 0.18, 0.026, 0.045)).add(slot(0.05, 0.4, 0.028, 0.04)).clamp(0, 1);
      const door = slot(0, -0.83, 0.045, 0.12);
      const stone = mix(vec3(0.075, 0.066, 0.06), vec3(0.2, 0.17, 0.145), grit.r);
      const metal = vec3(0.028, 0.03, 0.034);
      const roof = dye.mul(0.62);
      const wall = lime.mul(grit.b.mul(0.24).add(0.8));
      const tiles = vec3(0.13, 0.062, 0.042).mul(step(0.18, fract(vq.y.mul(24))).mul(0.4).add(0.7));
      const pane = step(abs(fract(vq.x.mul(6.5)).sub(0.5)), 0.2).mul(step(abs(vq.y.add(0.82)), 0.055)).mul(is(6));
      const base = stone.mul(is(0)).add(mix(mix(plaster, vec3(0.012, 0.014, 0.018), glass), vec3(0.07, 0.035, 0.02), door).mul(is(1))).add(metal.mul(is(2)))
        .add(vec3(0.03, 0.035, 0.04).mul(is(3))).add(roof.mul(is(5))).add(mix(wall, vec3(0.015, 0.017, 0.02), pane).mul(is(6))).add(tiles.mul(is(7)));
      if (m >= 2) n1.addAssign(grit.xyz.sub(0.5).mul(is(0).mul(0.9).add(0.12)));
      const hid = smoothstep(-1.05, -0.5, vq.y).mul(0.5).add(0.5); // darker where it stands on the ground
      const day = this.light(normalize(n1), shade.mul(this.under(p)), hid, p);
      const lit = base.mul(mix(day, vec3(dot(day, vec3(1 / 3))), 0.75)).toVar(); // paint keeps the legend's hue in warm light
      const shine = pow(dot(normalize(n1), normalize(this.sun.add(look))).max(0), 40).mul(is(2).add(is(3)).add(is(5).mul(0.5)));
      lit.addAssign(vec3(...this.tone.light).mul(shine).mul(shade).mul(0.35));
      // The lamp, behind its panes and their bars.
      const burn = seed.w;
      const bars: N = step(0.1, abs(fract(a.mul(10)).sub(0.5)).mul(2)).mul(is(3)).add(is(4));
      const up = normalize(vn).dot(look).abs();
      const lamp = tint.mul(burn).mul(night ? 3.4 : 1.25).mul(is(3).mul(pow(up, 1.5).mul(0.75).add(0.2)).add(is(4).mul(2)));
      lit.addAssign(lamp.mul(bars));
      if (night) lit.addAssign(vec3(1.3, 0.72, 0.28).mul(glass.mul(is(1)).add(pane)).mul(step(0.35, fract(seed.x.mul(7).add(floor(vq.y.mul(4)).mul(0.37)))).mul(0.8)));
      const dim = mix(0.5, 1, smoothstep(0.35, 0.95, level.x));
      return this.far(lit.mul(dim), p);
    })();
    const levels = [lighthouse(40, true), lighthouse(18, false), lighthouse(8, false, true)];
    this.towers = new Crowd(TOWERS.map((from, k) => ({ geometry: levels[k], from })).slice(m >= 2 ? 0 : 1), mat, n);
    this.scene.add(...this.towers.meshes);
    if (f.environment >= 1) this.makeShadows(n);
    this.makeLamps(n);
  }

  /** The long shadow each tower lays over the land and the water. */
  private makeShadows(n: number) {
    const strip = new THREE.PlaneGeometry(1, 2, 14, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = strip.index;
    geo.setAttribute("position", strip.attributes.position);
    geo.setAttribute("aId", ids(n));
    const id = attribute("aId", "float");
    const at = this.pages.read(id, AT);
    const r = this.pages.read(id, LOOK).z;
    const [x, y, z] = this.tone.sun;
    const flat = Math.hypot(x, z);
    const [dx, dz] = [-x / flat, -z / flat];
    const t = positionGeometry.x.add(0.5);
    const foot = this.ground(at.xz);
    const lift = at.y.sub(r).sub(foot.x.max(0)).max(0);
    const along = t.mul(r).mul((2.2 * flat) / y).add(lift.mul(flat / y));
    const wide = r.mul(mix(0.34, 0.2, t));
    const q = at.xz.add(vec2(dx, dz).mul(along)).add(vec2(-dz, dx).mul(positionGeometry.y.mul(wide)));
    const ground = this.ground(q);
    const p = vec3(q.x, ground.x.max(0).add(0.05), q.y);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    mat.positionNode = p.add(normalize(cameraPosition.sub(p)).mul(0.25 * this.big));
    if (this.f.temporal) mat.mrtNode = mrt({ velocity: motion(p) });
    const v = varying(vec4(t, positionGeometry.y, ground.w.mul(at.w), lift.div(r)));
    mat.colorNode = Fn(() => {
      const soft = v.x.mul(0.35).add(0.12).add(v.w.mul(0.15));
      const a = smoothstep(1, float(1).sub(soft.mul(2)).max(0), abs(v.y)).mul(smoothstep(1, 0.86, v.x)).mul(smoothstep(0, 0.02, v.x));
      return vec4(vec3(...this.tone.sky).mul(0.02), a.mul(v.z).mul(this.under(positionWorld)).mul(0.62));
    })();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    this.each.push(mesh);
    this.scene.add(mesh);
  }

  private makeLamps(n: number) {
    const { night, f } = this;
    const id = attribute("aId", "float");
    const lamp = this.planted(id, vec3(0, 0.83, 0));
    const r = this.pages.read(id, LOOK).z;
    const to = cameraPosition.sub(lamp.now);
    const burn = this.burning(id);
    const colour = () => varying(vec4(this.pages.read(id, TINT).xyz, burn));
    const add = (geo: THREE.InstancedBufferGeometry, mat: THREE.Material) => {
      geo.setAttribute("aId", ids(n));
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 5;
      this.each.push(mesh);
      this.scene.add(mesh);
    };
    const add2 = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide } as const;
    {
      // Glare: what the eye makes of a lamp; by day, just enough to find it.
      const side = normalize(cross(vec3(0, 1, 0), to));
      const up = normalize(cross(to, side));
      const size = max(r.mul(night ? 0.75 : 0.42), length(to).mul(this.pixel).mul(night ? 3.4 : 2.4));
      const mat = new THREE.MeshBasicNodeMaterial(add2);
      const off = side.mul(positionGeometry.x).add(up.mul(positionGeometry.y)).mul(size).add(normalize(to).mul(r.mul(0.3)));
      mat.positionNode = lamp.now.add(off);
      if (f.temporal) mat.mrtNode = mrt({ velocity: motion(lamp.now.add(off), lamp.then.add(off)) });
      const c = colour();
      mat.colorNode = Fn(() => {
        const q = uv().sub(0.5).mul(2);
        const d = length(q);
        const g = exp(d.mul(-6)).mul(1.1).add(exp(d.mul(d).mul(-60)).mul(1.6)).mul(smoothstep(1, 0.6, d));
        return vec4(mix(c.rgb, vec3(1), exp(d.mul(-22)).mul(0.5)).mul(g).mul(c.w).mul(night ? 1.5 : 0.55), 1);
      })();
      add(quads(n), mat);
    }
    if (!night || f.environment < 1) return;
    // The two arms of a turning beam, seen only by the air they light. One turn takes 14 seconds.
    const turn = this.u.time.mul(0.45).add(seedOf(id, 5).mul(6.28));
    const dir = vec3(sin(turn), -0.03, cos(turn));
    const side = normalize(cross(dir, to));
    const long = r.mul(this.pages.read(id, LOOK).x.sub(1).max(0).mul(7).add(9));
    const x = positionGeometry.x;
    const p = lamp.now.add(dir.mul(vec3(x, abs(x), x)).mul(long)).add(side.mul(positionGeometry.y).mul(abs(x).mul(long).mul(0.085).add(r.mul(0.09))));
    const mat = new THREE.MeshBasicNodeMaterial(add2);
    mat.positionNode = p;
    if (f.temporal) mat.mrtNode = mrt({ velocity: motion(p) });
    const all = n <= 40 ? 0.5 : 0;
    const c = colour();
    const v = varying(vec4(x, positionGeometry.y, this.pages.read(id, LOOK).x.sub(1).max(0).add(all).min(1), abs(dot(normalize(to), dir))));
    mat.colorNode = Fn(() => {
      const far = abs(v.x);
      const core = v.y.mul(v.y).oneMinus().max(0);
      const dust = texture(this.noise, positionWorld.xz.div(9 * this.big).add(this.u.time.mul(0.01))).r.mul(0.5).add(0.7);
      return vec4(c.rgb.mul(core.mul(core)).mul(exp(far.mul(-3.6))).mul(smoothstep(1, 0.5, far)).mul(v.w.mul(0.7).add(0.35)).mul(dust).mul(v.z).mul(c.w).mul(0.34), 1);
    })();
    const strip = new THREE.PlaneGeometry(2, 2, 16, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = strip.index;
    geo.setAttribute("position", strip.attributes.position);
    add(geo, mat);
  }

  private shone = new Float32Array(3 * GLOW * GLOW);
  /** Lamplight on the land and the water round each lighthouse, seen from above. */
  private shine() {
    const { pages, world, E } = this;
    const sum = this.shone.fill(0);
    const cell = (2 * E) / (GLOW - 1);
    for (let i = 0; i < this.state.shownNodes; i++) {
      const [x, z] = [cellOf(world.pos[3 * i], E, GLOW), cellOf(world.pos[3 * i + 2], E, GLOW)];
      const r = this.radius[i];
      const wide = Math.max(0.8, (2.1 * r) / cell);
      const [t, l] = [pages.slot(i, TINT), pages.slot(i, LOOK)];
      const power = 0.05 * Math.min(1, ((2.1 * r) / cell / wide) ** 2) * (0.25 + 0.75 * Math.min(1.6, pages.data[l]) + 1.5 * pages.data[l + 1]);
      const reach = Math.ceil(2.4 * wide);
      for (let b = Math.max(0, Math.round(z) - reach); b <= Math.min(GLOW - 1, Math.round(z) + reach); b++) for (let a = Math.max(0, Math.round(x) - reach); a <= Math.min(GLOW - 1, Math.round(x) + reach); a++) {
        const w = power * Math.exp(-((a - x) ** 2 + (b - z) ** 2) / (wide * wide));
        for (let c = 0; c < 3; c++) sum[3 * (b * GLOW + a) + c] += w * pages.data[t + c];
      }
    }
    const out = this.glowMap.image.data as unknown as Uint16Array;
    for (let k = 0; k < GLOW * GLOW; k++) for (let c = 0; c < 3; c++) out[4 * k + c] = THREE.DataUtils.toHalfFloat(Math.min(4, sum[3 * k + c]));
    this.glowMap.needsUpdate = true;
  }

  // --- Routes and boats ---

  private makeWays() {
    const { f, big, night } = this;
    const points = this.own(new THREE.DataTexture(new Float32Array(4 * WAY_POINTS * ROWS), WAY_POINTS, ROWS, THREE.RGBAFormat, THREE.FloatType));
    points.needsUpdate = true;
    const roads = new THREE.InstancedBufferAttribute(new Float32Array(4 * ROWS), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    const road = attribute("aRoad", "vec4"); // its two pages, its length, its number
    /** The place on the route, and whether that's at sea. */
    const way = (t: N): N => {
      const k = t.clamp(0, 1).mul(WAY_POINTS - 1.001);
      const read = (o: number): N => textureLoad(points, ivec2(floor(k).add(o).toInt(), road.w.toInt()));
      return mix(read(0), read(1), fract(k));
    };
    const fleet = f.decoration >= 4 ? [0, 0.25, 0.5, 0.75] : f.decoration >= 2 ? [0, 0.5] : [0];
    const boatAt = (k: number): N => fract(this.u.time.mul(1.5 * big).div(road.z).add(road.w.mul(0.618)).add(k));
    const tints = () => [varying(this.pages.read(road.x, TINT).xyz), varying(this.pages.read(road.y, TINT).xyz)];
    const meshes: THREE.Mesh[] = [];
    const add = (from: THREE.BufferGeometry, mat: THREE.Material, order: number) => {
      const g = new THREE.InstancedBufferGeometry();
      g.index = from.index;
      for (const [name, a] of Object.entries(from.attributes)) g.setAttribute(name, a);
      g.setAttribute("aRoad", roads);
      g.instanceCount = 0;
      const mesh = new THREE.Mesh(g, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      meshes.push(mesh);
      this.scene.add(mesh);
    };
    {
      const t = positionGeometry.x.add(0.5);
      const here = way(t);
      const dir = way(t.add(0.012)).xz.sub(way(t.sub(0.012)).xz).add(vec2(1e-5, 0));
      const side = normalize(vec2(dir.y.negate(), dir.x));
      const d = length(cameraPosition.sub(here.xyz));
      const wide = max(float(1.1 * big), d.mul(this.pixel).mul(4));
      const p = vec3(here.x, here.y.add(0.06), here.z).add(vec3(side.x, 0, side.y).mul(positionGeometry.y).mul(wide));
      const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false });
      mat.positionNode = p.add(normalize(cameraPosition.sub(p)).mul(d.mul(0.012).add(0.3 * big)));
      if (f.temporal) mat.mrtNode = mrt({ velocity: motion(p) });
      const v = varying(vec4(t, positionGeometry.y.mul(wide), here.w, d.mul(this.pixel)));
      const v2 = varying(vec4(road.z, boatAt(0), 0, min(this.pages.read(road.x, AT).w, this.pages.read(road.y, AT).w)));
      const [ta, tb] = tints();
      mat.colorNode = Fn(() => {
        const s = abs(v.y);
        const thin = max(float(0.09 * big), v.w.mul(1.15));
        const dash = v.x.mul(v2.x).div(1.5 * big);
        // At sea a chain of light, on land a trodden path with lamps along it.
        const step_ = mix(smoothstep(0.62, 0.5, abs(fract(dash).sub(0.5)).mul(2)), 1, smoothstep(0.05, 0.3, v.w).mul(0.7).add(v.z.mul(0.3)));
        const line = smoothstep(thin.mul(1.25), thin.mul(0.55), s).mul(step_);
        const halo = exp(s.div(thin).mul(-0.9)).mul(0.25);
        const tint = mix(ta, tb, smoothstep(0.47, 0.53, v.x));
        // Behind each boat its wake opens and fades.
        const lace = this.loose(positionWorld.xz, 7 * big).r.mul(0.6).add(this.loose(positionWorld.xz, 2.3 * big).g.mul(0.4));
        const wakeOf = (at: N): N => {
          const back = at.sub(v.x).mul(v2.x).div(big);
          const arm = back.mul(0.13).add(0.1);
          const foam = exp(abs(s.div(big).sub(arm)).mul(-15)).add(smoothstep(arm, arm.mul(0.3), s.div(big)).mul(0.4));
          return foam.mul(smoothstep(0, 0.25, back)).mul(exp(back.mul(-0.2))).mul(smoothstep(0.35, 0.65, lace.add(exp(back.mul(-0.6)).mul(0.4))));
        };
        const wake = fleet.reduce((sum: N, k) => sum.add(wakeOf(fract(v2.y.add(k)))), float(0)).mul(v.z).clamp(0, 1);
        const white = vec3(0.85, 0.9, 0.93).mul(vec3(...this.tone.light).mul(0.6).add(vec3(...this.tone.sky))).mul(night ? 1 : 0.42);
        const glow = tint.mul(night ? 1.25 : 0.95);
        const ends = smoothstep(0, 0.012, v.x).mul(smoothstep(1, 0.988, v.x)).mul(v2.w);
        const a = line.mul(night ? 0.85 : 0.92).add(halo.mul(night ? 0.5 : 0.25));
        const foam = wake.mul(0.8).mul(line.oneMinus());
        return vec4(glow.mul(a).add(white.mul(foam)).div(a.add(foam).max(1e-4)), a.add(foam).min(1).mul(ends));
      })();
      add(new THREE.PlaneGeometry(1, 2, WAY_POINTS * 2 - 1, 1), mat, 2);
    }
    if (f.decoration < 0.3) return void (this.ways = { points, roads, meshes, main: null, shown: -1 });
    for (const k of fleet) {
      const t = boatAt(k);
      const here = way(t);
      const dir = normalize(way(t.add(0.01)).xz.sub(way(t.sub(0.01)).xz).add(vec2(1e-5, 0)));
      const roll = sin(this.u.time.mul(1.7).add(road.w)).mul(0.09);
      const size = min(here.w, min(way(t.add(0.02)).w, way(t.sub(0.02)).w)).mul(smoothstep(0.01, 0.05, t)).mul(smoothstep(0.99, 0.95, t)).mul(1.05 * big);
      const q = positionGeometry;
      const x = q.x.add(q.y.mul(roll.add(0.12))); // heeling to the wind
      const turned = (v: N): N => vec3(dir.y.mul(v.x).add(dir.x.mul(v.z)), v.y, dir.x.negate().mul(v.x).add(dir.y.mul(v.z)));
      const p = vec3(here.x, sin(this.u.time.mul(1.3).add(road.w.mul(3))).mul(0.03).add(0.02), here.z).add(turned(vec3(x, q.y, q.z)).mul(size));
      const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
      mat.positionNode = p;
      if (f.temporal) mat.mrtNode = mrt({ velocity: motion(p) });
      const [vn, kind, vq] = [varying(turned(attribute("normal", "vec3"))), varying(attribute("aPart", "float")), varying(q)];
      const [ta] = tints();
      mat.colorNode = Fn(() => {
        const look = normalize(cameraPosition.sub(positionWorld));
        const n0 = normalize(vn);
        const n1 = n0.mul(select(dot(n0, look).lessThan(0), -1, 1));
        const sail = step(1.5, kind);
        const hull = mix(ta.mul(0.5), vec3(0.6, 0.57, 0.5), step(0.13, vq.y));
        const base = mix(mix(hull, vec3(0.12, 0.07, 0.035), step(0.5, kind)), vec3(0.78, 0.75, 0.68), sail);
        const through = pow(dot(look.negate(), this.sun).max(0), 2).mul(sail).mul(0.5);
        const c = base.mul(this.light(n1, this.under(positionWorld), float(1), positionWorld).add(vec3(...this.tone.light).mul(through)));
        const lantern = exp(length(vq.sub(vec3(0, 0.34, -0.36))).mul(-11)).mul(night ? 2.2 : 0);
        return this.far(c.add(vec3(1, 0.62, 0.24).mul(lantern)), positionWorld);
      })();
      add(boat(), mat, 0);
    }
    this.ways = { points, roads, meshes, main: null, shown: -1 };
  }

  /** Finds the routes from the page in focus to its neighbours. */
  private lay() {
    const { ways, state, data, E, land } = this;
    const main = state.hover ?? state.selected;
    if (!ways || (main === ways.main && state.shownNodes === ways.shown)) return;
    ways.main = main;
    ways.shown = state.shownNodes;
    const to = main === null ? [] : data.neighbours[main].filter((j) => j < state.shownNodes && j !== main).slice(0, ROWS);
    if (main !== null && to.length) {
      const h = this.whole.map((v, k) => {
        const [x, z] = [((k % RISE) * (land.size - 1)) / (RISE - 1), (Math.floor(k / RISE) * (land.size - 1)) / (RISE - 1)];
        return v ? heightAt(land.height, land.size, x, z) * this.risen[k] : 0;
      });
      const { home } = this.world;
      const spot = (i: number): [number, number] => [cellOf(home[3 * i], E, RISE), cellOf(home[3 * i + 2], E, RISE)];
      const out = ways.points.image.data as unknown as Float32Array;
      routes(h, RISE, SEA, spot(main), to.map(spot)).forEach((way, row) => {
        let long = 0;
        for (let k = 0; k < WAY_POINTS; k++) {
          const [x, z] = [(way[2 * k] / (RISE - 1)) * 2 * E - E, (way[2 * k + 1] / (RISE - 1)) * 2 * E - E];
          const y = (heightAt(land.height, land.size, cellOf(x, E, land.size), cellOf(z, E, land.size)) * heightAt(this.risen, RISE, way[2 * k], way[2 * k + 1]) - SEA) * this.peak;
          const o = 4 * (row * WAY_POINTS + k);
          if (k) long += Math.hypot(x - out[o - 4], z - out[o - 2]);
          out.set([x, Math.max(0, y), z, y < -0.15 ? 1 : 0], o);
        }
        (ways.roads.array as Float32Array).set([main, to[row], Math.max(1, long), row], 4 * row);
      });
      ways.points.needsUpdate = true;
      ways.roads.needsUpdate = true;
    }
    for (const m of ways.meshes) {
      (m.geometry as THREE.InstancedBufferGeometry).instanceCount = to.length;
      m.visible = to.length > 0;
    }
  }

  // --- Changes ---

  protected paint() {
    const { ctx, state, data, pages } = this;
    if (!this.ways) return;
    const c = nodeColours(ctx.tokens, data, state.colourMode === "group");
    for (let i = 0; i < data.nodes.length; i++) {
      const peak = Math.max(c[3 * i], c[3 * i + 1], c[3 * i + 2], 1e-3); // paint and glass; how bright it is comes from the light
      pages.data.set([c[3 * i] / peak, c[3 * i + 1] / peak, c[3 * i + 2] / peak, 1], pages.slot(i, TINT));
    }
    this.lay();
    this.lit = true;
  }

  protected cut(nodes: number) {
    for (const m of this.each) (m.geometry as THREE.InstancedBufferGeometry).instanceCount = nodes;
    const all = nodes === this.data.nodes.length;
    const now = all ? null : this.rule.at(nodes);
    this.rising = now ? now.map((v, k) => (this.whole[k] > 1e-4 ? v / this.whole[k] : 1)) : new Float32Array(RISE * RISE).fill(1);
    if (this.state.reducedMotion || !this.time) {
      this.risen.set(this.rising);
      this.rising = null;
      this.stand();
    }
  }

  protected tick(dt: number) {
    const { camera } = this;
    if (this.rising && dt > 0) {
      const k = 1 - Math.exp(-2.6 * dt);
      let left = 0;
      for (let q = 0; q < this.risen.length; q++) {
        const by = this.rising[q] - this.risen[q];
        this.risen[q] += by * k;
        left = Math.max(left, Math.abs(by));
      }
      if (left < 0.002) {
        this.risen.set(this.rising);
        this.rising = null;
      }
      if (left > 0) this.stand();
      if (!this.rising) {
        this.ways.shown = -1; // the ground under the routes has changed
        this.lay();
      }
    }
    this.towers.sort(this, this.height.value);
    this.groveNear();
    if (this.night && (this.lit || !this.world.settled) && this.u.frame.value % 4 === 0) {
      this.shine();
      this.lit = false;
    }
    this.pixel.value = this.rig.tall / Math.max(1, this.height.value);
    this.eye.value.copy(camera.position);
    camera.getWorldDirection(this.ahead.value);
    this.toWorld.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
  }
}

// --- Shapes ---

const marked = (out: THREE.BufferGeometry, part: number) => {

  out.deleteAttribute("uv");
  out.setAttribute("aPart", new THREE.BufferAttribute(new Float32Array(out.attributes.position.count).fill(part), 1));
  return out;
};
const lathe = (points: [number, number][], round: number) => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), round);

/** A lighthouse from its rock (y below -1) to the ball on its roof. Parts: 0 rock, 1 tower, 2 metal, 3 panes, 4 lens,
 *  5 roof, 6 the keeper's house, 7 its roof. */
function lighthouse(round: number, fine: boolean, plain = false) {
  const tower: [number, number][] = [[0.37, -1.02], [0.37, -0.95], [0.335, -0.94]];
  for (let k = 0; k <= (plain ? 1 : 10); k++) {
    const t = k / (plain ? 1 : 10);
    tower.push([0.315 - 0.135 * t ** 0.8, -0.94 + 1.52 * t]);
  }
  const parts = [
    marked(lathe([[0.6, -2.1], [0.55, -1.5], [0.5, -1.1], [0.43, -1.01], [0, -0.985]], round), 0),
    marked(lathe(tower, round), 1),
    marked(lathe([[0.18, 0.55], [0.29, 0.62], [0.31, 0.63], [0.31, 0.67], [0, 0.67]], round), 2),
    marked(lathe([[0.155, 0.67], [0.155, 0.99]], round), 3),
    marked(lathe([[0.2, 0.975], [0.205, 1], [0.17, 1.09], [0.09, 1.16], [0.03, 1.19], [0.035, 1.22], [0, 1.26]], round), 5),
  ];
  if (!plain) {
    parts.push(marked(new THREE.SphereGeometry(0.075, 12, 8).scale(1, 1.4, 1).translate(0, 0.83, 0), 4));
    const wall = new THREE.BoxGeometry(0.62, 0.9, 0.34).translate(0.62, -1.12, 0.1);
    const gable = gableRoof(0.7, 0.44, 0.2).translate(0.62, -0.68, 0.1);
    parts.push(marked(wall, 6), marked(gable, 7));
  }
  if (fine) {
    for (const y of [0.74, 0.82]) parts.push(marked(new THREE.TorusGeometry(0.3, 0.0065, 5, 48).rotateX(Math.PI / 2).translate(0, y, 0), 2));
    for (let k = 0; k < 16; k++) parts.push(marked(new THREE.CylinderGeometry(0.005, 0.005, 0.16, 4).translate(0.3 * Math.cos((k * Math.PI) / 8), 0.74, 0.3 * Math.sin((k * Math.PI) / 8)), 2));
    for (let k = 0; k < 10; k++) parts.push(marked(new THREE.BoxGeometry(0.012, 0.32, 0.012).translate(0.157 * Math.sin((k * Math.PI) / 5), 0.83, 0.157 * Math.cos((k * Math.PI) / 5)), 2));
    parts.push(marked(new THREE.CylinderGeometry(0.004, 0.004, 0.2, 4).translate(0, 1.34, 0), 2));
  }
  return mergeGeometries(parts)!;
}

/** Two slopes and two ends over a house, its ridge along x. */
function gableRoof(long: number, wide: number, tall: number) {
  const [x, z] = [long / 2, wide / 2];
  const [a, b, c, d, e, f] = [[-x, 0, z], [x, 0, z], [x, tall, 0], [-x, tall, 0], [-x, 0, -z], [x, 0, -z]];
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([a, b, c, a, c, d, f, e, d, f, d, c, a, d, e, b, f, c].flat(), 3));
  g.setIndex(Array.from({ length: 18 }, (_, k) => k));
  g.computeVertexNormals();
  return g;
}

/** A conifer of height 1 and radius 1: skirts of ragged branches, each a bit smaller. */
function conifer(skirts: number, round: number) {
  const [p, n]: [number[], number[]] = [[], []];
  for (let k = 0; k < skirts; k++) {
    const low = 0.12 + (0.74 * k) / skirts;
    const high = Math.min(1, low + 1.25 / skirts + 0.08);
    const wide = 1.05 * (1 - k / skirts) ** 0.85 + 0.08;
    for (let i = 0; i < round; i++) {
      const at = (j: number, r: number, y: number) => {
        const a = (2 * Math.PI * (j + 0.35 * k)) / round;
        return [r * Math.sin(a), y, r * Math.cos(a)];
      };
      const long = (j: number) => wide * (0.78 + 0.32 * Math.abs(Math.sin(12.9 * (j % round) + 4.1 * k)));
      const mid = i + 0.5;
      for (const [a, b] of [[i, mid], [mid, i + 1]]) {
        const tip = (j: number) => (j === mid ? at(j, long(i), low - 0.05) : at(j, wide * 0.5, low + 0.05));
        p.push(...at(mid, 0, high), ...tip(a), ...tip(b));
        for (const j of [mid, a, b]) {
          const [x, , z] = at(j, 1, 0);
          n.push(0.75 * x, 0.66, 0.75 * z);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(n, 3));
  return g;
}

/** A small sailing boat, bow to +z, about 1 long. Parts: 0 hull, 1 mast, 2 sails. */
function boat() {
  const [p, index]: [number[], number[]] = [[], []];
  const ribs = 9;
  for (let k = 0; k <= ribs; k++) {
    const t = k / ribs;
    const wide = 0.17 * Math.min(1, 2.6 * (1 - t)) ** 0.7 * (0.72 + 0.28 * Math.min(1, 3 * t));
    const deck = 0.15 + 0.07 * (2 * t - 0.9) ** 2;
    for (const [x, y] of [[-1, deck], [-0.72, 0.02], [0, -0.07], [0.72, 0.02], [1, deck], [0, deck - 0.03]]) p.push(x * wide, y, t - 0.5);
  }
  for (let k = 0; k < ribs; k++) for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0]]) {
    const o = 6 * k;
    index.push(o + a, o + b, o + 6 + a, o + b, o + 6 + b, o + 6 + a);
  }
  index.push(0, 5, 1, 1, 5, 2, 2, 5, 3, 3, 5, 4);
  const hull = new THREE.BufferGeometry();
  hull.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  hull.setIndex(index);
  const sail = (corners: V3[]) => {
    // A little belly, so that it catches the light unevenly.
    const g = new THREE.BufferGeometry();
    const at = (u: number, v: number): V3 => [0, 1, 2].map((a) => corners[0][a] + (corners[1][a] - corners[0][a]) * u + (corners[2][a] - corners[0][a]) * v + (a ? 0 : 0.5 * u * v + 0.22 * (1 - u - v) * (u + v))) as V3;
    const q: number[] = [];
    const s = 5;
    for (let i = 0; i < s; i++) for (let j = 0; j < s - i; j++) {
      q.push(...at(i / s, j / s), ...at((i + 1) / s, j / s), ...at(i / s, (j + 1) / s));
      if (j < s - i - 1) q.push(...at((i + 1) / s, j / s), ...at((i + 1) / s, (j + 1) / s), ...at(i / s, (j + 1) / s));
    }
    g.setAttribute("position", new THREE.Float32BufferAttribute(q, 3));
    g.computeVertexNormals();
    return g;
  };
  const parts = [
    marked(hull.toNonIndexed(), 0), marked(new THREE.CylinderGeometry(0.01, 0.014, 1.15, 5).translate(0, 0.68, 0.06).toNonIndexed(), 1),
    marked(sail([[0, 0.27, 0.03], [0, 0.27, -0.44], [0, 1.2, 0.05]]), 2), marked(sail([[0, 0.24, 0.47], [0, 0.26, 0.1], [0, 1.02, 0.08]]), 2),
  ];
  for (const g of parts.slice(0, 1)) g.computeVertexNormals();
  return mergeGeometries(parts)!;
}
