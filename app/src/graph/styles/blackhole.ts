// Black hole: pages are young stars, each with its own disc of dust, in orbit round a hole that bends all light near it.
// The most linked and newest are nearest to it; each cluster keeps to its arc; a disc's colour = cluster or group.
// Every ray of light is looked up in one table (bend.ts), on the graphics card for the picture and on the CPU for
// clicks and names, so both agree. The disc's physics are from the textbook (Doppler and gravity shift of gas on
// circular orbits); no code is copied (docs/research/graph-realism.md). Dark only.
import * as THREE from "three/webgpu";
import { aim, buildBend, type Bend } from "../bend";
import { AT, LOOK, motion, TINT, TSL, WAS, type N } from "../nodes";
import { ids, quads } from "../parts";
import { separate, type Feel } from "../physics";
import { rng } from "../points";
import type { View } from "../rig";
import { milkyWay, starfield } from "../sky";
import { StageStyle } from "../stage";
import { cellTexture, noiseTexture } from "../textures";
import { nodeColours } from "../tokens";

const {
  Fn, If, Loop, abs, acos, atan, attribute, cameraPosition, cos, cross, dot, exp, float, fract, hash, instanceIndex,
  interleavedGradientNoise, length, log, log2, max, min, mix, mrt, normalize, positionGeometry, positionWorld, pow,
  screenCoordinate, select, sign, sin, smoothstep, sqrt, texture, uniform, varying, vec2, vec3, vec4, viewZToPerspectiveDepth,
} = TSL;
type V3 = [number, number, number];

const H = 12; // the horizon's radius in world units; the table counts in horizons
const EDGE = 3; // the disc's inner edge in horizons: closer in, no circular orbit is stable
const EC = 4 / 27;
const PI = Math.PI;

interface Path {
  ex: N;
  phi0: N;
  inward: N;
  falls: N;
  end: N;
}

/** bend.ts for shaders: the same axes, the same three tables. */
function lensing(t: Bend, float32: boolean) {
  const make = (data: Float32Array, w: number, h: number) => {
    const d = float32 ? data : Uint16Array.from(data, (v) => THREE.DataUtils.toHalfFloat(v));
    const x = new THREE.DataTexture(d as unknown as Float32Array<ArrayBuffer>, w, h, THREE.RedFormat, float32 ? THREE.FloatType : THREE.HalfFloatType);
    x.minFilter = x.magFilter = THREE.LinearFilter;
    x.needsUpdate = true;
    return x;
  };
  const [swept, radius, turn] = [make(t.swept, t.eSize, t.uSize), make(t.radius, t.eSize, t.phiSize), make(t.turn, t.eSize, 1)];
  const texel = (x: N, size: number) => x.clamp(0, 1).mul(size - 1).add(0.5).div(size);
  const look = (tex: THREE.Texture, x: N, y: N): N => texture(tex, vec2(x, y)).level(0).r;
  const eAxis = (e: N): N => {
    const s = sqrt(e.div(EC));
    const q = min(s, s.max(1e-20).reciprocal()).oneMinus();
    const d = q.mul(0.55).add(log(q.mul(1e6).add(1)).mul(0.45 / Math.log(1 + 1e6)));
    return texel(sign(s.sub(1)).mul(d).mul(0.5).add(0.5), t.eSize);
  };
  const uAxis = (e: N, u: N): N => {
    const eta = e.div(EC).clamp(0, 1);
    const k = 2 / 3 / Math.sqrt(3);
    const turning = eta.oneMinus().mul(k).mul(sqrt(eta)).add(eta.mul(float(2 / 3).sub(sqrt(eta.oneMinus()).mul(k)))).toVar();
    for (let i = 0; i < 2; i++) {
      const f = turning.mul(turning).mul(turning.sub(1)).add(eta.mul(EC));
      const most = min(turning, float(2 / 3).sub(turning)).mul(0.25);
      turning.subAssign(f.div(min(turning.mul(turning.mul(3).sub(2)), -1e-7)).clamp(most.negate(), most));
    }
    const below = sqrt(u.div(turning.max(1e-7)).oneMinus().max(0)).oneMinus().mul(0.75);
    return texel(below.add(sqrt(u.mul(3).sub(2).max(0)).mul(0.25)), t.uSize);
  };
  const phiAxis = (p: N): N => {
    const x = p.clamp(0, 4 * PI);
    return texel(log(x.div(0.04).add(1)).add(x.mul(0.4)).div(Math.log(1 + (4 * PI) / 0.04) + 0.4 * 4 * PI), t.phiSize);
  };
  /** The way of a ray from r0 that leaves at angle delta from the direction to the hole. */
  const path = (r0: N, delta: N): Path => {
    const u0 = r0.reciprocal();
    const s = sin(delta).max(1e-4);
    const e = u0.mul(u0).mul(u0.oneMinus()).div(s.mul(s)).toVar();
    const ex = eAxis(e).toVar();
    const inward = delta.lessThan(PI / 2);
    const falls = inward.and(e.greaterThan(EC));
    const half = look(turn, ex, float(0.5));
    const swept0 = look(swept, ex, uAxis(e, u0));
    const phi0 = select(inward.and(falls.not()), min(swept0, half), swept0).toVar();
    return { ex, phi0, inward, falls, end: select(inward, select(falls, 1e3, half.mul(2).sub(phi0)), phi0).toVar() };
  };
  /** 1 / r when it has swept psi round the hole. */
  const along = (p: Path, psi: N): N => {
    const phi = select(p.inward, min(p.phi0.add(psi), p.end.sub(psi)), p.phi0.sub(psi));
    return select(phi.lessThanEqual(0), 0, look(radius, p.ex, phiAxis(phi)));
  };
  return { path, along, textures: [swept, radius, turn] };
}

