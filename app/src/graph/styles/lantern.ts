// Lantern festival: every page is a paper sky lantern over a mountain lake. Height = created date (the oldest have
// risen highest), size = links, the paper's dye = cluster or group; links are silk cords tied at the hoops.
// Dark is night, lit by the flames; light is golden hour, lit by a low sun. Written from the photographs listed in
// docs/research/graph-realism.md.
import * as THREE from "three/webgpu";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { AT, LEAN, leanBy, LOOK, motion, seedOf, TINT, TSL, WAS, type N } from "../nodes";
import { CORD_POINTS, separate, type Feel } from "../physics";
import { rng } from "../points";
import type { View } from "../rig";
import { StageStyle } from "../stage";
import { noiseTexture, paperTexture } from "../textures";
import { nodeColours } from "../tokens";

const {
  Fn, If, Loop, abs, attribute, cameraPosition, cos, cross, dot, exp, float, floor, fract, hash, instancedArray,
  instanceIndex, interleavedGradientNoise, ivec2, length, max, min, mix, mrt, normalize, positionGeometry,
  positionWorld, pow, rtt, screenCoordinate, select, sin, smoothstep, sqrt, step, texture, textureLoad, uniform,
  uniformArray, uv, varying, vec2, vec3, vec4,
} = TSL;
type V3 = [number, number, number];
const WARM = [1, 0.56, 0.2] as const; // candle-lit paper; the flame itself is far brighter
const SLACK = 1.1;
const GLOW = 64; // the light map over the lake, texels a side
const RIPPLES = 256;
const DROPS = 8;
const SHELLS = [[84, 44, 70], [36, 20, 20], [16, 10, 0]] as const; // round, up, from this radius in px

/** Gusts that cross the lake, the same air for every lantern near each other. */
const wind: Feel["field"] = (x, y, z, t, out) => {
  const g = 0.55 + 0.45 * Math.sin(0.23 * t + 0.008 * x) * Math.sin(0.11 * t - 0.006 * z + 1.3);
  const lift = 0.6 + 0.4 * Math.min(1, y / 60);
  out[0] = lift * (5.5 * g + 1.6 * Math.sin(0.7 * t + 0.03 * z + 0.02 * y) - 3);
  out[1] = 0.9 * Math.sin(0.5 * t + 0.021 * x + 0.017 * z);
  out[2] = lift * (2.4 * g * Math.sin(0.17 * t) + 1.3 * Math.cos(0.6 * t + 0.027 * x));
};
const FEEL: Feel = {
  homeHz: 0.16, homeDamping: 0.42, linkHz: 0.35, drag: 0.5, gap: 1, most: 260, floor: 1,
  tilt: { hz: 0.42, damping: 0.22, lean: 0.03 }, cord: { slack: SLACK, gravity: 9, drag: 1.4 }, field: wind,
};

export class LanternStyle extends StageStyle {
  private extent = 60;
  private top = 40;
  private shore = 500;
  private big = 1;
  private noise!: THREE.Texture;
  private shells!: Crowd;
  private hoops!: Crowd;
  private flames!: THREE.Mesh;
  private mirrored: THREE.Mesh[] = [];
  private cordMesh!: THREE.Mesh;
  private cordSlot!: THREE.InstancedBufferAttribute;
  private cordHot!: THREE.InstancedBufferAttribute;
  private cordTexture: THREE.DataTexture | null = null;
  private cordsAt = -1;
  private mirror = new THREE.PerspectiveCamera();
  private mirrorVP = uniform(new THREE.Matrix4());
  private mirrorTarget!: THREE.RenderTarget;
  private glowMap!: THREE.DataTexture;
  private glowSum = new Float32Array(GLOW * GLOW * 3);
  private glowIn = 0;
  private ripple: { a: THREE.RenderTarget; b: THREE.RenderTarget; quad: THREE.QuadMesh; from: N; seen: N; drops: THREE.Vector4[]; list: N } | null = null;
  private motes: { step: THREE.ComputeNode; mesh: THREE.Mesh } | null = null;
  private toWorld = uniform(new THREE.Matrix4());
  private ahead = uniform(new THREE.Vector3());
  private sun = new THREE.Vector3();

  // --- The scene ---

  protected async build() {
    const { data, night } = this;
    const n = data.nodes.length;
    const flat = await this.ctx.layout(2);
    const box = new THREE.Box3().setFromArray(flat);
    const mid = box.getCenter(new THREE.Vector3());
    this.extent = Math.max(26, box.getSize(new THREE.Vector3()).length() / 2);
    this.big = THREE.MathUtils.clamp(this.extent / 130, 0.8, 2.6);
    this.top = Math.max(24, this.extent * (n > 150 ? 0.62 : 0.8));
    const radius = Float32Array.from(data.nodes, (p) => (3.1 + 1.15 * Math.sqrt(p.links_in)) * this.big);
    const home = new Float32Array(3 * n);
    const r = rng(17);
    for (let i = 0; i < n; i++) {
      const scatter = n > 3 ? 0.07 * (r.u() - 0.5) : 0; // pages made on one day don't hang on one shelf
      home.set([flat[3 * i] - mid.x, 7 * this.big + radius[i] + Math.max(0, 1 - data.age[i] + scatter) * this.top, flat[3 * i + 1] - mid.y], 3 * i);
    }
    separate(home, radius, 1.2, [1, 0, 1]);
    this.makeWorld({
      home, radius, pairs: data.pairs, mass: Float32Array.from(radius, (v) => Math.sqrt(v / (3.1 * this.big))), tie: Float32Array.from(radius, (v) => v * 1.02),
    }, FEEL);
    this.shore = this.extent * 3.6 + 220;
    this.camera.far = this.shore * 7;
    this.camera.near = this.shore * 0.0015;
    this.sun.set(-0.62, 0.1, -0.78).normalize();
    if (!night) this.beam = this.sun;
    this.glow = night ? { strength: 0.42, radius: 0.62, threshold: 1.7 } : { strength: 0.2, radius: 0.6, threshold: 2.4 };
    this.rig.floor = 1.5;
    this.noise = this.own(noiseTexture());

    this.glowMap = this.own(new THREE.DataTexture(new Uint16Array(GLOW * GLOW * 4), GLOW, GLOW, THREE.RGBAFormat, THREE.HalfFloatType));
    this.glowMap.magFilter = this.glowMap.minFilter = THREE.LinearFilter;
    this.makeSky();
    this.makeLand();
    this.makeLanterns(n);
    if (this.f.environment >= 3) this.makeRipples();
    this.makeWater();
    this.makeCords();
    this.makeMotes();
  }

  protected homeView(): View {
    // From low over the water, so the lanterns hang in the sky and the lake mirrors them.
    let v = this.fit(0.35, 1.68, 0.8);
    for (let k = 0; k < 4; k++) {
      const under = (3 + 0.012 * v.dist - v.target[1]) / v.dist;
      if (under <= Math.cos(v.phi)) break;
      v = this.fit(0.35, Math.acos(Math.min(1, under)), 0.8);
    }
    const dist = Math.max(v.dist * 1.1, 11 * Math.max(...this.radius.subarray(0, 40))); // one lantern alone still has a lake and a sky round it
    const lower = 0.05 * dist; // room at the bottom for the lake
    return { ...v, target: [v.target[0], Math.max(3, v.target[1] - lower), v.target[2]], dist };
  }
  protected openingView(): View {
    const h = this.homeView();
    return { ...h, target: [h.target[0], h.target[1] * 0.55, h.target[2]], dist: h.dist * 1.35, theta: h.theta - 0.42, phi: 1.53 };
  }
  protected viewOf(i: number): View {
    const v = this.rig.view;
    const dist = this.radius[i] * 7.5 + 6;
    return { target: this.at(i), dist, theta: this.clearSide(i, v.theta, 1.6, dist), phi: 1.6 };
  }
  protected birthplace(i: number): V3 {
    const h = this.at(i);
    this.drop(h[0], h[2], this.radius[i] * 1.2, 1);
    return [h[0], this.radius[i], h[2]];
  }
  protected pulseAt(from: THREE.Vector3, along: THREE.Vector3): V3 {
    const d = along.y < -0.02 ? Math.min(this.rig.dist * 1.6, -from.y / along.y) : this.rig.dist;
    return from.clone().addScaledVector(along, d).toArray() as V3;
  }
  protected pulsed(at: V3) {
    this.drop(at[0], at[2], this.extent * 0.05 + 3, 2.5);
  }

