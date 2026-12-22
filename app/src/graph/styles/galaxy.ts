// Galaxy: a spiral seen from close by. Clusters are stretches of its arms, the largest nearest to the core; inside a
// cluster older pages sit further in. A page is a star that has blown a hollow into the cloud it was born from; the
// cloud's colour = cluster or group, the star's size = links. The gas is a real volume, with the dust lanes on the
// inner edges of the arms. Pages and arms turn as one, as the arms of real galaxies do; the small stars overtake them,
// faster the nearer to the core (docs/research/graph-realism.md, no code copied). Dark only.
import * as THREE from "three/webgpu";
import { AT, LOOK, motion, TINT, TSL, WAS, type N } from "../nodes";
import { ids, over, quads, Threads } from "../parts";
import { separate, type Feel } from "../physics";
import { rng } from "../random";
import type { View } from "../rig";
import { farGalaxies, milkyWay, starfield, sunSkin } from "../sky";
import { StageStyle } from "../stage";
import { cellTexture, noiseTexture } from "../textures";
import { nodeColours } from "../tokens";

const {
  Break, Fn, If, Loop, abs, atan, attribute, cameraPosition, cos, cross, dot, exp, float, hash, instanceIndex,
  interleavedGradientNoise, length, log2, max, min, mix, mrt, normalize, positionGeometry, positionWorld, pow,
  screenCoordinate, select, sin, smoothstep, texture, uniform, varying, vec2, vec3, vec4, viewZToPerspectiveDepth,
} = TSL;
type V3 = [number, number, number];

const ARMS = 4;
const PITCH = Math.tan(0.32); // how tightly the arms wind
const TURN = 0.012; // radians a second: the arms and the pages with them
const MAP = 1024; // the galaxy's map, in texels a side
const SPAN = 2.7; // and in radii
const TINTS = 128;
const MOST_THREADS = 6000;

const armAngle = (arm: number, r: number, R: number) => (arm / ARMS) * 2 * Math.PI + Math.log(r / (R * 0.08)) / PITCH;