/** How thick the disc's gas is at r horizons: a dense edge that thins into a wide, faint skirt. */
const gas = (r: N, rim: number): N =>
  smoothstep(EDGE, EDGE + 0.5, r).mul(exp(r.sub(EDGE).mul(-2.6 / (rim - EDGE))).mul(0.95).add(smoothstep(rim * 2.6, rim * 0.7, r).mul(0.1)));

export class BlackHoleStyle extends StageStyle {
  private table!: Bend;
  private lens!: ReturnType<typeof lensing>;
  private noise!: THREE.Texture;
  private cells!: THREE.Texture;
  private few = 0;
  private outer = 200;
  private rim = 8;
  private order!: THREE.InstancedBufferAttribute;
  private suns!: THREE.Mesh;
  private streams!: THREE.Mesh;
  private streamPairs!: THREE.InstancedBufferAttribute;
  private eye = uniform(new THREE.Vector3(0, 0, 100)); // the camera, in horizons
  private pixel = uniform(0.001);

  protected async build() {
    const { data } = this;
    const nodes = data.nodes;
    const n = nodes.length;
    this.few = 1 - Math.min(1, n / 600);
    const { few } = this;
    this.rim = 9.5 - 3 * few;
    this.table = bendTable();
    const float32 = (this.stage.renderer as unknown as { hasFeature(f: string): boolean }).hasFeature("float32-filterable");
    this.lens = lensing(this.table, float32);
    this.lens.textures.forEach((t) => this.own(t));
    this.noise = this.own(noiseTexture());
    this.cells = this.own(cellTexture());

    const radius = Float32Array.from(nodes, (d) => (0.95 + 0.42 * Math.sqrt(d.links_in)) * (1 + 1.1 * few));
    const { home, turning } = this.orbits(radius);
    this.outer = 0;
    for (let i = 0; i < n; i++) this.outer = Math.max(this.outer, Math.hypot(home[3 * i], home[3 * i + 2]));
    const feel: Feel = {
      homeHz: 0.2, homeDamping: 0.42, linkHz: 0.25, drag: 0.5, gap: 0.8, most: 240, core: H * 2.1,
      // Each cluster turns as one, or it would be torn apart; the gas between them shears freely.
      home: (i, t, out) => {
        const [x, y, z, a] = [home[3 * i], home[3 * i + 1], home[3 * i + 2], t * turning[i]];
        const [c, s] = [Math.cos(a), Math.sin(a)];
        out[0] = x * c + z * s;
        out[1] = y;
        out[2] = z * c - x * s;
      },
    };
    this.makeWorld({ home, radius, pairs: data.pairs, mass: Float32Array.from(radius, (r) => Math.sqrt(r / 1.5)) }, feel);
    this.camera.near = 1;
    this.camera.far = 9000;
    this.glow = { strength: 0.16, radius: 0.35, threshold: 1.5 };
    this.bokeh = 14;
    this.makeHole();
    this.makeSuns(n);
    this.makeStreams();
    if (this.f.decoration > 0.2) this.makeSparks();
  }

  /** Most linked and newest nearest to the hole, on a log scale; each cluster on an arc as wide as its share. */
  private orbits(radius: Float32Array) {
    const { data, few } = this;
    const { nodes } = data;
    const n = nodes.length;
    const rank = new Float32Array(n);
    [...nodes.keys()].sort((a, b) => nodes[b].links_in - nodes[a].links_in).forEach((i, k) => (rank[i] = 1 - k / Math.max(1, n - 1)));
    const members = new Map<number, number[]>();
    data.clusterOf.forEach((c, i) => members.set(c, [...(members.get(c) ?? []), i]));
    const r = rng(3);
    const [inner, outer] = [H * (5.4 + 1.6 * few), H * (8 + 5 * few + 0.85 * Math.sqrt(n))];
    const home = new Float32Array(3 * n);
    const turning = new Float32Array(n);
    let start = 0.6;
    for (const list of members.values()) {
      const arc = (list.length / n) * 2 * PI;
      const tilt = 0.12 * r.normal();
      let mean = 0;
      for (const i of list) {
        const score = 0.6 * rank[i] + 0.4 * data.age[i];
        const d = inner * Math.exp(Math.log(outer / inner) * (1 - score) ** 0.85) * (0.97 + 0.06 * r.u());
        const a = start + arc * (0.1 + 0.8 * r.u());
        home.set([d * Math.cos(a), r.normal() * (1.5 + d * 0.03) + d * 0.3 * tilt, d * Math.sin(a)], 3 * i);
        mean += d / list.length;
      }
      for (const i of list) turning[i] = 0.42 / (mean / H) ** 1.5;
      start += arc;
    }
    separate(home, radius, n > 150 ? 1 : 5, [1, 0, 1]);
    return { home, turning };
  }