  // --- Sky ---

  /** What's seen in a direction: the sky, and the colour that distance fades towards. */
  private sky(dir: N, stars = false): N {
    const up = dir.y.max(0);
    const cloudAt = (s: number, move: number) => texture(this.noise, dir.xz.div(up.add(0.16)).mul(s).add(this.u.time.mul(move))).level(0);
    if (this.night) {
      const base = mix(vec3(0.014, 0.027, 0.058), vec3(0.0022, 0.0046, 0.0145), pow(up, 0.45)).add(vec3(0.02, 0.012, 0.006).mul(exp(up.mul(-14))));
      const cloud = smoothstep(0.42, 0.85, cloudAt(0.11, 0.0006).r.mul(0.65).add(cloudAt(0.31, 0.001).g.mul(0.35))).mul(smoothstep(0.02, 0.3, up));
      let c: N = base.add(vec3(0.007, 0.0095, 0.017).mul(cloud));
      if (stars) c = c.add(this.stars(dir).mul(cloud.mul(0.85).oneMinus()).mul(smoothstep(0.02, 0.35, up)));
      return c;
    }
    const toSun = dot(dir, vec3(...(this.sun.toArray() as V3))).max(0);
    const base = mix(vec3(0.5, 0.26, 0.15), vec3(0.03, 0.075, 0.185), pow(up, 0.34));
    const glow = vec3(1, 0.55, 0.22).mul(pow(toSun, 11).mul(0.55)).add(vec3(1, 0.7, 0.36).mul(pow(toSun, 160).mul(1.7)));
    // Long banks of cloud: bright along the edge that faces the sun, grey-violet where they're thick.
    const bank = (o: N) => {
      const at = dir.xz.div(up.add(0.16)).add(o);
      return (texture(this.noise, at.mul(vec2(0.05, 0.13)).add(this.u.time.mul(0.0004))).level(0)).b.mul(0.62).add((texture(this.noise, at.mul(vec2(0.21, 0.4)).add(this.u.time.mul(0.0008))).level(0)).r.mul(0.38));
    };
    const deep = bank(vec2(0, 0)).toVar();
    const cover = smoothstep(0.47, 0.66, deep).mul(smoothstep(0.02, 0.16, up));
    const edge = deep.sub(bank(vec2(this.sun.x, this.sun.z).mul(0.55))).mul(5).add(0.45).clamp(0, 1);
    const lit = mix(vec3(0.15, 0.115, 0.165), mix(vec3(0.62, 0.27, 0.19), vec3(1.7, 0.86, 0.4), pow(toSun, 3)), edge);
    let c: N = mix(base.add(glow), lit, cover.mul(0.8));
    if (stars) c = c.add(vec3(1, 0.74, 0.4).mul(smoothstep(0.99993, 0.99997, toSun)).mul(45).mul(cover.oneMinus()));
    return c;
  }

  private stars(dir: N): N {
    const sum = vec3(0).toVar();
    for (const [cells, share, power] of [[34, 0.4, 0.8], [120, 0.3, 0.11]]) {
      const q = dir.mul(cells);
      const cell = floor(q);
      const h = fract(sin(vec3(cell.dot(vec3(12.9, 78.2, 37.7)), cell.dot(vec3(39.3, 11.1, 83.1)), cell.dot(vec3(73.1, 52.2, 9.1)))).mul(43758.5));
      const at = normalize(cell.add(h.mul(0.6).add(0.2)));
      const off = length(at.sub(dir)).mul(1050);
      const mag = pow(h.x, 14).mul(9).add(0.12).mul(step(h.y, share));
      sum.addAssign(mix(vec3(0.75, 0.85, 1), vec3(1, 0.86, 0.7), h.z).mul(exp(off.mul(off).mul(-1.2))).mul(mag).mul(power));
    }
    return sum;
  }