/** The galaxy from above: old stars, gas, dust and newborn stars at every place, torn and patchy as real ones are. */
function chart(noise: THREE.Texture): THREE.DataTexture {
  const src = noise.image as { data: Uint8Array; width: number };
  const w = src.width;
  const at = (x: number, y: number, c: number) => {
    const [u, v] = [(x - Math.floor(x)) * w, (y - Math.floor(y)) * w];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [a, b] = [u - i, v - j];
    const g = (i: number, j: number) => src.data[4 * ((j % w) * w + (i % w)) + c] / 255;
    return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b;
  };
  const step = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const data = new Uint8Array(MAP * MAP * 4);
  for (let j = 0; j < MAP; j++) for (let i = 0; i < MAP; i++) {
    const [x, z] = [((i + 0.5) / MAP - 0.5) * SPAN, ((j + 0.5) / MAP - 0.5) * SPAN];
    const r = Math.hypot(x, z);
    if (r > SPAN / 2) continue;
    // Bent and torn before it's measured, so that no arm is a clean curve.
    const [n1, n2] = [at(x * 0.55 + 0.1, z * 0.55, 0) - 0.5, at(x * 0.55, z * 0.55 + 0.4, 1) - 0.5];
    const [n3, n4] = [at(x * 1.7, z * 1.7, 2) - 0.5, at(x * 1.7 + 0.3, z * 1.7, 3) - 0.5];
    const [px, pz] = [x + 0.13 * n1 + 0.045 * n3, z + 0.13 * n2 + 0.045 * n4];
    const pr = Math.max(0.02, Math.hypot(px, pz));
    let phase = ((Math.atan2(pz, px) - Math.log(pr / 0.08) / PITCH) / (2 * Math.PI)) * ARMS;
    phase -= Math.round(phase); // -0.5..0.5 across from one arm to the next; the inner edge is on the plus side
    const fine = at(x * 3.1, z * 3.1, 0);
    const finer = at(x * 7.3, z * 7.3, 1);
    const clumps = 0.55 * fine + 0.45 * finer;
    const fade = step(1.3, 0.75, r + 0.35 * n1) * step(0.1, 0.24, pr);
    const arm = Math.exp(-((phase / 0.19) ** 2));
    const thread = 1 - Math.abs(2 * at(px * 4.6 + 0.2, pz * 4.6, 2) - 1); // where noise crosses its middle, it makes threads
    const lane = Math.exp(-(((phase - 0.2 - 0.1 * n3 - 0.05 * (finer - 0.5)) / 0.062) ** 2));
    // Spurs: short dark branches from the lane across the arm.
    const spur = step(0.62, 0.8, at(px * 2.2 + phase * 0.35, pz * 2.2 - phase * 0.3, 2)) * Math.exp(-(((phase - 0.05) / 0.2) ** 2));
    const old = Math.exp(-pr * 2.6) * 0.8 + 0.12 * Math.exp(-pr * 0.9);
    const k = 4 * (j * MAP + i);
    data[k] = 255 * Math.min(1, old * (0.55 + 1.15 * arm) * step(1.35, 0.6, r) * (0.72 + 0.56 * clumps));
    data[k + 1] = 255 * fade * Math.min(1, (arm * 0.95 + 0.07) * step(0.24, 0.72, clumps) * 1.25);
    data[k + 2] = 255 * step(1.25, 0.8, r) * step(0.05, 0.14, pr) * Math.min(1, lane * (0.35 + 0.95 * step(0.35, 0.95, thread)) * step(0.2, 0.62, clumps) * 1.2 + 0.55 * spur * step(0.5, 0.95, thread) + 0.42 * step(0.86, 0.99, thread) * step(0.42, 0.6, fine) * (0.25 + arm));
    data[k + 3] = 255 * fade * step(0.66, 0.84, at(x * 5.3 + 0.7, z * 5.3, 3)) * Math.exp(-(((phase - 0.04) / 0.13) ** 2));
  }
  const t = new THREE.DataTexture(data, MAP, MAP, THREE.RGBAFormat);
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export class GalaxyStyle extends StageStyle {
  private few = 0;
  private R = 300;
  /** Where the pages stand before the galaxy has turned. */
  private base!: Float32Array;
  private noise!: THREE.Texture;
  private cells!: THREE.Texture;
  private map!: THREE.DataTexture;
  /** The clusters' colours over the map, and how much of them there is. */
  private tints!: THREE.DataTexture;
  private order!: THREE.InstancedBufferAttribute;
  private suns!: THREE.Mesh;
  private threads!: Threads;
  private pixel = uniform(0.001);
  private turned = uniform(0);
  private well = uniform(0); // how strongly the pointer pulls
  private lastRay = new THREE.Vector3();

  protected async build() {
    const { data } = this;
    const nodes = data.nodes;
    const n = nodes.length;
    this.few = 1 - Math.min(1, n / 200);
    const { few } = this;
    const R = (this.R = 60 * Math.sqrt(n) ** 0.75 + 120);
    this.noise = this.own(noiseTexture());
    this.cells = this.own(cellTexture());
    this.map = this.own(chart(this.noise));
    this.tints = this.own(new THREE.DataTexture(new Float32Array(TINTS * TINTS * 4), TINTS, TINTS, THREE.RGBAFormat, THREE.HalfFloatType));
    this.tints.image.data = new Uint16Array(TINTS * TINTS * 4) as unknown as typeof this.tints.image.data;
    this.tints.minFilter = this.tints.magFilter = THREE.LinearFilter;

    const radius = Float32Array.from(nodes, (d) => (1.7 + 0.85 * Math.sqrt(d.links_in)) * (1 + 0.45 * few));
    const home = (this.base = this.places(radius));
    const feel: Feel = {
      homeHz: 0.24, homeDamping: 0.5, linkHz: 0.22, drag: 0.45, gap: 2, most: 0.9 * R, core: R * 0.06,
      home: (i, t, out) => {
        const [x, z] = [home[3 * i], home[3 * i + 2]];
        const [c, s] = [Math.cos(t * TURN), Math.sin(t * TURN)];
        out[0] = x * c + z * s;
        out[1] = home[3 * i + 1];
        out[2] = z * c - x * s;
      },
    };
    this.makeWorld({ home, radius, pairs: data.pairs, mass: Float32Array.from(radius, (r) => Math.sqrt(r / 3)) }, feel);
    this.camera.near = 0.8;
    this.camera.far = 12 * R;
    this.glow = { strength: 0.2, radius: 0.45, threshold: 1.3 };
    this.bokeh = 40;
    this.makeGas();
    if (this.f.decoration > 0) this.makeStars();
    this.makeSuns(n);
    this.threads = new Threads(this.pages, this.noise, this.f, this.pixel, this.u.time, MOST_THREADS, {
      place: (p) => vec4(p, 1),
      way: (a, b, t, s) => {
        // A little arch above the disc, so that it isn't lost in the gas.
        const far = length(b.sub(a));
        const wave = sin(t.mul(7).add(s.mul(50)).add(this.u.time.mul(0.2))).mul(0.015);
        return mix(a, b, t).add(vec3(0, sin(t.mul(Math.PI)).mul(far).mul(wave.add(0.1)), 0));
      },
    });
    this.scene.add(this.threads.mesh);
  }

  /** Cluster k goes on arm k % ARMS, further out the smaller it is; inside it, older pages are further in. */
  private places(radius: Float32Array) {
    const { data, R } = this;
    const { nodes, clusters } = data;
    const r = rng(7);
    const perArm: number[][] = Array.from({ length: ARMS }, () => []);
    clusters.forEach((c, k) => perArm[k % ARMS].push(c.id));
    const members = new Map<number, number[]>();
    nodes.forEach((d, i) => members.set(d.cluster, [...(members.get(d.cluster) ?? []), i]));
    const home = new Float32Array(3 * nodes.length);
    perArm.forEach((list, arm) => {
      const total = list.reduce((t, id) => t + clusters[id].size, 0) || 1;
      let done = 0;
      for (const id of list) {
        const pages = (members.get(id) ?? []).sort((a, b) => data.age[a] - data.age[b]);
        pages.forEach((i, k) => {
          const s = (done + (clusters[id].size * (k + 0.5)) / pages.length) / total;
          const d = R * (0.24 + 0.76 * s);
          const a = armAngle(arm, d, R);
          const w = 3 + d * 0.06;
          home.set([d * Math.cos(a) + r.normal() * w, r.normal() * (2 + 0.012 * R), d * Math.sin(a) + r.normal() * w], 3 * i);
        });
        done += clusters[id].size;
      }
    });
    separate(home, radius, 0.012 * R + 1.6 * radius[0], [1, 0, 1]);
    return home;
  }

  protected homeView(): View {
    const phi = 0.98;
    if (this.few > 0.5) return this.fit(0.35, phi, 0.74, 5);
    // A big one is seen from inside its outer arms.
    const tx = (this.rig.tall / 2) * Math.min(1, this.camera.aspect / 1.5);
    return { target: [0, 0, 0], dist: ((0.62 + 0.3 * this.few) * this.R) / tx, theta: 0.35, phi };
  }
  protected viewOf(i: number): View {
    const p = this.at(i);
    // From outside, low, so that the core stands behind the page.
    return { target: p, dist: this.radius[i] * 15 + 12, theta: Math.atan2(p[0], p[2]) + 0.5, phi: 1.2 };
  }
  protected birthplace(i: number): V3 {
    return this.at(i); // the gas falls together where it is
  }

  // --- The gas ---

  /** From the world to the map, which turns with the pages. */
  private onMap(p: N): N {
    const [c, s] = [cos(this.turned), sin(this.turned)];
    return vec2(p.x.mul(c).sub(p.z.mul(s)), p.z.mul(c).add(p.x.mul(s))).div(this.R * SPAN).add(0.5);
  }

  private makeGas() {
    const { f, R, noise } = this;
    const steps = [5, 9, 14, 22, 28][f.environment];
    const m = f.material;
    const THICK = 0.024 * R;
    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
    mat.positionNode = positionGeometry.add(cameraPosition);
    const result = Fn(() => {
      const dir = normalize(positionWorld.sub(cameraPosition)).toVar();
      const eye = cameraPosition;
      const jitter = f.temporal ? interleavedGradientNoise(screenCoordinate.xy.add(this.u.frame.mul(5.588))) : float(0.5);
      const high = smoothstep(0.04, 0.5, abs(eye.y).div(R)).mul(0.78).add(0.22);
      const flat = select(abs(dir.y).lessThan(1e-4), 1e-4, dir.y);
      const [t0, t1] = [float(THICK).sub(eye.y).div(flat), float(-THICK).sub(eye.y).div(flat)];
      const near = max(min(t0, t1), 0).toVar();
      const far = min(max(t0, t1), near.add(1.3 * R)).toVar();
      const [sum, open, depth] = [vec3(0).toVar(), float(1).toVar(), float(0).toVar()];
      If(far.greaterThan(near), () => {
        const len = far.sub(near).div(steps).toVar();
        const lod = log2(near.mul(this.pixel).div((R * SPAN) / MAP).max(1e-3)).sub(f.temporal ? 0.7 : 0).clamp(0, 6);
        Loop(steps, ({ i }: { i: N }) => {
          If(open.lessThan(0.03), () => { Break(); }); // nothing shows through any more
          const t = near.add(jitter.add(i).mul(len)).toVar();
          const p = eye.add(dir.mul(t)).toVar();
          const at = this.onMap(p).toVar();
          at.addAssign(texture(noise, at.mul(5)).level(lod.sub(1).max(0)).ba.sub(0.5).mul(p.y.div(THICK)).mul(0.022)); // clouds lean, they aren't columns
          const here = texture(this.map, at).level(lod).toVar();
          If(here.r.add(here.g).add(here.b).greaterThan(0.012), () => {
            const h = p.y.div(THICK).toVar();
            // Finer than the map: torn by two sizes of noise that change with height.
            const n1 = texture(noise, at.mul(7).add(vec2(h.mul(0.05), h.mul(-0.04)))).level(lod.sub(1).max(0));
            const n = m >= 1 ? n1.r.mul(0.6).add(texture(noise, at.mul(23).add(n1.gb.mul(0.09)).add(vec2(h.mul(-0.12), h.mul(0.1)))).level(lod.sub(0.3).max(0)).g.mul(0.4)).toVar() : n1.r.toVar();
            const tall = n1.b.mul(n1.b).mul(0.95).add(0.12); // clouds bulge out of the disc
            const near2 = m >= 2 ? texture(noise, at.mul(67).add(n1.rb.mul(0.2)).add(vec2(h.mul(0.21), h.mul(0.17)))).level(lod.add(0.8)).b.toVar() : float(0.5);
            n.addAssign(near2.sub(0.5).mul(0.3));
            const thin = exp(h.mul(h).div(tall.mul(tall)).negate());
            const clear = smoothstep(0.02 * R, 0.45 * R, t); // it opens up where the camera is
            const threads = pow(n1.g.mul(2).sub(1).abs().oneMinus(), 5).mul(0.75).add(pow(near2.mul(2).sub(1).abs().oneMinus(), 4).mul(0.45)).add(0.45);
            const gas = here.g.mul(smoothstep(0.36, 0.74, n)).mul(threads).mul(thin).mul(clear.mul(0.85).add(0.15)).toVar();
            const dust = smoothstep(0.08, 0.7, here.b.mul(n.mul(2.1).sub(0.05))).mul(exp(h.mul(h).mul(-7))).mul(clear.mul(0.7).add(0.3)).toVar();
            const old = here.r.mul(exp(h.mul(h).mul(-3))).mul(clear).mul(high).mul(n.mul(1.5).add(0.25)); // close by, they are single stars
            const tint = texture(this.tints, at).toVar();
            const knots = here.a.mul(smoothstep(0.45, 0.75, n)).mul(thin).mul(clear);
            const own = tint.xyz.div(tint.w.max(0.001));
            const share = tint.w.clamp(0, 1);
            const blue = mix(vec3(0.5, 0.62, 0.85), own, share.mul(0.8));
            const light = mix(vec3(1, 0.8, 0.56), vec3(0.5, 0.62, 0.9), smoothstep(0.03, 0.42, length(p.xz).div(R)).mul(0.85)).mul(old).mul(0.6)
              .add(blue.mul(gas).mul(share.mul(0.35).add(0.42)))
              .add(mix(vec3(1, 0.3, 0.42), own, share.mul(0.6)).mul(knots).mul(1.3));
            const per = len.div(THICK).mul(abs(dir.y).mul(1.35).add(0.12).min(1));
            // Dust takes blue away first, so its thin edges are brown.
            const veil = exp(dust.mul(per).mul(-4.6)).toVar();
            sum.addAssign(light.mul(per).mul(open).mul(0.42).mul(mix(vec3(1, 0.5, 0.26), vec3(1), veil)));
            const before = open.toVar();
            open.mulAssign(veil.mul(exp(gas.mul(per).mul(-0.35))));
            depth.assign(select(depth.equal(0).and(before.sub(open).add(light.x.mul(per)).greaterThan(0.05)), t, depth));
          });
        });
      });
      // The bulge: a ball of old stars, thick enough to stand out of the disc.
      const b = dot(eye, dir).negate();
      const miss = length(eye.add(dir.mul(b.max(0))).mul(vec3(1, 1.5, 1))).div(R);
      const bulge = exp(miss.mul(-17)).mul(0.9).add(exp(miss.mul(-6)).mul(0.05)).add(exp(miss.mul(-60)).mul(1.8));
      sum.addAssign(vec3(1, 0.79, 0.52).mul(bulge).mul(high.mul(0.6).add(0.4)).mul(open.mul(0.75).add(0.25)));

      const twice = f.environment >= 1;
      let sky: N = starfield(dir, this.pixel.mul(1.1), () => float(1), twice ? 3 : 2).mul(0.8).add(vec3(0.0008, 0.001, 0.0018));
      if (twice) sky = sky.add(farGalaxies(dir, this.pixel));
      if (f.environment >= 2) sky = sky.add(milkyWay(dir, noise, [0.55, 0.5, 0.67]).mul(0.012));
      sum.addAssign(sky.mul(open));
      return vec4(sum, depth);
    })().toVar();
    mat.colorNode = vec4(result.xyz, 1);
    const { near, far } = this.camera;
    mat.depthNode = viewZToPerspectiveDepth(select(result.w.greaterThan(0), result.w, far * 0.98).negate(), float(near), float(far));
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(6 * R, 32, 24), mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -10;
    this.scene.add(mesh);
  }

  /** The disc's own stars: faster than the arms near the core, slower far out, and brighter as they pass through one. */
  private makeStars() {
    const { f, R } = this;
    const count = Math.round(11000 * f.decoration * (1 - 0.4 * this.few));
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending });
    const own = vec4(hash(instanceIndex), hash(instanceIndex.add(count)), hash(instanceIndex.add(2 * count)), hash(instanceIndex.add(3 * count)));
    const r = pow(own.x, 0.8).mul(1.12).add(0.06).toVar(); // in radii
    const speed = float(0.021).div(r.max(0.14));
    const where = (t: N): N => {
      const a = own.y.mul(6.28319).sub(t.mul(speed));
      const lift = own.z.add(own.w).add(hash(instanceIndex.add(5 * count))).sub(1.5).mul(exp(r.mul(-5)).mul(0.16).add(0.03));
      const p = vec3(cos(a).mul(r), lift, sin(a).mul(r)).mul(R);
      if (!f.feels) return p;
      // The pointer is a weight: the stars near its line fall towards it.
      const from = p.sub(this.u.breezeAt);
      const off = from.sub(this.u.breezeTo.mul(dot(from, this.u.breezeTo)));
      const near = exp(dot(off, off).div(-((0.13 * R) ** 2)));
      return p.sub(off.mul(near).mul(this.well).mul(0.62));
    };
    const now = where(this.u.time).toVar();
    const to = cameraPosition.sub(now);
    const dist = length(to).toVar();
    const x = normalize(cross(vec3(0, 1, 0), to));
    const here = texture(this.map, this.onMap(now)).level(1);
    const bright = pow(own.z, 9).mul(4).add(own.z.mul(0.16)).add(0.05);
    const real = pow(own.z, 9).mul(0.0009).add(0.0004).mul(R);
    const size = max(real, dist.mul(this.pixel).mul(0.8));
    mat.positionNode = now.add(x.mul(positionGeometry.x).add(normalize(cross(to, x)).mul(positionGeometry.y)).mul(size));
    if (f.temporal) mat.mrtNode = mrt({ velocity: motion(now, where(this.u.time.sub(this.u.dt))) });
    const young = here.g.mul(1.6).clamp(0, 1);
    const level = bright.mul(here.g.mul(1.5).add(here.r).add(0.12)).mul(here.b.mul(-0.8).add(1)).mul(pow(real.div(size), 1.1)).mul(smoothstep(0.0024, 0.001, real.div(dist)));
    const tone = mix(mix(vec3(1, 0.72, 0.46), vec3(1, 0.92, 0.8), own.w), vec3(0.66, 0.8, 1), young.mul(own.w.mul(0.7).add(0.3)));
    const v = varying(vec4(tone.mul(level), 1));
    const quad = varying(positionGeometry.xy);
    mat.colorNode = vec4(v.xyz.mul(smoothstep(1, 0.15, length(quad))).mul(3), 1);
    const mesh = new THREE.Mesh(quads(count), mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    this.scene.add(mesh);
  }

  // --- Pages ---

  /** A star in the hollow it has blown into its cloud. The cloud's edges facing it are hard and bright, its bodies dark. */
  private makeSuns(n: number) {
    const { f, noise, cells } = this;
    const m = f.material;
    const geo = quads(n);
    geo.setAttribute("aId", (this.order = ids(n)));
    this.order.setUsage(THREE.DynamicDrawUsage);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthFunc: THREE.AlwaysDepth });
    over(mat);
    const id = attribute("aId", "float");
    const [at, was, look] = [this.pages.read(id, AT), this.pages.read(id, WAS), this.pages.read(id, LOOK)];
    const to = cameraPosition.sub(at.xyz);
    const dist = length(to);
    const z0 = to.div(dist);
    const x0 = normalize(cross(vec3(0, 1, 0), z0));
    const y0 = cross(z0, x0);
    const WIDE = 5.2; // in page radii
    const size = max(look.z, dist.mul(this.pixel).mul(1.1));
    const off = x0.mul(positionGeometry.x).add(y0.mul(positionGeometry.y)).mul(size).mul(WIDE);
    mat.positionNode = at.xyz.add(off);
    if (f.temporal) mat.mrtNode = mrt({ velocity: motion(at.xyz.add(off), was.xyz.add(off)) });
    const tint = varying(this.pages.read(id, TINT).xyz);
    const own = varying(vec4(look.x, look.y, look.w, at.w));
    const px = varying(dist.mul(this.pixel).div(size));
    const quad = varying(positionGeometry.xy);
    const view = varying(vec3(z0.x, z0.y, z0.z));
    const t = this.u.time;
    mat.colorNode = Fn(() => {
      const p = quad.mul(WIDE).toVar();
      const d = length(p).toVar();
      d.greaterThan(WIDE).discard();
      const [level, flare, seed, grow] = [own.x, own.y, own.z, own.w];
      const CORE = 0.42;
      const lit = mix(0.14, 1, smoothstep(0.3, 1, level)).add(level.sub(1).max(0).mul(0.35));
      const lod = (k: number) => log2(px.mul(256 * k)).sub(f.temporal ? 1.8 : 1).clamp(0, 6);
      const tiny = smoothstep(0.05, 0.22, px).toVar();
      const inward = p.div(d.max(1e-3)).negate();

      // Born from gas that falls together: wide and thin first, then the hollow opens and the star lights.
      const born = smoothstep(0.45, 1, grow);
      const spread = mix(1.9, 1, smoothstep(0, 0.7, grow));

      const cloud = (at: N, shift: N, deep: number): N => {
        const c = at.div(spread);
        const base = c.add(shift).mul(0.052).add(vec2(seed.mul(13.1), seed.mul(7.7))).add(vec2(deep * 0.37, deep * 0.21));
        const a = texture(noise, base).level(lod(0.052));
        const warp = a.gb.sub(0.5).mul(0.05);
        let s = a.r.mul(0.62).add(texture(noise, base.mul(2.7).add(warp)).level(lod(0.14)).g.mul(0.38));
        if (m >= 2) s = s.add(texture(noise, base.mul(7.1).add(warp.mul(2.4))).level(lod(0.37)).b.sub(0.5).mul(0.17));
        if (m >= 3) s = s.add(texture(noise, base.mul(17).add(warp.mul(4))).level(lod(0.9)).a.sub(0.5).mul(0.13));
        const r = length(c);
        // The hollow round the star, and an outer edge that frays.
        const wall = smoothstep(0.55, 1.7, r).mul(born).add(born.oneMinus().mul(0.8));
        // More gas on one side: the star has blown its way out on the other.
        const side = dot(c, vec2(cos(seed.mul(40)), sin(seed.mul(40)))).mul(0.075);
        return s.sub(0.5).mul(1.45).add(0.5).add(wall.mul(0.2)).add(side).sub(0.27).sub(smoothstep(1.5, 4.7, r).mul(0.62)).sub(tiny.mul(smoothstep(0.2, 2.6, r)).mul(0.16));
      };
      const [sum, open] = [vec3(0).toVar(), float(1).toVar()];
      // Two sheets, one behind the star and one before it, which shift against each other as the camera moves.
      const sheets = m >= 2 ? [1, 0] : [0];
      let behind: N = float(1);
      for (const k of sheets) {
        const shift = view.xy.mul(k ? -1.1 : 0.9);
        const q = k ? p.mul(1.12) : p;
        const s = cloud(q, shift, k).toVar();
        const body = smoothstep(0.26, 0.5, s).toVar();
        // Less gas towards the star = an edge that its light falls on.
        const edge = m >= 1 ? smoothstep(0.0, 0.13, s.sub(cloud(q.add(inward.mul(0.2)), shift, k))).toVar() : body.mul(0.35);
        const fall = float(1).div(d.mul(d).mul(0.42).add(0.5));
        // What stands between here and the star casts its shadow outwards.
        const shade = m >= 4 ? [0.45, 0.95].reduce((l: N, w) => l.mul(smoothstep(0.34, 0.56, cloud(q.add(inward.mul(d.mul(w).min(d.sub(0.3).max(0)))), shift, k)).mul(-0.6).add(1)), float(1)).toVar() : float(1);
        const rim = body.mul(edge).mul(fall).mul(shade);
        const haze = smoothstep(0.16, 0.46, s).mul(fall).mul(0.3).mul(m >= 4 ? shade.mul(1.5) : 1);
        const c = tint.mul(tiny.mul(-0.6).add(1)).mul(rim.mul(1.25).add(haze.mul(0.4)).add(body.mul(0.014)))
          .add(mix(tint, vec3(1, 0.88, 0.76), 0.45).mul(rim.mul(rim)).mul(0.26));
        const a = body.mul(k ? 0.85 : 0.72).mul(smoothstep(4.9, 3.2, d)).mul(smoothstep(0.35, 0.75, d.add(k ? 1 : 0)));
        const show = smoothstep(4.9, 3.4, d);
        sum.assign(sum.mul(a.oneMinus()).add(c.mul(show)));
        open.mulAssign(a.oneMinus());
        if (k === sheets.at(-1)) behind = a;
      }

      // The star, with the cross that a telescope's mirror mount gives bright points.
      const disc = smoothstep(px.mul(1.2), px.mul(-1.2), d.sub(CORE)).mul(born).toVar();
      const face = sunSkin(p.div(CORE), tint, m >= 2 ? cells : null, seed, t).mul(1.25);
      const ray = m >= 1 ? texture(noise, vec2(atan(p.x, p.y).div(6.28319).mul(3).add(seed), t.mul(0.01).add(d.mul(0.05)))).level(1).r : float(0.5);
      const pale = mix(tint, vec3(1, 0.94, 0.86), 0.42);
      const glare = exp(d.sub(CORE).max(0).mul(-5)).sub(0.015).max(0).mul(ray.mul(0.8).add(0.3)).mul(0.8);
      const small = smoothstep(0.02, 0.09, px);
      const arms = exp(abs(p.x).mul(-7).div(px.mul(6).add(0.4))).mul(exp(abs(p.y).mul(-0.95))).add(exp(abs(p.y).mul(-7).div(px.mul(6).add(0.4))).mul(exp(abs(p.x).mul(-0.95))));
      const spikes = arms.mul(smoothstep(4.4, 2, d)).mul(small.mul(1.5).add(0.12));
      const shade = m >= 2 ? behind.mul(0.45).oneMinus() : float(1);
      const star = mix(pale.mul(glare.add(spikes)).mul(born), face, disc).mul(flare.mul(1.4).add(1)).mul(shade);
      const ignite = smoothstep(0.6, 0.8, grow).mul(smoothstep(1, 0.8, grow)).mul(exp(d.mul(-1.1))).mul(0.9);
      const light = sum.mul(disc.oneMinus()).mul(flare.mul(0.9).add(1)).add(star).add(pale.mul(ignite));
      const solid = max(open.oneMinus(), disc).toVar();
      solid.add(light.x).add(light.y).add(light.z).lessThan(0.006).discard();
      const k = lit.mul(smoothstep(0, 0.25, grow));
      return vec4(light.mul(k), solid.mul(smoothstep(0, 0.4, grow)).mul(mix(0.5, 1, smoothstep(0.3, 0.9, level))).mul(tiny.mul(-0.7).add(1)));
    })();
    this.suns = new THREE.Mesh(geo, mat);
    this.suns.frustumCulled = false;
    this.suns.renderOrder = 4;
    this.scene.add(this.suns);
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
    this.showLinks();
    this.paintGas();
  }

  /** The gas of an arm takes the colour of the pages in it; before they're there, on the timeline, it's plain. */
  private paintGas() {
    const { base, pages, R } = this;
    const sum = new Float32Array(TINTS * TINTS * 4);
    const wide = (0.075 * TINTS) / SPAN;
    const strong = 0.85 / Math.max(1, this.data.nodes.length / 260);
    for (let i = 0; i < this.state.shownNodes; i++) {
      const [x, y] = [(base[3 * i] / (R * SPAN) + 0.5) * TINTS, (base[3 * i + 2] / (R * SPAN) + 0.5) * TINTS];
      const o = pages.slot(i, TINT);
      for (let b = Math.max(0, Math.floor(y - 2.4 * wide)); b <= Math.min(TINTS - 1, y + 2.4 * wide); b++) {
        for (let a = Math.max(0, Math.floor(x - 2.4 * wide)); a <= Math.min(TINTS - 1, x + 2.4 * wide); a++) {
          const w = strong * Math.exp(-((a + 0.5 - x) ** 2 + (b + 0.5 - y) ** 2) / (wide * wide));
          const k = 4 * (b * TINTS + a);
          for (let c = 0; c < 3; c++) sum[k + c] += w * pages.data[o + c];
          sum[k + 3] += w;
        }
      }
    }
    (this.tints.image.data as unknown as Uint16Array).set(sum.map((v) => THREE.DataUtils.toHalfFloat(Math.min(v, 6e4))));
    this.tints.needsUpdate = true;
  }

  private showLinks() {
    const { state, data } = this;
    const main = state.hover ?? state.selected;
    const faint = (main === null ? 0.42 : 0.1) * (0.3 + 0.7 * this.few);
    const hot = 1.15 * Math.min(1, 9 / Math.max(1, state.focus.size)) ** 0.45; // a fan of fifty would blind
    this.threads.show(data.pairs, state.shownLinks, (i, j) => (i === main || j === main ? hot : faint));
  }

  protected cut(nodes: number) {
    (this.suns.geometry as THREE.InstancedBufferGeometry).instanceCount = nodes;
    this.showLinks();
    this.paintGas();
  }

  protected tick(dt: number) {
    const { camera, state } = this;
    this.pixel.value = this.rig.tall / Math.max(1, this.height.value);
    this.turned.value = this.world.time * TURN;
    // The pointer pulls while it moves, and lets go slowly.
    const moved = this.lastRay.distanceToSquared(this.u.breezeTo.value) > 1e-9;
    this.lastRay.copy(this.u.breezeTo.value);
    this.well.value += ((moved ? 1 : 0) - this.well.value) * (1 - Math.exp(-dt * (moved ? 5 : 0.7)));
    const p = this.world.pos;
    const { x, y, z } = camera.position;
    const far = new Float32Array(state.shownNodes);
    for (let i = 0; i < far.length; i++) far[i] = (p[3 * i] - x) ** 2 + (p[3 * i + 1] - y) ** 2 + (p[3 * i + 2] - z) ** 2;
    (this.order.array as Float32Array).set(Array.from(far.keys()).sort((a, b) => far[b] - far[a]));
    this.order.needsUpdate = true;
  }
}