  protected homeView(): View {
    // Low over the disc; every orbit while there are few, else from inside the outer ones.
    const reach = Math.max(H * 7, this.outer) * (0.42 + 0.68 * this.few);
    const tx = (this.rig.tall / 2) * Math.min(1, this.camera.aspect / 1.35);
    return { target: [0, 0, 0], dist: Math.max((reach / tx) * 0.95, H * 10), theta: 0.35, phi: 1.4 };
  }
  protected viewOf(i: number): View {
    const p = this.at(i);
    // From outside and a little above, so the hole is behind the page.
    return { target: p, dist: this.radius[i] * 12 + 10, theta: Math.atan2(p[0], p[2]) + 0.42, phi: 1.32 };
  }
  protected birthplace(i: number): V3 {
    const h = this.at(i);
    const k = (this.outer * 1.5) / Math.max(1, Math.hypot(...h));
    return [h[0] * k, h[1] + 0.1 * this.outer, h[2] * k]; // it falls in from far outside
  }

  // --- Light ---

  /** Where something at `p` (world) appears from the camera: xyz, and how much of its light the disc lets through. */
  private image(p: N): N {
    const { lens, rim } = this;
    return Fn(() => {
      const at = p.div(H).toVar();
      const [r0, r1] = [length(this.eye).max(1.6), length(at).max(1.2)];
      const up = this.eye.div(r0).toVar();
      const to = at.div(r1);
      const psi = acos(dot(up, to).clamp(-1, 1)).toVar();
      const side = normalize(to.sub(up.mul(dot(up, to))).add(vec3(1e-6, 0, 1e-6))).toVar();
      const u1 = r1.reciprocal();
      const [lo, hi] = [float(0).toVar(), float(PI).toVar()];
      Loop(15, () => {
        const mid = lo.add(hi).mul(0.5).toVar();
        const near = lens.along(lens.path(r0, mid), psi).greaterThan(u1);
        lo.assign(select(near, mid, lo));
        hi.assign(select(near, hi, mid));
      });
      const delta = lo.add(hi).mul(0.5).toVar();
      const dir = side.mul(sin(delta)).sub(up.mul(cos(delta)));
      // Does the ray go through the disc before it gets there?
      const cut = atan(up.y.negate().div(side.y.add(select(side.y.lessThan(0), -1e-5, 1e-5)))).toVar();
      cut.assign(select(cut.lessThan(0), cut.add(PI), cut));
      const thick = gas(lens.along(lens.path(r0, delta), cut).max(1e-3).reciprocal(), rim);
      const seen = select(cut.lessThan(psi.sub(0.01)), thick.mul(1.15).clamp(0, 0.92).oneMinus(), 1);
      return vec4(this.eye.add(dir.mul(length(at.sub(this.eye)))).mul(H), seen);
    })();
  }

  /** The disc's light and thickness: gas on circular orbits, at `spot` in the disc's plane and `y` half-thicknesses off it. */
  private disc(r: N, angle: N, y: N, spin: N, wide: N, relief: N): N {
    const { rim } = this;
    const m = this.f.material;
    const t = this.u.time;
    const s = this.streaks(r, angle, y, wide).toVar();
    const body = gas(r, rim);
    const cloud = pow(smoothstep(0.32, 0.7, s), 1.5).mul(1.5).add(0.05);
    // Redshift: gravity, and the gas coming or going at a good share of the speed of light.
    const omega = r.pow(-1.5).mul(0.7071);
    const shift = sqrt(r.reciprocal().mul(-1.5).add(1).max(0.02)).div(omega.mul(spin).add(1).max(0.2));
    // Hot knots, torn out along the orbit as they go round.
    const knots = m >= 4 ? smoothstep(0.66, 0.84, texture(this.noise, vec2(angle.add(r.pow(-1.5).mul(2.5).mul(t)).div(6.28319).mul(1), r.mul(0.33))).level(1).a) : float(0);
    const heat = pow(r.reciprocal().mul(EDGE + 0.4), 0.72).mul(mix(1, shift, 0.8)).mul(s.mul(0.36).add(0.84)).mul(knots.mul(0.3).add(1));
    const hue = mix(
      mix(vec3(0.5, 0.1, 0.022), vec3(1, 0.36, 0.085), smoothstep(0.2, 0.6, heat)),
      mix(vec3(1, 0.7, 0.4), vec3(0.95, 0.95, 1), smoothstep(1, 1.55, heat)), smoothstep(0.55, 1.12, heat));
    const light = hue.mul(min(pow(heat, 3.3).mul(3.1).mul(pow(shift, 1.9)), 4).add(0.035)).mul(cloud.mul(0.75).add(0.25)).mul(relief);
    return vec4(light, body.mul(cloud));
  }

  /** The pattern of the gas, about 0..1. */
  private streaks(r: N, angle: N, y: N, wide: N): N {
    const m = this.f.material;
    const t = this.u.time;
    const speed = r.pow(-1.5).mul(2.7);
    const one = (offset: number): N => {
      const age = fract(t.div(16).add(offset));
      const a = angle.add(speed.mul(age.mul(16).add(5))).div(6.28319);
      // How many texels a pixel covers, across the streaks: finer than that would only sparkle.
      const lod = (k: number) => log2(wide.mul(256 * k)).sub(this.f.temporal ? 1.2 : 0).clamp(0, 7);
      const at = (n: number, k: number, ch: "r" | "g" | "b" | "a"): N => texture(this.noise, vec2(a.mul(n).add(offset + k).add(y.mul(0.02)), r.mul(k).add(y.mul(0.02 + 0.085 * k)))).level(lod(k))[ch];
      let s = at(2, 0.17, "r").mul(0.55).add(at(3, 0.61, "g").mul(0.45));
      if (m >= 2) s = s.add(at(5, 1.9, "b").sub(0.5).mul(0.5));
      if (m >= 3) s = s.add(at(8, 5.3, "a").sub(0.5).mul(0.44));
      return s.mul(age.sub(0.5).abs().mul(-2).add(1)); // two patterns take turns, or the shear would wind them up for ever
    };
    return one(0).add(one(0.5));
  }