  private makeSky() {
    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
    mat.colorNode = Fn(() => this.sky(normalize(positionWorld.sub(cameraPosition)), this.f.environment > 0))();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(this.shore * 4.6, 32, 24), mat);
    dome.layers.enable(1);
    dome.renderOrder = -10;
    dome.frustumCulled = false;
    this.scene.add(dome);
  }

  // --- Hills ---

  private makeLand() {
    const { shore, night } = this;
    const [round, deep] = this.f.environment >= 2 ? [640, 54] : this.f.environment ? [420, 36] : [260, 22];
    const r = rng(5);
    const waves = Array.from({ length: 22 }, (_, k) => ({ f: Math.round(2 + k * 1.9 + r.u() * 3), p: r.u() * 6.28, q: 2 + r.u() * 9, a: 1 / (1.6 + k) }));
    const rough = (a: number, d: number, from: number) => {
      let [sum, all] = [0, 0];
      for (let k = from; k < waves.length; k++) {
        const w = waves[k];
        sum += w.a * (1 - Math.abs(Math.sin(0.5 * w.f * a + w.p + w.q * d * 0.35)) * 1.6);
        all += w.a;
      }
      return sum / all;
    };
    const p: number[] = [];
    for (let j = 0; j <= deep; j++) for (let i = 0; i <= round; i++) {
      const a = (2 * Math.PI * (i % round)) / round;
      const t = j / deep;
      const edge = shore * (1 + 0.1 * rough(a, 0, 0));
      const d = edge * (1 + 2.1 * t * t + 0.06 * t);
      const far = d / edge - 1;
      const hill = (at: number, wide: number, tall: number, seed: number) =>
        tall * Math.exp(-(((far - at) / wide) ** 2)) * Math.max(0.12, 0.62 + 0.75 * rough(a + seed, seed, 0));
      const tree = 0.0055 * (r.u() - 0.3) * Math.min(1, far * 14);
      const y = shore * (hill(0.16, 0.12, 0.032, 0) + hill(0.62, 0.27, 0.1, 2.1) + hill(1.6, 0.6, 0.235, 4.4) + tree) * Math.min(1, far * 9) - 0.6 * (1 - Math.min(1, far * 40));
      p.push(d * Math.sin(a), y, d * Math.cos(a));
    }
    const index: number[] = [];
    const w = round + 1;
    for (let j = 0; j < deep; j++) for (let i = 0; i < round; i++) {
      const k = j * w + i;
      index.push(k, k + 1, k + w, k + 1, k + w + 1, k + w);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    geo.setIndex(index);
    geo.computeVertexNormals();
    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    mat.colorNode = Fn(() => {
      const at = positionWorld;
      at.y.lessThan(0).discard();
      const n = normalize(varying(attribute("normal", "vec3"))).toVar();
      const leaf = (texture(this.noise, at.xz.div(shore).mul(9))).r.mul(0.5).add((texture(this.noise, at.xz.add(at.y).div(shore).mul(41))).g.mul(0.5));
      n.addAssign(vec3(leaf.sub(0.5).mul(1.1), 0, leaf.sub(0.5).mul(-0.8)));
      const sun = vec3(...(this.sun.toArray() as V3));
      const face = dot(normalize(n), night ? normalize(vec3(0.5, 0.7, 0.35)) : sun).max(0);
      const wood = mix(vec3(0.018, 0.03, 0.016), vec3(0.06, 0.066, 0.034), leaf);
      const lit = night ? wood.mul(vec3(0.05, 0.075, 0.13).mul(face).add(vec3(0.02, 0.028, 0.045))) : wood.mul(vec3(3.4, 2, 1.05).mul(face).add(vec3(0.42, 0.45, 0.58)));
      const d = length(at.sub(cameraPosition));
      const dir = at.sub(cameraPosition).div(d);
      const haze = this.sky(normalize(vec3(dir.x, 0.035, dir.z))).mul(night ? 0.8 : 0.85);
      return mix(haze, lit, exp(d.div(shore).mul(night ? -0.42 : -0.24)));
    })();
    const land = new THREE.Mesh(geo, mat);
    land.layers.enable(1);
    land.frustumCulled = false;
    this.scene.add(land);
    if (night) this.makeVillages(rough);
  }

  /** Lamps along the far shore, in a few villages: the scale of everything else is read from them. */
  private makeVillages(rough: (a: number, d: number, from: number) => number) {
    const count = [0, 60, 150, 220, 260][this.f.environment];
    if (!count) return;
    const r = rng(77);
    const at = new Float32Array(4 * count);
    for (let i = 0; i < count; i++) {
      const town = Math.floor(9 * r.u());
      const a = town * 0.71 + 0.12 * r.normal() * (0.5 + (town % 3) * 0.4);
      const edge = this.shore * (1 + 0.1 * rough((a + 20 * Math.PI) % (2 * Math.PI), 0, 0));
      const back = 1.004 + 0.03 * r.u() * r.u();
      at.set([edge * back * Math.sin(a), this.shore * (0.0025 + 0.012 * r.u() * r.u()), edge * back * Math.cos(a), r.u()], 4 * i);
    }
    const geo = quads(count);
    geo.setAttribute("aLamp", new THREE.InstancedBufferAttribute(at, 4));
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const lamp = attribute("aLamp", "vec4");
    const to = normalize(cameraPosition.sub(lamp.xyz));
    const side = normalize(cross(vec3(0, 1, 0), to));
    const size = float(this.shore * 0.0016).mul(lamp.w.mul(0.6).add(0.7));
    mat.positionNode = lamp.xyz.add(side.mul(positionGeometry.x).add(vec3(0, 1, 0).mul(positionGeometry.y)).mul(size)).add(to.mul(this.shore * 0.02));
    const v = varying(lamp.w);
    mat.colorNode = Fn(() => {
      const d = length(uv().sub(0.5)).mul(2);
      return vec4(mix(vec3(1, 0.5, 0.18), vec3(1, 0.86, 0.62), fract(v.mul(7))).mul(exp(d.mul(d).mul(-5))).mul(v.mul(2.2).add(0.5)).mul(smoothstep(1, 0.8, d)), 1);
    })();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.layers.enable(1);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  // --- Lanterns ---

  /** A lantern's skin at `a` round and `v` up (0 the mouth, 1 the middle of the top): no two are cut alike. */
  private skin = Fn(([a, v, s]: N) => {
    const k = v.div(0.84).clamp(0, 1);
    const c = v.sub(0.84).div(0.16).clamp(0, 1);
    const tall = s.x.mul(0.34).add(1.12);
    const wide = mix(s.y.mul(0.16).add(0.6), 1, pow(k.oneMinus(), 2.1).oneMinus()).mul(smoothstep(0.86, 1, k).mul(-0.1).add(1));
    const p = mix(2, s.z.mul(2.6).add(2.2), smoothstep(0.15, 0.95, k));
    const square = pow(pow(abs(cos(a)).max(1e-3), p).add(pow(abs(sin(a)).max(1e-3), p)), float(-1).div(p));
    const lump = sin(a.mul(3).add(s.w.mul(6.28))).mul(0.035).add(sin(a.mul(5).add(s.x.mul(25)).add(k.mul(3))).mul(0.02)).mul(k).add(1);
    const r = wide.mul(square).mul(lump).mul(0.93).mul(c.mul(c).oneMinus());
    const fold = cos(a.mul(4).add(0.4)).mul(-0.05).add(sin(a.mul(2).add(s.w.mul(12))).mul(0.05)).mul(smoothstep(0.75, 1, k)).mul(c.oneMinus());
    const slope = s.w.sub(0.5).mul(0.42).mul(cos(a.add(s.y.mul(6.28)))).mul(r).mul(k.mul(k));
    const y = tall.negate().add(tall.mul(2).mul(k)).add(sin(c.mul(1.57)).mul(0.13)).add(fold).add(slope);
    return vec3(r.mul(cos(a)), y, r.mul(sin(a)));
  });

  private seeds(id: N): N {
    return vec4(seedOf(id, 1), seedOf(id, 2), seedOf(id, 3), seedOf(id, 4));
  }

  /** Puts something of lantern `id`, given in its own space, into the world, now and a frame ago. */
  private hung(id: N, local: N) {
    const [at, was, lean] = [this.pages.read(id, AT), this.pages.read(id, WAS), this.pages.read(id, LEAN)];
    const own = vec2(seedOf(id, 6), seedOf(id, 7)).sub(0.5).mul(0.34);
    const size = this.pages.read(id, LOOK).z.mul(0.8).mul(smoothstep(0, 1, at.w));
    return {
      now: at.xyz.add(leanBy(local.mul(size), lean.xy.add(own))),
      then: was.xyz.add(leanBy(local.mul(size), lean.zw.add(own))),
      turn: (v: N) => leanBy(v, lean.xy.add(own)),
    };
  }

  /** How strongly lantern `id` burns: its flicker, the focus and an opening's flare. */
  private burning(id: N): N {
    const look = this.pages.read(id, LOOK);
    const t = this.u.time;
    const s = seedOf(id, 9);
    const n = sin(t.mul(9).add(s.mul(90))).mul(0.035).add(sin(t.mul(23).add(s.mul(50))).mul(0.022)).add(sin(t.mul(3.1).add(s.mul(70))).mul(0.05));
    return n.add(1).mul(mix(0.3, 1, smoothstep(0.3, 1, look.x)).add(look.x.sub(1).max(0).mul(0.3))).add(look.y.mul(0.9));
  }

  private paper(): N {
    const { night } = this;
    const m = this.f.material;
    const id = attribute("aId", "float");
    const s = this.seeds(id);
    const [a, v] = [positionGeometry.x, positionGeometry.y];
    const p = this.skin(a, v, s);
    const e = 0.02;
    const [da, dv] = [this.skin(a.add(e), v, s).sub(this.skin(a.sub(e), v, s)), this.skin(a, v.add(e).min(0.995), s).sub(this.skin(a, v.sub(e).max(0), s))];
    const n0 = normalize(cross(dv, da).add(vec3(0, 1e-5, 0)));
    const n = n0.mul(dot(n0, vec3(p.x, p.y.mul(smoothstep(0.8, 1, v)).mul(2), p.z)).lessThan(0).select(-1, 1));
    const place = this.hung(id, p);
    const [local, nLocal, nWorld] = [varying(p), varying(n), varying(place.turn(n))];
    const [vA, vV, seed] = [varying(a), varying(v), varying(s)];
    // Candle light and a low sun turn green dye yellow, away from the legend; a little blue in it brings it back.
    const own = this.pages.read(id, TINT).xyz;
    const green = smoothstep(0, 0.12, own.y.sub(max(own.x, own.z)));
    const tint = varying(own.mul(vec3(1, 1, green.mul(night ? 0.4 : 0.6).add(night ? 1.1 : 1.15))));
    const burn = varying(this.burning(id));
    const tall = varying(s.x.mul(0.34).add(1.12));
    const flame = varying(place.now.sub(place.turn(p.sub(vec3(0, float(0.42).sub(s.x.mul(0.34).add(1.12)), 0)).mul(this.pages.read(id, LOOK).z.mul(0.8)))));

    const colour = Fn(() => {
      const look = normalize(cameraPosition.sub(positionWorld));
      const nw = normalize(nWorld);
      const inside = dot(nw, look).lessThan(0);
      const h = local.y.add(tall).div(tall.mul(2)).clamp(0, 1);
      const nl = normalize(nLocal).toVar();
      const through = float(0.92).toVar();
      if (m >= 1) {
        const top = smoothstep(0.838, 0.842, vV); // the top is one flat sheet
        const at = mix(vec2(vA.mul(0.4775), local.y.mul(0.24)), local.xz.mul(0.34), top).add(seed.xy.mul(7));
        const t = texture(this.paperMap!, at);
        const fine = texture(this.paperMap!, at.mul(4.3).add(0.37));
        through.assign(mix(0.3, 1.06, t.r).mul(mix(0.78, 1.18, t.b)));
        if (m >= 3) through.mulAssign(mix(0.5, 1.1, fine.r).mul(mix(0.92, 1.06, fine.a)));
        // Old folds: the light catches one side of each and leaves the other.
        const d = 0.018;
        const bump = (o: N) => (texture(this.paperMap!, at.add(o))).g;
        const [gx, gy] = [bump(vec2(d, 0)).sub(bump(vec2(-d, 0))), bump(vec2(0, d)).sub(bump(vec2(0, -d)))];
        const round = vec3(sin(vA).negate(), 0, cos(vA));
        nl.addAssign(round.mul(gx).add(vec3(0, 1, 0).mul(gy)).mul(m >= 2 ? 0.6 : 0.5));
        nl.assign(normalize(nl));
      }
      // Four sheets glued together: a doubled strip of paper down each join, and round the top.
      const join = abs(fract(vA.mul(0.6366).add(seed.z)).sub(0.5)).mul(2);
      const strip = smoothstep(0.93, 0.965, join).mul(smoothstep(0.84, 0.8, vV)).add(smoothstep(0.045, 0.02, abs(vV.sub(0.835))).mul(0.8)).add(smoothstep(0.035, 0.012, vV));
      through.mulAssign(strip.clamp(0, 1).mul(-0.42).add(1));

      const fire = vec3(0, float(0.42).sub(tall), 0);
      const d = local.sub(fire);
      const r2 = dot(d, d);
      const direct = abs(dot(nl, d)).div(sqrt(r2)).div(r2.add(0.12)).mul(1.25);
      const bounce = mix(0.2, 0.05, h);
      const light = direct.add(bounce).mul(burn).mul(seed.y.mul(0.5).add(0.72)); // some burn low, some have just been lit
      const dye = mix(tint, vec3(...WARM), exp(h.mul(-5)).mul(0.66)); // higher up, the dye has to match the legend
      // The flame itself, blurred by the paper between it and the eye.
      const near = length(cross(flame.sub(positionWorld), look)).div(max(length(flame.sub(positionWorld)), 1e-3));
      const spot = exp(near.mul(near).mul(-5)).mul(exp(h.mul(-1.8))).mul(4).mul(burn);
      const outer = pow(dye, vec3(1.12)).mul(light).mul(through).add(vec3(1, 0.8, 0.32).mul(spot).mul(through).mul(dye.add(0.25)));
      const inner = mix(dye, vec3(...WARM), 0.35).mul(light.mul(1.4)).mul(through.mul(0.4).add(0.6));
      // Seen edge-on, light has more paper to get through.
      const slant = pow(abs(dot(nw, look)).add(0.02).min(1), 0.4).mul(0.5).add(0.5);
      const lit = inside.select(inner, outer.mul(slant));
      if (night) {
        const sky = mix(vec3(0.006, 0.0085, 0.016), vec3(0.012, 0.017, 0.032), nw.y.mul(0.5).add(0.5)).mul(tint.add(0.3));
        return lit.mul(0.72).add(sky);
      }
      const sun = vec3(...(this.sun.toArray() as V3));
      const face = dot(nw, sun).mul(inside.select(-1, 1));
      const front = face.max(0);
      const back = face.negate().max(0);
      const white = mix(vec3(dot(tint, vec3(0.3, 0.55, 0.15))), tint, 0.84).mul(0.82).add(0.045); // dyed paper by day is paler than its light at night
      // Low sun: hard and warm on the side that faces it, soaking through from behind, cool sky on the rest.
      const across = dot(look.negate(), sun).max(0);
      const day = white.mul(vec3(1.95, 1.5, 1.12).mul(front).mul(0.4).add(mix(vec3(0.105, 0.095, 0.09), vec3(0.135, 0.165, 0.225), nw.y.mul(0.5).add(0.5))))
        .add(pow(white, vec3(1.3)).mul(vec3(2.05, 1.5, 1.05)).mul(back.mul(0.2).add(0.015)).mul(pow(across, 3).mul(1.1).add(0.55)).mul(through.mul(through)).mul(slant));
      const crease = nl.y.sub(nLocal.y).mul(0.9).add(1).clamp(0.6, 1.3);
      return day.mul(through.mul(0.75).add(0.3)).mul(crease).mul(burn.mul(0.35).add(0.65).min(1.25)).add(lit.mul(0.22));
    });
    return { colour: colour(), place };
  }
  private paperMap: THREE.Texture | null = null;

  private makeLanterns(n: number) {
    if (this.f.material >= 1) this.paperMap = this.own(paperTexture(this.f.material >= 3 ? 1024 : 512));
    const make = (moves: boolean) => {
      const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
      const { colour, place } = this.paper();
      mat.positionNode = place.now;
      mat.colorNode = colour;
      if (moves && this.f.temporal) mat.mrtNode = mrt({ velocity: motion(place.now, place.then) });
      return mat;
    };
    const levels = this.f.material >= 2 ? SHELLS : SHELLS.slice(1);
    const mat = make(true);
    this.shells = new Crowd(levels.map(([round, up, from]) => ({ geometry: shellGrid(round, up), from })), mat, n);
    this.scene.add(...this.shells.meshes);

    // The bamboo hoop, two wires across it and the fuel in the middle.
    const part = (g: THREE.BufferGeometry, wide: number) => {
      const w = new Float32Array(g.attributes.position.count).fill(wide);
      g.setAttribute("aWide", new THREE.BufferAttribute(w, 1));
      return g;
    };
    const wire = () => new THREE.CylinderGeometry(0.008, 0.008, 2, 4, 1).rotateZ(Math.PI / 2);
    const hoop = mergeGeometries([
      part(new THREE.TorusGeometry(1, 0.024, 6, 48).rotateX(Math.PI / 2), 1), part(wire(), 1), part(wire().rotateY(Math.PI / 2), 1),
      part(new THREE.CylinderGeometry(0.15, 0.12, 0.16, 12).translate(0, 0.05, 0), 0),
    ])!;
    const metal = new THREE.MeshBasicNodeMaterial();
    {
      const id = attribute("aId", "float");
      const s = this.seeds(id);
      const wide = attribute("aWide", "float");
      const mouth = s.y.mul(0.16).add(0.6).mul(0.93);
      const p = vec3(positionGeometry.x.mul(mix(1, mouth, wide)), positionGeometry.y.sub(s.x.mul(0.34).add(1.12)), positionGeometry.z.mul(mix(1, mouth, wide)));
      const place = this.hung(id, p);
      metal.positionNode = place.now;
      if (this.f.temporal) metal.mrtNode = mrt({ velocity: motion(place.now, place.then) });
      const [q, burn, nn] = [varying(positionGeometry), varying(this.burning(id)), varying(attribute("normal", "vec3"))];
      metal.colorNode = Fn(() => {
        const d = vec3(0, 0.42, 0).sub(q);
        const lit = dot(normalize(nn), normalize(d)).mul(0.6).add(0.4).max(0.06).div(dot(d, d).add(0.1)).mul(burn);
        return vec3(0.3, 0.17, 0.075).mul(lit.mul(this.night ? 0.9 : 0.5).add(this.night ? 0.01 : 0.5));
      })();
    }
    this.hoops = new Crowd([{ geometry: hoop, from: this.f.material >= 2 ? 11 : 24 }], metal, n);
    this.scene.add(...this.hoops.meshes);

    this.flames = this.fire(n, true);
    this.scene.add(this.flames);

    // The same lanterns, plainer, for the lake to mirror.
    const plain = new THREE.InstancedBufferGeometry();
    const g = shellGrid(12, 7);
    plain.index = g.index;
    plain.setAttribute("position", g.attributes.position);
    plain.setAttribute("aId", ids(n));
    const shells = new THREE.Mesh(plain, make(false));
    const fires = this.fire(n, false);
    for (const m of [shells, fires]) {
      m.frustumCulled = false;
      m.layers.set(1);
      this.mirrored.push(m);
      this.scene.add(m);
    }
  }

  private fire(n: number, moves: boolean) {
    const geo = quads(n);
    geo.setAttribute("aId", ids(n));
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const id = attribute("aId", "float");
    const s = this.seeds(id);
    const at = this.hung(id, vec3(0, float(0.17).sub(s.x.mul(0.34).add(1.12)), 0));
    const size = this.pages.read(id, LOOK).z.mul(0.8).mul(this.pages.read(id, AT).w);
    const up = at.turn(vec3(0, 1, 0));
    const side = normalize(cross(up, cameraPosition.sub(at.now)).add(vec3(1e-4, 0, 0)));
    const off = side.mul(positionGeometry.x.mul(0.36)).add(up.mul(positionGeometry.y.add(1).mul(0.46))).mul(size);
    mat.positionNode = at.now.add(off);
    if (moves && this.f.temporal) mat.mrtNode = mrt({ velocity: motion(at.now.add(off), at.then.add(off)) });
    const [burn, own] = [varying(this.burning(id)), varying(s.w)];
    mat.colorNode = Fn(() => {
      const y = uv().y;
      const t = this.u.time;
      const churn = (texture(this.noise, vec2(own.mul(9).add(uv().x.mul(0.1)), y.mul(0.22).sub(t.mul(0.62))))).xy.sub(0.5);
      const x = uv().x.sub(0.5).mul(2).add(churn.x.mul(y).mul(1.7)).add(sin(t.mul(5).add(own.mul(40))).mul(0.12).mul(y));
      const tip = churn.y.mul(0.5).add(0.86);
      const h = y.div(tip);
      const wide = pow(h.add(0.02), 0.45).mul(pow(h.oneMinus().max(0), 0.75)).mul(1.15);
      const d = wide.sub(abs(x)).toVar();
      d.lessThan(0.01).discard();
      const core = smoothstep(0.05, 0.6, d).mul(smoothstep(1.05, 0.25, h));
      const c = mix(vec3(2.2, 0.62, 0.1), vec3(17, 11.4, 5.2), core).mul(smoothstep(0, 0.22, d)).add(vec3(0.05, 0.1, 0.5).mul(smoothstep(0.16, 0, h)));
      return vec4(c.mul(burn).mul(this.night ? 1 : 0.55), 1);
    })();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    return mesh;
  }

  // --- Water ---

  private drop(x: number, z: number, r: number, power: number) {
    if (!this.ripple) return;
    this.ripple.drops.push(new THREE.Vector4(x, z, r, power));
    if (this.ripple.drops.length > 40) this.ripple.drops.shift();
  }

  private rippleSpan() {
    return this.extent * 3.2 + 60;
  }

  /** Rings on the lake: a small height field that remembers the last two moments. */
  private makeRipples() {
    const target = () => {
      const t = this.own(new THREE.RenderTarget(RIPPLES, RIPPLES, { type: THREE.HalfFloatType, depthBuffer: false }));
      t.texture.wrapS = t.texture.wrapT = THREE.ClampToEdgeWrapping;
      return t;
    };
    const [a, b] = [target(), target()];
    const from = texture(a.texture);
    const list = uniformArray(Array.from({ length: DROPS }, () => new THREE.Vector4()));
    const mat = this.own(new THREE.NodeMaterial());
    const span = this.rippleSpan();
    mat.fragmentNode = Fn(() => {
      const px = 1 / RIPPLES;
      const at = uv();
      const c = from.sample(at).toVar();
      const round = from.sample(at.add(vec2(px, 0))).x.add(from.sample(at.sub(vec2(px, 0))).x).add(from.sample(at.add(vec2(0, px))).x).add(from.sample(at.sub(vec2(0, px))).x);
      const next = round.mul(0.5).sub(c.y).mul(0.982).toVar();
      const world = at.sub(0.5).mul(span);
      for (let k = 0; k < DROPS; k++) {
        const d = list.element(k);
        const off = length(world.sub(d.xy)).div(d.z.max(span * px * 1.5));
        next.addAssign(exp(off.mul(off).mul(-1.5)).mul(d.w).mul(0.35));
      }
      const edge = smoothstep(0.5, 0.42, max(abs(at.x.sub(0.5)), abs(at.y.sub(0.5))));
      return vec4(next.mul(edge), c.x, 0, 1);
    })();
    this.ripple = { a, b, quad: new THREE.QuadMesh(mat), from, seen: texture(a.texture), drops: [], list };
  }

  private makeWater() {
    const { night } = this;
    this.mirrorTarget = this.own(new THREE.RenderTarget(4, 4, { type: THREE.HalfFloatType }));
    const seen = texture(this.mirrorTarget.texture);
    const taps = [3, 5, 8, 12, 16][this.f.environment];
    const glow = texture(this.glowMap);
    const mat = new THREE.MeshBasicNodeMaterial();
    mat.colorNode = Fn(() => {
      const p = positionWorld;
      const to = cameraPosition.sub(p);
      const d = length(to);
      const look = to.div(d);
      const t = this.u.time;
      const flatTo = normalize(look.xz.add(1e-5));
      // Slope of the water: wind waves in three sizes, and rings.
      // Each turned its own way, or the texture's repeats line up and show as a grid.
      const wave = (size: number, turn: number, vx: number, vz: number, ch: "xy" | "zw") => {
        const [c, s] = [Math.cos(turn) / size, Math.sin(turn) / size];
        const at = vec2(p.x.mul(c).add(p.z.mul(s)), p.z.mul(c).sub(p.x.mul(s)));
        return (texture(this.noise, at.add(vec2(vx, vz).mul(t))))[ch].sub(0.5).mul(exp(d.div(size * -55)));
      };
      // Gusts: patches where the wind roughens the water, and calm between them.
      const gust = smoothstep(0.3, 0.7, (texture(this.noise, p.xz.div(this.shore * 0.31).add(t.mul(0.0021)))).r).mul(0.9).add(0.45);
      const slope = wave(9.3, 0.4, 0.05, 0.021, "xy").mul(0.055).add(wave(24.1, 1.7, -0.018, 0.026, "zw").mul(0.05)).mul(gust).add(wave(73, 2.6, 0.008, -0.006, "xy").mul(0.03)).toVar();
      if (this.ripple) {
        const at = p.xz.div(this.rippleSpan()).add(0.5);
        const px = 1 / RIPPLES;
        const h = (o: N) => this.ripple!.seen.sample(at.add(o)).x;
        slope.addAssign(vec2(h(vec2(px, 0)).sub(h(vec2(-px, 0))), h(vec2(0, px)).sub(h(vec2(0, -px)))).mul(0.3).clamp(-0.4, 0.4));
      }
      const along = dot(slope, flatTo);
      const across = dot(slope, vec2(flatTo.y.negate(), flatTo.x));
      const c = this.mirrorVP.mul(vec4(p, 1));
      const at = c.xy.div(c.w).mul(vec2(0.5, -0.5)).add(0.5);
      // Waves too small to see spread the light, along the line of sight far more than across it.
      const spread = smoothstep(0, 0.5, d.div(this.shore)).mul(0.03).add(0.016);
      const shake = interleavedGradientNoise(screenCoordinate.xy.add(this.u.frame.mul(5.588)));
      const sum = vec3(0).toVar();
      for (let k = 0; k < taps; k++) {
        const j = float(k).add(shake).div(taps).sub(0.5).mul(2);
        const off = vec2(across.mul(look.y).mul(0.75).add(j.mul(0.0016)), along.mul(1.5).add(j.mul(abs(j)).mul(spread).mul(2)));
        sum.addAssign(seen.sample(at.add(off).clamp(0.002, 0.998)).level(0).rgb.min(14));
      }
      const mirror = sum.div(taps);
      const facing = look.y.sub(along).clamp(0.02, 1);
      const f = pow(facing.oneMinus(), 5).mul(0.93).add(0.02).min(0.86);
      const lamp = glow.sample(p.xz.div(this.rippleSpan()).add(0.5)).rgb;
      const deep = night ? vec3(0.0011, 0.0026, 0.0045).add(lamp.mul(0.012)) : vec3(0.009, 0.022, 0.027);
      return deep.add(mirror.mul(f)).add(lamp.mul(night ? 0.01 : 0));
    })();
    const water = new THREE.Mesh(new THREE.CircleGeometry(this.shore * 1.15, 64).rotateX(-Math.PI / 2), mat);
    water.frustumCulled = false;
    this.scene.add(water);
  }

  /** Where lanterns hang, seen from above, as light on the lake and in the mist. */
  private shine() {
    const { glowSum, world, pages } = this;
    glowSum.fill(0);
    const span = this.rippleSpan();
    const cell = span / GLOW;
    const wide = Math.max(1, Math.ceil((7 * this.big) / cell));
    for (let i = 0; i < this.state.shownNodes; i++) {
      const [x, y, z] = [world.pos[3 * i], world.pos[3 * i + 1], world.pos[3 * i + 2]];
      const [gx, gz] = [(x / span + 0.5) * GLOW - 0.5, (z / span + 0.5) * GLOW - 0.5];
      const o = pages.slot(i, TINT);
      const r = this.radius[i];
      const far = Math.max(1.5, wide + y / cell / 3);
      const power = (r * r) / (far * far * cell * cell) * (0.4 + 0.6 * Math.min(1, pages.data[pages.slot(i, LOOK)]));
      const reach = Math.min(6, Math.ceil(far * 1.6));
      for (let b = Math.max(0, Math.round(gz) - reach); b <= Math.min(GLOW - 1, Math.round(gz) + reach); b++) {
        for (let a = Math.max(0, Math.round(gx) - reach); a <= Math.min(GLOW - 1, Math.round(gx) + reach); a++) {
          const w = power * Math.exp(-((a - gx) ** 2 + (b - gz) ** 2) / (far * far));
          const q = 3 * (b * GLOW + a);
          for (let c = 0; c < 3; c++) glowSum[q + c] += w * (0.5 * pages.data[o + c] + 0.5 * WARM[c]);
        }
      }
    }
    const out = this.glowMap.image.data as unknown as Uint16Array;
    for (let k = 0; k < GLOW * GLOW; k++) {
      for (let c = 0; c < 3; c++) out[4 * k + c] = THREE.DataUtils.toHalfFloat(Math.min(200, glowSum[3 * k + c]));
      out[4 * k + 3] = 0x3c00;
    }
    this.glowMap.needsUpdate = true;
  }

  // --- Mist ---

  protected air(colour: N, viewZ: N): N {
    const { night, shore } = this;
    if (this.f.environment < 1) return colour;
    const tall = shore * (night ? 0.0075 : 0.014);
    const thick = (night ? 2.4 : 0.8) / shore;
    const tone = night ? vec3(0.017, 0.024, 0.043) : vec3(0.6, 0.36, 0.22);
    const glow = texture(this.glowMap);
    const ray = Fn(() => {
      const far = this.toWorld.mul(vec4(uv().mul(vec2(2, -2)).add(vec2(-1, 1)), 0.5, 1));
      return normalize(far.xyz.div(far.w).sub(this.eye));
    });
    const steps = [0, 0, 0, 14, 24][this.f.environment];
    const mist = Fn(() => {
      const dir = ray().toVar();
      const d = viewZ.negate().div(dot(dir, this.ahead).max(0.05)).min(shore * 1.7).toVar();
      if (!steps) {
        // Mist that thins with height, added up along the ray in one go.
        const [y0, y1] = [this.eye.y.div(tall), this.eye.y.add(dir.y.mul(d)).max(0).div(tall)];
        const dy = y1.sub(y0);
        const mean = abs(dy).lessThan(1e-3).select(exp(y0.negate()), exp(y0.negate()).sub(exp(y1.negate())).div(dy));
        const t = exp(mean.mul(d).mul(thick).negate());
        return vec4(tone.mul(t.oneMinus()), t);
      }
      // The same mist in layers that drift, lit by the lanterns above it. Only where it can be: below a few times its height.
      const roof = tall * 4;
      const [a, b] = [this.eye.y.sub(roof).div(dir.y.negate().max(1e-4)), roof / 1];
      const start = select(this.eye.y.greaterThan(roof), select(dir.y.lessThan(-1e-4), a, d), float(0)).min(d);
      const stop = select(this.eye.y.lessThan(roof).and(dir.y.greaterThan(1e-4)), float(b).sub(this.eye.y).div(dir.y.max(1e-4)), d).min(d);
      const len = stop.sub(start).max(0);
      const shake = interleavedGradientNoise(screenCoordinate.xy.add(this.u.frame.mul(5.588)));
      const t = float(1).toVar();
      const sum = vec3(0).toVar();
      Loop(steps, ({ i }: N) => {
        const k = float(i).add(shake).div(steps);
        const s = start.add(len.mul(k.mul(k))); // closer together near the eye
        const w = len.mul(k).mul(2 / steps);
        const p = this.eye.add(dir.mul(s));
        const n = (texture(this.noise, p.xz.div(shore * 0.42).add(this.u.time.mul(0.0016)))).level(0).r.mul(0.65)
          .add((texture(this.noise, p.xz.div(shore * 0.11).add(vec2(this.u.time.mul(-0.003), p.y.div(shore * 0.1))))).level(0).g.mul(0.35));
        const rho = exp(p.y.max(0).div(tall).negate()).mul(smoothstep(0.32, 0.72, n)).mul(thick * 2.1);
        const lamp = glow.sample(p.xz.div(this.rippleSpan()).add(0.5)).level(0).rgb;
        const own = exp(rho.mul(w).negate());
        sum.addAssign(tone.add(lamp.mul(night ? 0.12 : 0.015)).mul(own.oneMinus()).mul(t));
        t.mulAssign(own);
      });
      return vec4(sum, t);
    })();
    const c = colour;
    if (!steps) return vec4(c.rgb.mul(mist.a).add(mist.rgb), 1);
    const half = this.own(rtt(mist, null, null, { depthBuffer: false }));
    this.sized(half, 0.5);
    return vec4(c.rgb.mul(half.a).add(half.rgb), 1);
  }
  private eye = uniform(new THREE.Vector3());

  // --- Cords ---

  private makeCords() {
    const { data, f, world } = this;
    const links = data.pairs.length / 2;
    const parts = [12, 18, f.cordPoints ? 46 : 24][f.links - 1];
    const geo = new THREE.InstancedBufferGeometry();
    const strip = new THREE.PlaneGeometry(1, 2, parts, 1);
    geo.index = strip.index;
    geo.setAttribute("position", strip.attributes.position);
    geo.setAttribute("aPair", new THREE.InstancedBufferAttribute(Float32Array.from(data.pairs), 2));
    geo.setAttribute("aSlot", (this.cordSlot = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, links)).fill(-1), 1)));
    geo.setAttribute("aHot", (this.cordHot = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, links)), 1)));
    geo.setAttribute("aLong", new THREE.InstancedBufferAttribute(Float32Array.from({ length: Math.max(1, links) }, (_, k) => {
      if (k >= links) return 1;
      const [a, b] = [this.at(data.pairs[2 * k]), this.at(data.pairs[2 * k + 1])];
      return SLACK * Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    }), 1));
    const slots = world.cordPair.length;
    if (slots) {
      this.cordTexture = this.own(new THREE.DataTexture(new Float32Array(CORD_POINTS * slots * 2 * 4), CORD_POINTS, slots * 2, THREE.RGBAFormat, THREE.FloatType));
      this.cordTexture.needsUpdate = true;
    }
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, side: THREE.DoubleSide }); // writes depth, or the lens blurs a near cord like the hills behind it
    const pair = attribute("aPair", "vec2");
    const [slot, hot, long] = ["aSlot", "aHot", "aLong"].map((a) => attribute(a, "float"));
    const knot = (id: N, now: boolean) => {
      const [at, lean] = [this.pages.read(id, now ? AT : WAS), this.pages.read(id, LEAN)];
      return at.xyz.add(leanBy(vec3(0, this.pages.read(id, LOOK).z.mul(-1.02), 0), now ? lean.xy : lean.zw));
    };
    const curve = (now: boolean) => {
      const [a, b] = [knot(pair.x, now), knot(pair.y, now)];
      const span = length(b.sub(a)).max(1e-3);
      const sag = span.mul(sqrt(long.div(span).sub(1).max(0).mul(0.375)));
      return (t: N) => {
        // Tied to the hoop on the side it leaves from, not to the middle of the mouth.
        const flat = b.sub(a).mul(vec3(1, 0, 1)).div(span);
        const [ra, rb] = [this.pages.read(pair.x, LOOK).z, this.pages.read(pair.y, LOOK).z];
        const rim = flat.mul(ra.mul(0.5).mul(exp(t.mul(long).div(ra).mul(-1.5))).sub(rb.mul(0.5).mul(exp(t.oneMinus().mul(long).div(rb).mul(-1.5)))));
        const hung = mix(a, b, t).sub(vec3(0, sag.mul(4).mul(t).mul(t.oneMinus()), 0)).add(rim);
        if (!this.cordTexture) return hung;
        const k = t.mul(CORD_POINTS - 1);
        const row = slot.max(0).add(now ? 0 : slots).toInt();
        const at = (o: number) => textureLoad(this.cordTexture!, ivec2(floor(k).add(o).clamp(0, CORD_POINTS - 1).toInt(), row)).xyz;
        const [p0, p1, p2, p3, u] = [at(-1), at(0), at(1), at(2), fract(k)];
        // A smooth curve through the points, not a chain of straight pieces.
        const soft = p1.add(p2.sub(p0).mul(0.5).mul(u)).add(p0.sub(p1.mul(2.5)).add(p2.mul(2)).sub(p3.mul(0.5)).mul(u.mul(u)))
          .add(p1.sub(p2).mul(1.5).add(p3.sub(p0).mul(0.5)).mul(u.mul(u).mul(u)));
        return slot.lessThan(0).select(hung, soft.add(rim));
      };
    };
    const t = positionGeometry.x.add(0.5);
    const [now, then] = [curve(true), curve(false)];
    const [p, q] = [now(t), then(t)];
    const dir = normalize(now(t.add(0.02).min(1)).sub(now(t.sub(0.02).max(0))).add(vec3(1e-5, 0, 0)));
    const to = cameraPosition.sub(p);
    const side = normalize(cross(dir, to));
    const real = float(0.024 * this.big).mul(hot.mul(0.25).add(1));
    const pixel = length(to).mul(this.pixel).mul(0.62);
    const wide = max(real, pixel);
    mat.positionNode = p.add(side.mul(positionGeometry.y).mul(wide));
    if (f.temporal) mat.mrtNode = mrt({ velocity: motion(p, q) });
    const thin = varying(real.div(wide));
    const [la, lb] = [this.pages.read(pair.x, LOOK), this.pages.read(pair.y, LOOK)];
    const [ca, cb] = [varying(this.pages.read(pair.x, TINT).xyz.mul(this.burning(pair.x))), varying(this.pages.read(pair.y, TINT).xyz.mul(this.burning(pair.y)))];
    const reach = varying(vec2(long.div(la.z), long.div(lb.z)));
    const [vt, vs, vh] = [varying(t), varying(positionGeometry.y), varying(hot)];
    const flare = varying(vec2(la.y, lb.y));
    mat.colorNode = Fn(() => {
      const round = sqrt(vs.mul(vs).oneMinus().max(0.02));
      const twist = f.material >= 2 ? sin(vt.mul(reach.x).mul(26).add(vs.mul(2.2))).mul(0.22).add(0.86) : float(1);
      const [da, db] = [vt.mul(reach.x), vt.oneMinus().mul(reach.y)];
      const lit = ca.mul(0.5).add(vec3(...WARM).mul(0.5)).div(da.mul(da).mul(0.8).add(1)).add(cb.mul(0.5).add(vec3(...WARM).mul(0.5)).div(db.mul(db).mul(0.8).add(1)));
      const silk = this.night ? vec3(0.8, 0.62, 0.42) : vec3(0.5, 0.34, 0.19);
      const base = this.night ? lit.mul(0.55).add(vec3(0.012, 0.013, 0.018)) : lit.mul(0.12).add(vec3(0.42, 0.34, 0.28));
      const run = exp(abs(vt.sub(0.5)).mul(-2)).mul(flare.x.add(flare.y));
      const c = silk.mul(base.add(vec3(1, 0.66, 0.3).mul(vh.mul(this.night ? 0.62 : 0.35).add(run.mul(0.5))))).mul(round).mul(twist);
      return vec4(c, thin.mul(vh.mul(0.3).add(0.7)).mul(varying(min(la.x, lb.x)).mul(0.75).add(0.25).min(1)));
    })();
    this.cordMesh = new THREE.Mesh(geo, mat);
    this.cordMesh.frustumCulled = false;
    this.cordMesh.renderOrder = 2;
    this.scene.add(this.cordMesh);
  }
  private pixel = uniform(0.001);

  private moveCords() {
    const { world, cordTexture, data } = this;
    if (!cordTexture) return;
    let fresh: Int32Array | null = null; // which link each slot held before
    // Every half second the simulated cords go to the links nearest to the camera.
    if (this.time - this.cordsAt > 0.5 || this.time < this.cordsAt || this.cordsAt < 0) {
      this.cordsAt = this.time;
      const c = this.camera.position;
      const p = world.pos;
      fresh = Int32Array.from(world.cordPair);
      world.chooseCords((k) => {
        const [i, j] = [data.pairs[2 * k], data.pairs[2 * k + 1]];
        return Math.min((p[3 * i] - c.x) ** 2 + (p[3 * i + 1] - c.y) ** 2 + (p[3 * i + 2] - c.z) ** 2, (p[3 * j] - c.x) ** 2 + (p[3 * j + 1] - c.y) ** 2 + (p[3 * j + 2] - c.z) ** 2);
      }, this.state.shownLinks);
      const slot = this.cordSlot.array as Float32Array;
      slot.fill(-1);
      world.cordPair.forEach((k, s) => k >= 0 && (slot[k] = s));
      this.cordSlot.needsUpdate = true;
    }
    const d = cordTexture.image.data as unknown as Float32Array;
    d.copyWithin(d.length / 2, 0, d.length / 2);
    for (let k = 0; k < world.cords.length / 3; k++) for (let a = 0; a < 3; a++) d[4 * k + a] = world.cords[3 * k + a];
    // A cord that has just been given to another link has no last frame of its own.
    const row = 4 * CORD_POINTS;
    if (fresh) for (let s = 0; s < fresh.length; s++) if (fresh[s] !== world.cordPair[s]) d.copyWithin(d.length / 2 + s * row, s * row, (s + 1) * row);
    cordTexture.needsUpdate = true;
  }

  // --- What floats in the air ---

  private makeMotes() {
    const { night, f } = this;
    const count = Math.round((night ? 130 : 260) * f.decoration);
    const [wide, tall] = [this.extent * 2.6 + 40, this.top * 1.5 + 30];
    const [pos, vel, was] = [instancedArray(count, "vec4"), instancedArray(count, "vec3"), instancedArray(count, "vec3")];
    const spot = (k: N): N => vec3(hash(k).sub(0.5).mul(wide), hash(k.add(count)).mul(tall).add(0.5), hash(k.add(2 * count)).sub(0.5).mul(wide));
    const start = Fn(() => {
      pos.element(instanceIndex).assign(vec4(spot(instanceIndex), hash(instanceIndex.add(7 * count)).mul(9)));
      vel.element(instanceIndex).assign(vec3(0));
      was.element(instanceIndex).assign(spot(instanceIndex));
    })().compute(count);
    const step_ = Fn(() => {
      const [p, v] = [pos.element(instanceIndex), vel.element(instanceIndex)];
      was.element(instanceIndex).assign(p.xyz);
      const [t, dt] = [this.u.time, this.u.dt];
      const air = vec3(sin(t.mul(0.23)).mul(1.6).add(1.4), night ? 1.5 : -0.12, cos(t.mul(0.17)).mul(1.1)).toVar();
      for (let o = 0; o < 2; o++) {
        const [k, a] = [0.05 * 3 ** o, 2.2 / 2 ** o];
        const q = p.xyz.mul(k).add(vec3(t.mul(0.2), o * 7, t.mul(-0.13)));
        air.addAssign(vec3(sin(q.y).sub(cos(q.z)), sin(q.z).sub(cos(q.x)).mul(0.6), sin(q.x).sub(cos(q.y))).mul(a));
      }
      if (f.feels) {
        const from = p.xyz.sub(this.u.breezeAt);
        const off = from.sub(this.u.breezeTo.mul(dot(from, this.u.breezeTo)));
        air.addAssign(this.u.breeze.mul(exp(dot(off, off).div(this.extent * this.extent * 0.03).negate())).mul(1.6));
      }
      if (f.feels > 1) {
        // One page a frame, at random: over a second every spark has felt the lanterns round it.
        const page = this.pages.read(hash(instanceIndex.add(this.u.frame.mul(131).toUint())).mul(this.shown).toInt(), AT).xyz;
        const away = p.xyz.sub(page);
        air.addAssign(away.div(max(dot(away, away), 4)).mul(22 * this.big));
      }
      v.addAssign(air.sub(v).mul(dt.mul(1.4).min(1)));
      p.addAssign(vec4(v.mul(dt), dt));
      const gone = p.w.greaterThan(9).or(p.y.lessThan(0.2)).or(p.y.greaterThan(tall * 1.2));
      If(gone, () => {
        const next = spot(instanceIndex.add(t.mul(60).toUint().mul(17)));
        p.assign(vec4(next, 0));
        was.element(instanceIndex).assign(next);
        v.assign(vec3(0));
      });
    })().compute(count);
    this.stage.renderer.compute(start);
    const geo = quads(count);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const at = pos.toAttribute();
    const to = cameraPosition.sub(at.xyz);
    const [right, up] = [normalize(cross(vec3(0, 1, 0), to)), vec3(0, 1, 0)];
    const own = hash(instanceIndex.add(5 * count));
    const real = own.mul(own).mul(0.07).add(0.03).mul(this.big);
    const size = max(real, length(to).mul(this.pixel).mul(1.1));
    const off = right.mul(positionGeometry.x).add(up.mul(positionGeometry.y)).mul(size);
    mat.positionNode = at.xyz.add(off);
    if (f.temporal) mat.mrtNode = mrt({ velocity: motion(at.xyz.add(off), (was.toAttribute()).add(off)) });
    const life = varying(smoothstep(0, 1.2, at.w).mul(smoothstep(9, 6, at.w)).mul(pow(real.div(size), 1.4)).mul(night ? sin(this.u.time.mul(own.mul(5).add(2)).add(own.mul(80))).mul(0.4).add(0.6) : 1));
    mat.colorNode = Fn(() => {
      const d = length(uv().sub(0.5)).mul(2);
      d.greaterThan(1).discard();
      return vec4((night ? vec3(5, 1.7, 0.4) : vec3(1.5, 1.05, 0.62)).mul(exp(d.mul(d).mul(-4))).mul(life), 1);
    })();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    this.scene.add(mesh);
    this.motes = { step: step_ as unknown as THREE.ComputeNode, mesh };
  }
  private shown = uniform(1);

  // --- Changes ---

  protected paint() {
    const { ctx, state, data, pages } = this;
    if (!this.cordMesh) return;
    const c = nodeColours(ctx.tokens, data, state.colourMode === "group");
    for (let i = 0; i < data.nodes.length; i++) {
      const peak = Math.max(c[3 * i], c[3 * i + 1], c[3 * i + 2], 1e-3); // the dye; how bright it is comes from the light
      pages.data.set([c[3 * i] / peak, c[3 * i + 1] / peak, c[3 * i + 2] / peak, 1], pages.slot(i, TINT));
    }
    const main = state.hover ?? state.selected;
    const hot = this.cordHot.array as Float32Array;
    for (let k = 0; k < data.pairs.length / 2; k++) hot[k] = main !== null && (data.pairs[2 * k] === main || data.pairs[2 * k + 1] === main) ? 1 : 0;
    this.cordHot.needsUpdate = true;
    this.glowIn = 0;
  }

  protected cut(nodes: number, links: number) {
    for (const m of [this.flames, ...this.mirrored]) (m.geometry as THREE.InstancedBufferGeometry).instanceCount = nodes;
    (this.cordMesh.geometry as THREE.InstancedBufferGeometry).instanceCount = links;
    this.cordMesh.visible = links > 0;
    this.shown.value = nodes;
    this.cordsAt = -1;
    this.glowIn = 0;
  }

  protected tick(dt: number) {
    const { camera } = this;
    this.shells.sort(this, this.height.value);
    this.hoops.sort(this, this.height.value);
    this.moveCords();
    if (this.glowIn-- <= 0) {
      this.shine();
      this.glowIn = 5;
    }
    this.pixel.value = this.rig.tall / Math.max(1, this.height.value);
    this.eye.value.copy(camera.position);
    camera.getWorldDirection(this.ahead.value);
    this.toWorld.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    // Lanterns skimming the lake, held or thrown, leave a wake.
    if (this.ripple && dt > 0) {
      const p = this.world.pos;
      for (let i = 0; i < Math.min(400, this.state.shownNodes); i++) if (p[3 * i + 1] < this.radius[i] * 1.5) this.drop(p[3 * i], p[3 * i + 2], this.radius[i] * 0.7, 0.12);
    }
  }

  protected before(renderer: THREE.WebGPURenderer) {
    const { camera, mirror, ripple } = this;
    if (this.motes && !this.state.reducedMotion) renderer.compute(this.motes.step);
    // The world as the lake sees it: from the camera's place mirrored in the water.
    mirror.fov = camera.fov * 1.12;
    mirror.aspect = camera.aspect;
    mirror.near = camera.near;
    mirror.far = camera.far;
    mirror.updateProjectionMatrix();
    mirror.layers.set(1);
    mirror.position.set(camera.position.x, -camera.position.y, camera.position.z);
    const [x, y, z] = this.rig.target;
    mirror.lookAt(x, -y, z);
    mirror.updateMatrixWorld();
    this.mirrorVP.value.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse);
    const share = [0.25, 0.34, 0.5, 0.5, 0.5][this.f.environment];
    const [w, h] = [Math.max(4, Math.round(this.height.value * camera.aspect * share)), Math.max(4, Math.round(this.height.value * share))];
    if (this.mirrorTarget.width !== w || this.mirrorTarget.height !== h) this.mirrorTarget.setSize(w, h);
    const [mrtWas, targetWas] = [renderer.getMRT(), renderer.getRenderTarget()];
    renderer.setMRT(null);
    if (ripple && !this.state.reducedMotion) {
      const list = ripple.list.array as THREE.Vector4[];
      const now = ripple.drops.splice(0, DROPS);
      list.forEach((v, k) => (now[k] ? v.copy(now[k]) : v.set(0, 0, 1, 0)));
      ripple.from.value = ripple.a.texture;
      renderer.setRenderTarget(ripple.b);
      ripple.quad.render(renderer);
      [ripple.a, ripple.b] = [ripple.b, ripple.a];
      ripple.seen.value = ripple.a.texture;
    }
    renderer.setRenderTarget(this.mirrorTarget);
    renderer.render(this.scene, mirror);
    renderer.setRenderTarget(targetWas);
    renderer.setMRT(mrtWas);
  }
}

// --- Geometry ---

function quads(n: number) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.instanceCount = n;
  return g;
}

const ids = (n: number) => new THREE.InstancedBufferAttribute(Float32Array.from({ length: n }, (_, i) => i), 1);

/** (angle, height) pairs over a lantern's skin, closer together where it folds. */
function shellGrid(round: number, up: number) {
  const p: number[] = [];
  for (let j = 0; j <= up; j++) {
    const v = j / up;
    for (let i = 0; i <= round; i++) p.push((2 * Math.PI * i) / round, v < 0.7 ? v * 1.2 : 0.84 + (0.16 * (v - 0.7)) / 0.3, 0);
  }
  const index: number[] = [];
  for (let j = 0; j < up; j++) for (let i = 0; i < round; i++) {
    const k = j * (round + 1) + i;
    index.push(k, k + 1, k + round + 1, k + 1, k + round + 2, k + round + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(index);
  return g;
}

/** One kind of thing per page, drawn with as much detail as its size on screen deserves, and not at all outside it. */
class Crowd {
  readonly meshes: THREE.Mesh[];
  private from: number[];
  private ids: THREE.InstancedBufferAttribute[];
  constructor(levels: { geometry: THREE.BufferGeometry; from: number }[], material: THREE.Material, n: number) {
    this.from = levels.map((l) => l.from);
    this.ids = levels.map(() => new THREE.InstancedBufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute);
    this.meshes = levels.map(({ geometry }, k) => {
      const g = new THREE.InstancedBufferGeometry();
      g.index = geometry.index;
      for (const [name, a] of Object.entries(geometry.attributes)) g.setAttribute(name, a);
      g.setAttribute("aId", this.ids[k]);
      g.instanceCount = 0;
      const m = new THREE.Mesh(g, material);
      m.frustumCulled = false;
      return m;
    });
  }
  sort(s: LanternStyle, height: number) {
    const count = this.from.map(() => 0);
    const seen = s.inView();
    for (const i of seen.ids) {
      const px = seen.px[i] * height;
      const k = this.from.findIndex((f) => px >= f);
      if (k >= 0) (this.ids[k].array as Float32Array)[count[k]++] = i;
    }
    this.meshes.forEach((m, k) => {
      (m.geometry as THREE.InstancedBufferGeometry).instanceCount = count[k];
      m.visible = count[k] > 0;
      this.ids[k].needsUpdate = true;
    });
  }
}