  /** The whole background: for every pixel, where its ray goes, what gas it meets, and which part of the sky it ends in. */
  private makeHole() {
    const { lens, f, rim } = this;
    const layers = [1, 1, 3, 4, 6][f.material];
    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
    mat.positionNode = positionGeometry.add(cameraPosition);
    const result = Fn(() => {
      const dir = normalize(positionWorld.sub(cameraPosition)).toVar();
      const r0 = length(this.eye).max(1.6).toVar();
      const up = this.eye.div(r0).toVar();
      const toHole = dot(dir, up).negate().clamp(-1, 1);
      const side = normalize(dir.add(up.mul(toHole)).add(vec3(1e-6, 0, 0))).toVar();
      const delta = acos(toHole).toVar();
      const way = lens.path(r0, delta);
      const u0 = r0.reciprocal();
      const b = sin(delta).mul(r0).div(sqrt(u0.oneMinus())).toVar(); // how far off the middle it aims
      const spin = b.mul(cross(up, side).y).toVar(); // its turning about the disc's axis, against the light's own way
      const [sum, open, far] = [vec3(0).toVar(), float(1).toVar(), float(0).toVar()];

      // Where it meets the disc's plane, over and over: the disc, then its underside bent round, then the thin ring.
      const cut = atan(up.y.negate().div(side.y.add(select(side.y.lessThan(0), -1e-5, 1e-5)))).toVar();
      cut.assign(select(cut.lessThan(0), cut.add(PI), cut));
      const steep = length(vec2(up.y, side.y)).max(0.02);
      const jitter = f.temporal ? interleavedGradientNoise(screenCoordinate.xy.add(this.u.frame.mul(5.588))) : float(0.5);
      for (let k = 0; k < 3; k++) {
        const psi0 = cut.add(k * PI);
        If(psi0.lessThan(way.end).and(open.greaterThan(0.02)), () => {
          const u = lens.along(way, psi0).toVar();
          const r = u.max(1e-3).reciprocal().toVar();
          If(r.greaterThan(EDGE - 0.6).and(r.lessThan(rim * 2.7)), () => {
            const thick = r.mul(layers > 1 ? 0.017 : 0.012);
            const reach = min(thick.div(r.mul(steep)), 0.34).mul(1.7);
            const wideAt = (r: N): N => this.pixel.mul(r.add(r0)).mul(max(1, abs(dir.y).add(0.12).reciprocal().mul(0.35)));
            // Its ridges are lit from the inside, where the light is.
            const relief = float(1).toVar();
            if (f.material >= 3) {
              const spot = up.mul(cos(psi0)).add(side.mul(sin(psi0)));
              const at = (r: N): N => this.streaks(r, atan(spot.x, spot.z), float(0), wideAt(r));
              relief.assign(at(r).sub(at(r.sub(0.05))).mul(5).clamp(-0.55, 0.9).add(1));
            }
            for (let j = 0; j < layers; j++) {
              const s = layers > 1 ? jitter.add(j).div(layers).mul(2).sub(1) : float(0);
              const psi = psi0.add(s.mul(reach));
              const rr = layers > 1 ? lens.along(way, psi).max(1e-3).reciprocal() : r;
              const spot = up.mul(cos(psi)).add(side.mul(sin(psi))).mul(rr);
              const y = spot.y.div(thick);
              const g = this.disc(length(spot.xz), atan(spot.x, spot.z), y, spin, wideAt(rr), relief);
              const a = g.w.mul(exp(y.mul(y).mul(-1.1))).mul(layers > 1 ? 3.4 / layers : 1.35).clamp(0, 0.97);
              sum.addAssign(g.xyz.mul(a).mul(open));
              open.mulAssign(a.oneMinus());
            }
            if (k === 0) far.assign(select(open.lessThan(0.6), length(up.mul(cos(psi0)).add(side.mul(sin(psi0))).mul(r).sub(this.eye)).mul(H), 0));
          });
        });
      }
      // The sky, from wherever the ray ends up going.
      const last = up.mul(cos(way.end)).add(side.mul(sin(way.end)));
      const stars = starfield(last, this.pixel.mul(1.1), () => float(1), f.environment ? 3 : 2).mul(1.3);
      const sky = (f.environment ? stars.add(milkyWay(last, this.noise, [0.42, 0.82, -0.38]).mul([0, 0.018, 0.026, 0.036, 0.044][f.environment])) : stars).add(vec3(0.0007, 0.0009, 0.0017));
      sum.addAssign(select(way.falls, vec3(0), sky).mul(open));
      return vec4(sum, far);
    })().toVar();
    mat.colorNode = vec4(result.xyz, 1);
    const { near, far } = this.camera;
    // A soft lens needs to know how far away the disc is; the sky is at the end of the world.
    mat.depthNode = viewZToPerspectiveDepth(select(result.w.greaterThan(0), result.w, far * 0.99).negate(), float(near), float(far));
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(4000, 32, 24), mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -10;
    this.scene.add(mesh);
  }

  // --- Pages ---

  /** A young star with the disc of dust and gas it was born from, tilted its own way, with rings and gaps. */
  private makeSuns(n: number) {
    const { f, noise, cells } = this;
    const m = f.material;
    const layers = [1, 1, 3, 5, 7][m];
    const geo = quads(n);
    geo.setAttribute("aId", (this.order = ids(n)));
    this.order.setUsage(THREE.DynamicDrawUsage);
    // Always drawn, and its distance kept, so the lens focuses on it and not on the sky behind it.
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthFunc: THREE.AlwaysDepth });
    over(mat);
    const id = attribute("aId", "float");
    const [at, was, look] = [this.pages.read(id, AT), this.pages.read(id, WAS), this.pages.read(id, LOOK)];
    const seen = varying(this.image(at.xyz));
    const to = normalize(cameraPosition.sub(seen.xyz));
    const x0 = normalize(cross(vec3(0, 1, 0), to));
    const y0 = cross(to, x0);
    const WIDE = 2.9;
    const real = look.z.mul(at.w);
    const size = max(real, length(cameraPosition.sub(seen.xyz)).mul(this.pixel).mul(0.7));
    const off = x0.mul(positionGeometry.x).add(y0.mul(positionGeometry.y)).mul(size).mul(WIDE);
    mat.positionNode = seen.xyz.add(off);
    if (f.temporal) mat.mrtNode = mrt({ velocity: motion(seen.xyz.add(off), this.image(was.xyz).xyz.add(off)) });
    // The disc's axis: never quite upright, so there's always some of its face to see; a throw tips it over.
    const round = look.w.mul(6.28319);
    const speed = at.xyz.sub(was.xyz).div(this.u.dt.max(1e-3));
    const axis = normalize(vec3(cos(round), 1.35, sin(round)).add(speed.sub(speed.clamp(-9, 9)).mul(0.03)));
    const n0 = vec3(dot(axis, x0), dot(axis, y0), dot(axis, to));
    const vAxis = varying(n0.mul(select(n0.z.lessThan(0), -1, 1)));
    const vHole = varying(vec3(dot(at.xyz, x0), dot(at.xyz, y0), dot(at.xyz, to)).div(length(at.xyz)).negate());
    const tint = varying(this.pages.read(id, TINT).xyz);
    const own = varying(vec4(look.x, look.y, look.w, real.div(size)));
    const px = varying(this.pixel.mul(length(cameraPosition.sub(seen.xyz))).div(size.max(1e-3)));
    const quad = varying(positionGeometry.xy);
    const t = this.u.time;
    mat.colorNode = Fn(() => {
      const p = quad.mul(WIDE).toVar(); // in page radii
      const d = length(p).toVar();
      d.greaterThan(WIDE).discard();
      const [level, flare, seed, grow] = [own.x, own.y, own.z, own.w];
      const CORE = 0.4;
      const lit = mix(0.16, 1, smoothstep(0.3, 1, level)).add(level.sub(1).max(0).mul(0.3));
      const N0 = normalize(vAxis).toVar();
      const nz = N0.z.max(0.06);
      const ball = sqrt(float(CORE * CORE).sub(d.mul(d)).max(0)).toVar();
      const isBall = d.lessThan(CORE);
      const e1 = normalize(cross(N0, vec3(0.31, 0.94, 0.1)));
      const e2 = cross(N0, e1);
      const jitter = f.temporal ? interleavedGradientNoise(screenCoordinate.xy.add(this.u.frame.mul(5.588))) : float(0.5);
      const lod = (k: number) => log2(px.mul(256 * k).div(nz.add(0.25))).sub(f.temporal ? 1 : 0).clamp(0, 7);

      // The disc in thin slices from its far face to its near one. [front of the star, behind it]
      const [sum, open] = [vec3(0).toVar(), float(1).toVar()];
      const [sumB, openB] = [vec3(0).toVar(), float(1).toVar()];
      for (let k = layers - 1; k >= 0; k--) {
        const h = layers > 1 ? jitter.add(k).div(layers).mul(2).sub(1) : float(0); // 1 = nearest to the eye
        const lift = h.mul(0.09);
        const z = lift.sub(dot(p, N0.xy)).div(nz).toVar();
        const q = vec3(p, z);
        const r = length(q.sub(N0.mul(lift))).toVar();
        const flat = lift.div(r.mul(0.075).max(0.02)); // it flares outwards
        const a = atan(dot(q, e1), dot(q, e2)).add(seed.mul(40));
        const spin = r.max(0.3).pow(-1.5).mul(t.mul(0.05).add(4)); // wound up by its own turning
        const turn = a.add(spin).div(6.28319);
        const ring = texture(noise, vec2(turn.mul(1).add(seed.mul(7.7)), r.mul(0.62).add(seed))).level(lod(0.62)).r;
        const fine = texture(noise, vec2(turn.mul(2), r.mul(1.5).add(seed.mul(3)))).level(lod(1.5)).g;
        const grain = m >= 2 ? texture(noise, vec2(turn.mul(4), r.mul(4.1))).level(lod(4.1)).b : float(0.5);
        // Rings that newborn planets have swept clean, at places of its own.
        const lane = (at: N, wide: number): N => { const v = r.sub(at).div(wide); return exp(v.mul(v).negate()).oneMinus(); };
        const swept = lane(seed.mul(0.45).add(1.0), 0.06).mul(lane(seed.mul(-0.5).add(1.95), 0.085));
        const gaps = smoothstep(0.4, 0.62, ring.mul(0.45).add(fine.mul(0.55))).mul(swept);
        const body = smoothstep(0.5, 0.62, r).mul(smoothstep(2.8, 1.35, r.add(ring.sub(0.5).mul(1.5))));
        const dust = m >= 3 ? texture(noise, vec2(turn.mul(9), r.mul(9.7))).level(lod(9.7)).a : float(0.5);
        const dense = body.mul(exp(flat.mul(flat).mul(-1.2))).mul(gaps.mul(0.93).add(0.07)).mul(mix(0.5, 1.4, grain)).mul(mix(0.6, 1.4, dust));
        const alpha = exp(dense.mul(-4.6 / layers).div(nz.add(0.3))).oneMinus();
        // Lit by its own star, which grazes the surface, and a little by the great disc.
        const star = float(1).div(r.mul(r).mul(1.25).add(0.2));
        const above = h.mul(0.5).add(0.62);
        const from = dot(normalize(q), vHole).mul(0.5).add(0.5);
        const light = tint.mul(star.mul(above).mul(1.5).add(0.02)).mul(mix(0.1, 1.35, smoothstep(0.25, 0.75, grain.mul(0.35).add(fine.mul(0.4)).add(dust.mul(0.25)))))
          .add(mix(tint, vec3(1, 0.9, 0.78), 0.65).mul(smoothstep(0.85, 0.5, r)).mul(0.9)) // the hot inner edge
          .add(tint.mul(vec3(1, 0.62, 0.36)).mul(from.mul(from)).mul(0.12));
        const front = isBall.not().or(z.greaterThan(ball));
        const inner = isBall.and(z.lessThan(0)); // hidden by the star
        const w = alpha.mul(select(inner, 0, 1));
        const [wf, wb] = [w.mul(select(front, 1, 0)), w.mul(select(front, 0, 1))];
        sum.assign(sum.mul(wf.oneMinus()).add(light.mul(wf)));
        open.mulAssign(wf.oneMinus());
        sumB.assign(sumB.mul(wb.oneMinus()).add(light.mul(wb)));
        openB.mulAssign(wb.oneMinus());
      }

      // The star: a net of bright cells with dark borders, darker towards the rim, and a thin corona.
      const h = ball.div(CORE);
      const face3 = vec3(p.div(CORE), h);
      const turn = t.mul(0.05).add(seed.mul(20));
      const skin = vec2(atan(face3.x, face3.z.add(1e-3)).div(3.14159).add(turn.mul(0.3)), face3.y.mul(0.5));
      const net = m >= 2
        ? texture(cells, skin.mul(vec2(1, 0.9)).add(seed)).r.mul(0.5).add(texture(cells, skin.mul(vec2(1.7, 1.5)).add(t.mul(0.004))).g.mul(0.5))
        : float(0.55);
      const face = mix(tint, vec3(1, 0.95, 0.88), h.mul(0.5).add(0.2)).mul(h.mul(0.95).add(0.3)).mul(mix(0.22, 1.1, smoothstep(0.06, 0.6, net))).mul(1.6);
      const disc = smoothstep(px.mul(1.2), px.mul(-1.2), d.sub(CORE)).toVar();
      const ray = m >= 1 ? texture(noise, vec2(atan(p.x, p.y).div(6.28319).mul(3).add(seed), t.mul(0.01).add(d.mul(0.05)))).level(1).r : float(0.5);
      const glare = mix(tint, vec3(1, 0.93, 0.85), 0.45).mul(exp(d.sub(CORE).max(0).mul(-5.5)).sub(0.02).max(0)).mul(ray.mul(0.9).add(0.2)).mul(0.55);
      const star = mix(sumB, face.mul(flare.mul(1.2).add(1)), disc).add(glare.mul(disc.oneMinus()).mul(flare.mul(2).add(1)));
      const light = star.mul(open).add(sum.mul(flare.mul(0.9).add(1)));
      const solid = mix(open.mul(openB), 0, disc).oneMinus().toVar();
      solid.add(glare.x).add(glare.z).lessThan(0.004).discard();
      const k = lit.mul(seen.w).mul(grow.mul(grow));
      return vec4(light.mul(k), solid.mul(min(seen.w.mul(grow), 1)).mul(mix(0.75, 1, smoothstep(0.3, 0.9, level))));
    })();
    this.suns = new THREE.Mesh(geo, mat);
    this.suns.frustumCulled = false;
    this.suns.renderOrder = 4;
    this.scene.add(this.suns);
  }

  // --- Links ---

  /** The open page's links: gas drawn from one star to the other, round the hole and bent like all light. */
  private makeStreams() {
    const { f, noise } = this;
    const parts = [24, 36, 56][f.links - 1];
    const strip = new THREE.PlaneGeometry(1, 2, parts, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = strip.index;
    geo.setAttribute("position", strip.attributes.position);
    this.streamPairs = new THREE.InstancedBufferAttribute(new Float32Array(2 * MOST_STREAMS), 2);
    geo.setAttribute("aPair", this.streamPairs);
    geo.instanceCount = 0;
    const pair = attribute("aPair", "vec2");
    const read = (id: N) => this.pages.read(id, AT).xyz;
    const [a, b] = [read(pair.x), read(pair.y)];
    const s = fract(pair.x.mul(0.371).add(pair.y.mul(0.717)));
    const way = (t: N): N => {
      const p = mix(a, b, t).add(normalize(cross(vec3(0, 1, 0), a.sub(b)).add(vec3(0, 1e-3, 0))).mul(sin(t.mul(PI)).mul(1.5)));
      const want = mix(length(a), length(b), t); // it keeps its distance from the hole
      const sag = sin(t.mul(PI)).mul(sin(t.mul(9).add(s.mul(40)).add(this.u.time.mul(0.3)))).mul(1.4);
      return p.div(length(p).max(1)).mul(want).add(vec3(0, sag, 0));
    };
    const t = positionGeometry.x.add(0.5);
    const now = this.image(way(t));
    const next = this.image(way(t.add(0.01))).xyz;
    const to = cameraPosition.sub(now.xyz);
    const side = normalize(cross(next.sub(now.xyz).add(vec3(1e-5, 0, 0)), to));
    const swell = this.pages.read(pair.x, LOOK).z.mul(exp(t.mul(-9))).add(this.pages.read(pair.y, LOOK).z.mul(exp(t.oneMinus().mul(-9)))).mul(0.24).add(0.13);
    const wide = max(swell, length(to).mul(this.pixel).mul(1.6));
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthFunc: THREE.AlwaysDepth, side: THREE.DoubleSide });
    over(mat);
    mat.positionNode = now.xyz.add(side.mul(positionGeometry.y).mul(wide));
    if (f.temporal) mat.mrtNode = mrt({ velocity: motion(now.xyz) });
    const v = varying(vec4(t, positionGeometry.y, length(b.sub(a)), s));
    const [ta, tb, seen] = [varying(this.pages.read(pair.x, TINT).xyz), varying(this.pages.read(pair.y, TINT).xyz), varying(now.w)];
    mat.colorNode = Fn(() => {
      const flow = v.x.mul(v.z).mul(0.045);
      const n = texture(noise, vec2(flow.sub(this.u.time.mul(0.06)), v.y.mul(0.09).add(v.w))).r.mul(0.6)
        .add(texture(noise, vec2(flow.mul(2.7).sub(this.u.time.mul(0.11)), v.y.mul(0.3).add(v.w.mul(3)))).g.mul(0.4));
      const edge = exp(v.y.mul(v.y).mul(-3.2)).mul(smoothstep(1, 0.7, abs(v.y)));
      const thread = smoothstep(0.4, 0.66, n.add(edge.mul(0.1))).mul(edge).toVar();
      edge.lessThan(0.08).discard();
      const c = mix(ta, tb, smoothstep(0.15, 0.85, v.x));
      return vec4(mix(c, vec3(1, 0.95, 0.88), edge.mul(0.12)).mul(thread.mul(0.55).add(edge.mul(0.07))).mul(seen), thread.mul(0.4).mul(seen));
    })();
    this.streams = new THREE.Mesh(geo, mat);
    this.streams.frustumCulled = false;
    this.streams.renderOrder = 3;
    this.scene.add(this.streams);
  }

  /** Glowing grit on its own fast orbits: what shows that everything here is falling round the hole. */
  private makeSparks() {
    const { f } = this;
    const count = Math.round(1700 * f.decoration);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending });
    const own = vec4(hash(instanceIndex), hash(instanceIndex.add(count)), hash(instanceIndex.add(2 * count)), hash(instanceIndex.add(3 * count)));
    const r = pow(own.x, 1.35).mul(this.outer * 1.25 - H * 3.4).add(H * 3.4);
    const w = r.div(H).pow(-1.5).mul(0.9);
    const where = (t: N): N => {
      const a = own.y.mul(6.28319).add(t.mul(w).negate());
      const p = vec3(sin(a).mul(r), own.z.sub(0.5).mul(own.w.sub(0.5)).mul(r).mul(0.32), cos(a).mul(r));
      if (!f.feels) return p;
      // The pointer drags the gas along with it.
      const from = p.sub(this.u.breezeAt);
      const off = from.sub(this.u.breezeTo.mul(dot(from, this.u.breezeTo)));
      return p.add(this.u.breeze.mul(exp(dot(off, off).div(-((this.outer * 0.16) ** 2)))).mul(0.22));
    };
    const now = this.image(where(this.u.time));
    const then = f.temporal ? this.image(where(this.u.time.sub(this.u.dt))).xyz : now.xyz;
    const to = cameraPosition.sub(now.xyz);
    const x = normalize(cross(vec3(0, 1, 0), to));
    const real = pow(own.w, 6).mul(0.13).add(0.03);
    const size = max(real, length(to).mul(this.pixel).mul(0.8));
    mat.positionNode = now.xyz.add(x.mul(positionGeometry.x).add(normalize(cross(to, x)).mul(positionGeometry.y)).mul(size));
    if (f.temporal) mat.mrtNode = mrt({ velocity: motion(now.xyz, then) });
    // One right in front of the camera would be a ball.
    const near = smoothstep(0.003, 0.0012, real.div(length(to)));
    const v = varying(vec4(positionGeometry.xy, now.w.mul(pow(real.div(size), 1.2)).mul(near), own.w));
    const heat = varying(smoothstep(H * 16, H * 3, r));
    mat.colorNode = Fn(() => {
      const d = length(v.xy);
      const c = mix(vec3(0.85, 0.42, 0.2), vec3(1, 0.86, 0.7), heat.mul(0.6).add(v.w.mul(0.4)));
      return vec4(c.mul(smoothstep(1, 0.1, d)).mul(v.z).mul(1.6), 1);
    })();
    const mesh = new THREE.Mesh(quads(count), mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    this.scene.add(mesh);
  }

  // --- Changes ---

  protected paint() {
    if (!this.suns) return;
    const { ctx, state, data, pages } = this;
    const c = nodeColours(ctx.tokens, data, state.colourMode === "group");
    for (let i = 0; i < data.nodes.length; i++) {
      const peak = Math.max(c[3 * i], c[3 * i + 1], c[3 * i + 2], 1e-3);
      pages.data.set([c[3 * i] / peak, c[3 * i + 1] / peak, c[3 * i + 2] / peak, 1], pages.slot(i, TINT));
    }
    this.showStreams();
  }

  private showStreams() {
    const { state, data } = this;
    const main = state.hover ?? state.selected;
    const out = this.streamPairs.array as Float32Array;
    let n = 0;
    if (main !== null) for (let k = 0; k < state.shownLinks && n < MOST_STREAMS; k++) {
      if (data.pairs[2 * k] !== main && data.pairs[2 * k + 1] !== main) continue;
      out.set([data.pairs[2 * k], data.pairs[2 * k + 1]], 2 * n++);
    }
    (this.streams.geometry as THREE.InstancedBufferGeometry).instanceCount = n;
    this.streams.visible = n > 0;
    this.streamPairs.needsUpdate = true;
  }

  protected cut(nodes: number) {
    (this.suns.geometry as THREE.InstancedBufferGeometry).instanceCount = nodes;
    this.showStreams();
  }

  protected tick() {
    const { camera, state } = this;
    this.pixel.value = this.rig.tall / Math.max(1, this.height.value);
    this.eye.value.copy(camera.position).divideScalar(H);
    // Farthest first: they lie over each other like veils.
    const p = this.world.pos;
    const { x, y, z } = camera.position;
    const far = new Float32Array(state.shownNodes);
    for (let i = 0; i < far.length; i++) far[i] = (p[3 * i] - x) ** 2 + (p[3 * i + 1] - y) ** 2 + (p[3 * i + 2] - z) ** 2;
    const list = Array.from(far.keys()).sort((a, b) => far[b] - far[a]);
    (this.order.array as Float32Array).set(list);
    this.order.needsUpdate = true;
  }

  // --- Clicks and names go by the light, too ---

  protected seenAt(i: number): V3 {
    const p = new THREE.Vector3(...this.at(i)).divideScalar(H);
    const eye = this.camera.position.clone().divideScalar(H);
    const [r0, r1] = [Math.max(1.6, eye.length()), Math.max(1.2, p.length())];
    const up = eye.clone().normalize();
    const to = p.clone().normalize();
    const c = THREE.MathUtils.clamp(up.dot(to), -1, 1);
    const side = to.addScaledVector(up, -c);
    if (side.lengthSq() < 1e-12) return this.at(i);
    const delta = aim(this.table, r0, r1, Math.acos(c));
    const dir = side.normalize().multiplyScalar(Math.sin(delta)).addScaledVector(up, -Math.cos(delta));
    return eye.addScaledVector(dir, p.distanceTo(eye.clone())).multiplyScalar(H).toArray() as V3;
  }

  pick(x: number, y: number): number | null {
    // Bending moves a page straight away from the hole on screen, so only pages on this side of it can be here.
    const { w, h } = this.size;
    const flat = (v: THREE.Vector3) => {
      const q = v.applyMatrix4(this.camera.matrixWorldInverse);
      return q.z > -this.camera.near ? null : [((-q.x / q.z / this.rig.tall / (w / h)) * 2 + 1) * 0.5 * w, (1 + (q.y / q.z / this.rig.tall) * 2) * 0.5 * h, h / (-q.z * this.rig.tall)];
    };
    const mid = flat(new THREE.Vector3());
    let [best, least, over, front] = [null as number | null, 14, null as number | null, Infinity];
    for (let i = 0; i < this.state.shownNodes; i++) {
      if (mid) {
        const q = flat(new THREE.Vector3(...this.at(i)));
        if (q) {
          const [ax, ay, bx, by] = [q[0] - mid[0], q[1] - mid[1], x - mid[0], y - mid[1]];
          const l = Math.hypot(ax, ay);
          if (l > 1 && Math.abs(ax * by - ay * bx) / l > 16 + 1.5 * this.radius[i] * q[2]) continue;
        }
      }
      const p = this.project(i);
      if (!p) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < p.r * 0.9 && this.radius[i] / p.r < front) [over, front] = [i, this.radius[i] / p.r];
      if (d < least) [best, least] = [i, d];
    }
    return over ?? best;
  }
}

const MOST_STREAMS = 400;
let kept: Bend | null = null;
const bendTable = () => (kept ??= buildBend()); // 70 ms, the same for every graph

/** Light that has the shade it casts worked into it already: added on top of what's left of the light behind. */
function over(mat: THREE.Material) {
  mat.blending = THREE.CustomBlending;
  mat.blendSrc = THREE.OneFactor;
  mat.blendDst = THREE.OneMinusSrcAlphaFactor;
}

