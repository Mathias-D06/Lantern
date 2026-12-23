// Neural: every page is a nerve cell in living tissue. Body size = links, the stain = cluster or group, links are axons
// with a synapse at the far end. Cells fire by themselves, when they're hovered over or opened, and pass it on
// (firing.ts). Dark is a fluorescence film; light is a Golgi stain, dark cells on amber. Written from the pictures
// listed in docs/research/graph-realism.md.
import * as THREE from "three/webgpu";
import { cells } from "../cells";
import { Firing, SPEED } from "../firing";
import type { Brain } from "../brain.worker";
import { brainOf } from "../layout";
import type { Neuron } from "../neuron";
import { AT, LEAN, leanBy, LOOK, motion, OUT, seedOf, TINT, TSL, WAS, type N } from "../nodes";
import { adrift, Cords, Crowd, quads, swirl } from "../parts";
import { separate, type Feel } from "../physics";
import { rng } from "../random";
import { tracts, type Tracts } from "../tracts";
import type { View } from "../rig";
import { StageStyle } from "../stage";
import { noiseTexture } from "../textures";
import { clusterColours, nodeColours } from "../tokens";

const {
  Fn, abs, attribute, cameraPosition, cos, cross, dot, exp, float, fract, hash, instanceIndex, length, max, min,
  mix, mrt, normalize, positionGeometry, positionWorld, pow, sin, smoothstep, sqrt, texture, uniform, uniformArray,
  uv, varying, vec2, vec3, vec4,
} = TSL;
type V3 = [number, number, number];

const SHAPES = 18; // above 15 pages, cells share this many shapes, each turned its own way
const BODY = 0.72; // the body's mean radius as a share of the page's
const SLACK = 1.05;
const BURSTS = 24;
const SPECKS = 26;
const CLEAR = [0.5, 0.74]; // how much of what's inside the brain's surface hides, at night and by day
const RIPPLES = 3;
const RIPPLE_S = 2.2;
const RIPPLE_MM = 52; // how far one gets
/** From this many pages on, hidden ones too, the cells lie on a brain. */
export const BRAIN_FROM = 200;

/** A slow current with eddies: everything here hangs in fluid. */
const current: Feel["field"] = (x, y, z, t, out) => {
  out[0] = 1.5 * Math.sin(0.19 * t + 0.021 * y) + 0.9 * Math.sin(0.31 * t + 0.05 * z);
  out[1] = 1.1 * Math.sin(0.23 * t + 0.027 * x + 1.7);
  out[2] = 1.2 * Math.cos(0.17 * t + 0.024 * x - 0.01 * y);
};

const FEEL: Feel = {
  homeHz: 0.24, homeDamping: 0.75, linkHz: 0.5, drag: 1.5, gap: 2.5, most: 260, field: current,
  tilt: { hz: 0.3, damping: 0.45, lean: 0.016 },
  cord: { slack: SLACK, gravity: 1.2, drag: 5 },
};

/** On the brain everything is held in place: it stirs, but it never leaves its fold. */
const HELD: Feel = {
  ...FEEL, tilt: { hz: 0.4, damping: 0.6, lean: 0.004 }, homeHz: 0.55, homeDamping: 0.8, linkHz: 0.1,
  field: (x, y, z, t, out) => {
    current(x, y, z, t, out);
    for (let a = 0; a < 3; a++) out[a] *= 5; // about half a millimetre
  },
};

/** A cell's shape for the GPU. */
function bodyOf(c: Neuron) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(c.position, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(c.normal, 3));
  g.setAttribute("aBranch", new THREE.BufferAttribute(c.branch, 3));
  g.setIndex(new THREE.BufferAttribute(c.index, 1));
  return g;
}

const turned = (v: N, q: N): N => v.add(cross(q.xyz, cross(q.xyz, v).add(v.mul(q.w))).mul(2));

export class NeuralStyle extends StageStyle {
  private brain: Brain | null = null;
  private extent = 60;
  private noise!: THREE.Texture;
  private kinds: { crowd: Crowd; own: (i: number) => boolean }[] = [];
  private cords!: Cords;
  private axons!: THREE.Mesh;
  private open: THREE.Mesh | null = null;
  private crowd: Crowd | null = null;
  private sent!: THREE.InstancedBufferAttribute;
  private firing!: Firing;
  private long!: Float32Array;
  private drift: ReturnType<typeof adrift> | null = null;
  private bursts = Array.from({ length: BURSTS }, () => new THREE.Vector4(0, 0, 0, -1e6));
  private burstOf = Array.from({ length: BURSTS }, () => new THREE.Vector4(1, 1, 1, 1));
  private burst = 0;
  private burstMesh: THREE.Mesh | null = null;
  private pixel = uniform(0.001);
  private shown = uniform(1);
  private depth = uniform(100); // how far away the camera's subject is
  private toWorld = uniform(new THREE.Matrix4());

  private tracts: Tracts | null = null;
  private extras = 0; // cells that aren't pages, on the brain's free places
  private form = uniform(1); // how far the brain has come together, in the opening shot
  private skins: THREE.Mesh[] = [];
  private areas: THREE.BufferAttribute | null = null; // the surface's colour, by region
  /** Waves of firing that spread over the surface: where each began, and how far it has got. */
  private ripples = Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 0, 0, 0));
  private rippleAge = new Array<number>(RIPPLES).fill(Infinity);
  private lastRipple = -1e6;

  // --- The scene ---

  protected async build() {
    const { data, night } = this;
    const n = data.nodes.length;
    const brain = (this.brain = data.whole.ids.length >= BRAIN_FROM ? await brainOf(data.whole) : null);
    if (this.gone) return;
    const radius = Float32Array.from(data.nodes, (p) => (brain ? 2.4 + 0.5 * Math.sqrt(p.links_in) : 2.6 + 0.95 * Math.sqrt(p.links_in)));
    let home: Float32Array;
    if (brain) {
      home = Float32Array.from({ length: 3 * n }, (_, k) => brain.home[3 * data.slot[Math.floor(k / 3)] + (k % 3)]);
      this.f = { ...this.f, cordPoints: 0 }; // links are drawn along the brain's own paths
    } else {
      const at = await this.ctx.layout(3);
      const box = new THREE.Box3().setFromArray(at);
      const mid = box.getCenter(new THREE.Vector3());
      home = Float32Array.from(at, (v, k) => (v - mid.getComponent(k % 3)) * (n > 150 ? 1.25 : 1.8)); // room for the dendrites while there is any
      gather(home, data.clusterOf, n > 150 ? 0.38 : 0.55, n > 150);
      separate(home, radius, n > 150 ? 2.5 : 9, [1, 1, 1]);
    }
    this.extent = 20;
    for (let i = 0; i < n; i++) this.extent = Math.max(this.extent, Math.hypot(home[3 * i], home[3 * i + 1], home[3 * i + 2]));
    this.makeWorld({ home, radius, pairs: data.pairs, mass: Float32Array.from(radius, (r) => Math.sqrt(r / 2.6)) }, brain ? HELD : FEEL, brain ? 6 : 5, (this.extras = brain ? Math.min(brain.spare.at.length / 3, Math.round(300 * this.f.decoration)) : 0));
    if (brain) {
      for (let i = 0; i < n; i++) this.pages.data.set(brain.out.subarray(3 * data.slot[i], 3 * data.slot[i] + 3), this.pages.slot(i, OUT));
      this.tracts = tracts(brain, data);
    }
    this.camera.near = 0.6;
    this.camera.far = 6000;
    this.contact = 2.4;
    this.sharp = [0.86, 1.22];
    this.bokeh = 70;
    this.glow = night ? { strength: 0.3, radius: 0.55, threshold: 1.5 } : { strength: 0.08, radius: 0.5, threshold: 3 };
    this.noise = this.own(noiseTexture());
    this.long = this.tracts?.long ?? Float32Array.from({ length: data.pairs.length / 2 }, (_, k) => {
      const [a, b] = [3 * data.pairs[2 * k], 3 * data.pairs[2 * k + 1]];
      return SLACK * Math.hypot(home[a] - home[b], home[a + 1] - home[b + 1], home[a + 2] - home[b + 2]);
    });
    this.firing = new Firing(n, data.pairs, this.long);
    this.makeTissue();
    if (brain) this.makeSkin(brain);
    await this.makeCells(n);
    if (this.gone) return;
    this.makeAxons();
    this.makeBursts();
    this.makeDrift();
  }

  get steady() {
    return this.brain !== null;
  }
  facts(): Record<string, string> {
    return this.brain ? { shape: "brain", layout: `${this.brain.ms} ms` } : { shape: "cells" };
  }

  protected homeView(): View {
    if (this.brain) {
      // From its left and a little in front and above, whatever pages are on show.
      const k = this.brain.scale / (this.rig.tall / 2) / 0.9;
      return { target: [0, -7 * this.brain.scale, -5 * this.brain.scale], dist: Math.max(76 * k, (102 * k) / this.camera.aspect) + 40 * this.brain.scale, theta: 1.12, phi: 1.31 };
    }
    const v = this.fit(0.5, 1.36, 0.92, this.radius.length > 150 ? 1.6 : 4); // room for the branches, not only the bodies
    return { ...v, dist: Math.max(v.dist, 34) };
  }
  protected viewOf(i: number): View {
    if (this.brain) {
      const o = this.pages.slot(i, OUT);
      const [x, y, z] = this.pages.data.subarray(o, o + 3); // from outside, or the brain would be in the way
      return { target: this.at(i), dist: this.radius[i] * 12 + 26, theta: Math.atan2(x, z), phi: Math.min(2.2, Math.max(0.35, Math.acos(y))) };
    }
    const v = this.rig.view;
    const dist = this.radius[i] * 7 + 8;
    return { target: this.at(i), dist, theta: this.clearSide(i, v.theta, 1.4, dist), phi: 1.4 };
  }
  protected openingOf() {
    return this.brain ? " brain" : "";
  }
  protected openingView(): View {
    if (!this.brain) return super.openingView();
    const h = this.homeView();
    return { ...h, dist: h.dist * 1.35, theta: h.theta - 0.7, phi: h.phi - 0.12 };
  }
  /** The brain comes together: loose cells drift in from all around and find their places. */
  protected opening() {
    if (!this.brain) return;
    const { home } = this.world;
    const { u } = rng(29);
    const far = 75 * this.brain.scale;
    for (let i = 0; i < this.state.shownNodes; i++) {
      const h = [home[3 * i], home[3 * i + 1], home[3 * i + 2]];
      const from = h.map((v) => v * (1.1 + 0.9 * u()) + far * (u() + u() - 1)) as V3;
      this.world.rise(i, from, 1.9 + 1.1 * u());
    }
    this.form.value = 0;
  }

  /** Skipped: everything is home before what's touched can move, or going home would undo the touch. */
  touched() {
    super.touched();
    this.skipped();
  }
  update(dt: number) {
    if (!this.gone) this.skipped(); // by a page opened from outside
    super.update(dt);
  }
  private skipped() {
    if (this.form.value >= 1 || this.rig.flying === "opening") return;
    this.form.value = 1;
    this.world.still();
    this.world.wake();
  }

  /** A new cell buds from its first neighbour, or drifts in from below. */
  protected birthplace(i: number): V3 {
    if (this.brain) return this.at(i);
    const from = this.data.neighbours[i].find((j) => j < i);
    if (from !== undefined) return this.at(from);
    const h = this.at(i);
    return [h[0], h[1] - 0.6 * this.extent, h[2]];
  }

  /** On the far side of the brain a page can't be clicked and has no name. */
  project(i: number) {
    if (this.brain && i >= 0 && i < this.data.nodes.length) {
      const o = this.pages.slot(i, OUT);
      const [p, c, d] = [this.at(i), this.camera.position, this.pages.data];
      const to = [c.x - p[0], c.y - p[1], c.z - p[2]];
      if (to[0] * d[o] + to[1] * d[o + 1] + to[2] * d[o + 2] < 0.05 * Math.hypot(...to)) return null;
    }
    return super.project(i);
  }
  /** Whether a cell of the brain, a page's or not, is on the side towards the camera. */
  private turned(id: number): boolean {
    const [p, o, d] = [this.pages.slot(id, AT), this.pages.slot(id, OUT), this.pages.data];
    const c = this.camera.position;
    const [x, y, z] = [c.x - d[p], c.y - d[p + 1], c.z - d[p + 2]];
    return d[o] * x + d[o + 1] * y + d[o + 2] * z > -0.12 * Math.hypot(x, y, z);
  }
  /** The far side sinks into the tissue, so its cells are drawn in their plainest shape. */
  inView() {
    const seen = super.inView();
    if (this.brain && seen.frame !== this.plain) {
      this.plain = seen.frame;
      for (const i of seen.ids) if (!this.turned(i)) seen.px[i] = 0;
    }
    return seen;
  }
  private plain = -1;
  private extrasInView() {
    const n = this.data.nodes.length;
    const ids: number[] = [];
    if (this.form.value > 0.7) for (let k = 0; k < this.extras; k++) if (this.turned(n + k)) ids.push(n + k);
    return { ids, px: this.alike };
  }
  private alike: number[] = [];

  /** 1 for what's on the side of the brain towards the camera, nearly 0 on the far side. */
  private facing(id: N): N {
    if (!this.brain) return float(1);
    return smoothstep(-0.12, 0.3, dot(this.pages.read(id, OUT).xyz, normalize(cameraPosition.sub(this.pages.read(id, AT).xyz)))).mul(0.95).add(0.05);
  }

  /** The brain's surface, like clear jelly over the cells: hardly there on a ridge, darker in a groove, a line of light
   *  along its edge. Only its nearest layer is drawn, or the inner walls would show through. */
  private makeSkin({ skin, scale }: Brain) {
    const { night } = this;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(skin.position, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(skin.normal, 3));
    g.setAttribute("aRidge", new THREE.BufferAttribute(skin.ridge, 1));
    g.setAttribute("aBorder", new THREE.BufferAttribute(skin.border, 1));
    g.setAttribute("aStain", (this.areas = new THREE.BufferAttribute(new Float32Array(skin.position.length), 3)));
    g.setIndex(new THREE.BufferAttribute(skin.index, 1));
    const first = new THREE.MeshBasicNodeMaterial({ transparent: true, colorWrite: false });
    const ripples = uniformArray(this.ripples);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const [out, ridge] = [varying(attribute("normal", "vec3")), varying(attribute("aRidge", "float"))];
    const [stain, border] = [varying(attribute("aStain", "vec3")), varying(attribute("aBorder", "float"))];
    mat.colorNode = Fn(() => {
      const look = normalize(cameraPosition.sub(positionWorld));
      const n = normalize(out);
      const f = dot(n, look).clamp(0, 1);
      const p = positionWorld.div(scale);
      const leaf = cos(p.y.add(p.z.mul(0.25)).add(p.x.mul(p.x).mul(0.004)).mul(1.35)).negate(); // the cerebellum's
      const groove = mix(exp(ridge.mul(ridge).mul(-7)), smoothstep(0.2, -0.9, leaf), smoothstep(6, 8, ridge));
      const edge = pow(f.oneMinus(), 2.6);
      const lamp = pow(dot(n, normalize(vec3(0.35, 0.8, 0.45))).mul(0.5).add(0.5), 2.2);
      const wash = float(0).toVar(); // the waves of firing, as a soft front with a tail
      for (let k = 0; k < RIPPLES; k++) {
        const w = ripples.element(k);
        const reach = w.w.mul(RIPPLE_MM);
        const d = length(positionWorld.sub(w.xyz)).div(scale).sub(reach);
        wash.addAssign(exp(d.max(0).mul(-0.45)).mul(exp(d.min(0).mul(0.1))).mul(smoothstep(0, 0.12, w.w)).mul(smoothstep(1, 0.35, w.w)));
      }
      const there = smoothstep(0.55, 1, this.form);
      if (night) {
        // As much light of its own as ever, but it lets more of what runs inside through.
        const c = mix(vec3(0.06, 0.1, 0.15), stain.mul(0.15).add(vec3(0.012, 0.02, 0.03)), 0.55).mul(smoothstep(0.35, 1, border).mul(-0.75).add(1)).mul(lamp).mul(groove.oneMinus().mul(0.88).add(0.12)).mul(0.72 / CLEAR[0]).add(vec3(0.2, 0.36, 0.48).mul(edge.mul(0.7)))
          .add(vec3(0.1, 0.27, 0.36).mul(wash.min(1)).mul(groove.oneMinus().mul(0.7).add(0.3)));
        return vec4(c, max(edge, CLEAR[0]).mul(there));
      }
      const c = mix(mix(vec3(1, 0.86, 0.64), stain.mul(0.72).add(vec3(0.2, 0.15, 0.1)), 0.4), vec3(0.3, 0.1, 0.05), max(max(groove, smoothstep(0.35, 1, border).mul(0.6)), edge.mul(0.95))).mul(lamp.mul(0.6).add(0.55)).mul(wash.min(1).mul(-0.28).add(1));
      return vec4(c, float(CLEAR[1]).mul(there));
    })();
    [first, mat].forEach((m, k) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.renderOrder = 3 + k; // over the links, which run underneath
      this.skins.push(mesh);
      this.scene.add(mesh);
    });
  }

  // --- The tissue behind it ---

  /** What's seen in a direction when nothing is there: light spreading through tissue. */
  private medium(dir: N): N {
    const { night } = this;
    const up = dir.dot(vec3(-0.35, 0.75, 0.4)).mul(0.5).add(0.5);
    const at = dir.xy.add(dir.z.mul(vec2(0.31, -0.23)));
    const cloud = texture(this.noise, at.mul(0.21).add(this.u.time.mul(0.0011))).level(1).r.mul(0.6).add(texture(this.noise, at.mul(0.55).add(0.4)).level(1).g.mul(0.4));
    if (night) return mix(vec3(0.0028, 0.0045, 0.012), vec3(0.016, 0.034, 0.06), pow(up, 2.2)).mul(cloud.mul(1.5).add(0.25)).add(vec3(0.012, 0.004, 0.016).mul(smoothstep(0.55, 0.8, cloud)));
    return mix(vec3(0.5, 0.27, 0.085), vec3(0.98, 0.7, 0.34), pow(up, 0.8)).mul(cloud.mul(0.5).add(0.72));
  }

  private makeTissue() {
    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
    mat.colorNode = Fn(() => this.medium(normalize(positionWorld.sub(cameraPosition))))();
    mat.positionNode = positionGeometry.add(cameraPosition); // it goes with the camera, or a big graph would leave it behind
    const dome = new THREE.Mesh(new THREE.SphereGeometry(4000, 24, 16), mat);
    dome.renderOrder = -10;
    dome.frustumCulled = false;
    this.scene.add(dome);
    const e = this.f.environment;
    if (e) this.makeCrowdBehind([0, 90, 200, 380, 620][e] / (this.brain ? 2 : 1));
  }

  /** The rest of the tissue, far out of focus: dim cells with a nucleus each, and fibres between them. */
  private makeCrowdBehind(count: number) {
    const { night, extent } = this;
    const r = rng(61);
    const [at, look] = [new Float32Array(4 * count), new Float32Array(4 * count)];
    const reach = Math.max(extent, 46);
    const big = Math.max(1, reach / 110);
    for (let i = 0; i < count; i++) {
      const [z, a] = [2 * r.u() - 1, 2 * Math.PI * r.u()];
      const d = reach * (1.25 + 3.4 * r.u() ** 1.4);
      const s = Math.sqrt(1 - z * z);
      at.set([d * s * Math.cos(a), 0.75 * d * z, d * s * Math.sin(a), (3.5 + 6.5 * r.u()) * big * (1 + d / reach / 4)], 4 * i);
      look.set([r.u(), r.u(), 2 * Math.PI * r.u(), i % 5 < 2 ? 1 : 0], 4 * i);
    }
    const geo = quads(count);
    geo.setAttribute("aSpot", new THREE.InstancedBufferAttribute(at, 4));
    geo.setAttribute("aLook", new THREE.InstancedBufferAttribute(look, 4));
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: night ? THREE.AdditiveBlending : THREE.NormalBlending });
    const [spot, own] = [attribute("aSpot", "vec4"), attribute("aLook", "vec4")];
    const to = normalize(cameraPosition.sub(spot.xyz));
    const x0 = normalize(cross(vec3(0, 1, 0), to));
    const y0 = cross(to, x0);
    const [c, s] = [cos(own.z), sin(own.z)];
    const thin = mix(1, 0.32, own.w); // fibres are long and narrow
    const q = positionGeometry.xy.mul(vec2(mix(1, 4.2, own.w), thin)).mul(spot.w).mul(1.7);
    const moved = spot.xyz.add(vec3(sin(this.u.time.mul(0.11).add(own.x.mul(9))), cos(this.u.time.mul(0.09).add(own.y.mul(9))), 0).mul(1.4));
    mat.positionNode = moved.add(x0.mul(q.x.mul(c).sub(q.y.mul(s)))).add(y0.mul(q.x.mul(s).add(q.y.mul(c))));
    const [look_, dist] = [varying(own), varying(length(cameraPosition.sub(spot.xyz)))];
    mat.colorNode = Fn(() => {
      const p = uv().sub(0.5).mul(2).toVar();
      const bend = sin(p.x.mul(2.4).add(look_.x.mul(6))).mul(0.3).mul(look_.w);
      const wob = texture(this.noise, p.mul(0.16).add(look_.xy.mul(3))).level(1).xy.sub(0.5);
      const d = length(vec2(p.x, p.y.add(bend)).add(wob.mul(0.7)));
      const edge = smoothstep(1, 0.7, abs(p.x)).mul(smoothstep(1, 0.7, abs(p.y))); // or a bent fibre is cut off straight
      const body = smoothstep(1, 0.25, d).mul(edge);
      const nucleus = smoothstep(0.5, 0.2, length(p.add(wob.mul(0.4)).sub(look_.yx.sub(0.5).mul(0.35)))).mul(look_.w.oneMinus());
      const near = smoothstep(this.depth.mul(0.35), this.depth.mul(0.9), dist); // never a blob in front of the lens
      const a = body.mul(0.55).add(nucleus.mul(0.6)).mul(near);
      if (night) {
        const tone = mix(mix(vec3(0.03, 0.075, 0.13), vec3(0.075, 0.035, 0.11), smoothstep(0.55, 0.95, look_.x)), vec3(0.02, 0.09, 0.085), smoothstep(0.7, 1, look_.y));
        return vec4(tone.mul(a).mul(0.62).mul(exp(dist.div(reach * -5))), 1);
      }
      const tone = mix(vec3(0.3, 0.125, 0.035), vec3(0.16, 0.075, 0.05), look_.x);
      return vec4(tone, a.mul(0.42).mul(exp(dist.div(reach * -5))));
    })();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -5;
    this.scene.add(mesh);
  }

  /** The fluid isn't clear: what's further away than the subject sinks into it. */
  protected air(colour: N, viewZ: N): N {
    const { night } = this;
    return Fn(() => {
      const c = colour.toVar();
      const d = viewZ.negate();
      const far = this.toWorld.mul(vec4(uv().mul(vec2(2, -2)).add(vec2(-1, 1)), 0.5, 1));
      const dir = normalize(far.xyz.div(far.w).sub(cameraPosition));
      const murk = d.sub(this.depth.mul(1.05)).div(this.depth.max(40)).max(0);
      const t = exp(murk.mul(night ? -0.85 : -0.42)).mul(d.lessThan(3000).select(1, 0)).oneMinus();
      return vec4(mix(c.rgb, this.medium(dir).mul(night ? 1.15 : 1), t.mul(d.lessThan(3000).select(1, 0)).mul(0.92)), 1);
    })();
  }

  // --- Cells ---

  private quat(id: N): N {
    const [a, b, c] = [seedOf(id, 11), seedOf(id, 12).mul(6.2832), seedOf(id, 13).mul(6.2832)];
    const [p, q] = [sqrt(a.oneMinus()), sqrt(a)];
    return vec4(sin(b).mul(p), cos(b).mul(p), sin(c).mul(q), cos(c).mul(q));
  }

  /** Puts something of cell `id`, given in its own space, into the world: turned, leaning, its branches trailing. */
  private grown(id: N, local: N, along: N) {
    const [at, was, lean, look] = [this.pages.read(id, AT), this.pages.read(id, WAS), this.pages.read(id, LEAN), this.pages.read(id, LOOK)];
    const q = this.quat(id);
    const size = look.z.mul(BODY).mul(smoothstep(0, 1, at.w));
    const free = along.mul(along);
    const sway = (t: N) => {
      const p = local.mul(0.55);
      return vec3(sin(t.mul(0.61).add(p.y).add(look.w.mul(40))), sin(t.mul(0.47).add(p.z).add(look.w.mul(71))), sin(t.mul(0.53).add(p.x).add(look.w.mul(23)))).mul(free.mul(0.34));
    };
    const { brain } = this;
    const out = brain && this.pages.read(id, OUT).xyz;
    const place = (home: N, l: N, t: N) => {
      const off = leanBy(turned(local.add(sway(t)), q).mul(size), l.mul(free.mul(1.6).add(0.6)));
      if (!brain) return home.xyz.add(off);
      // The branches spread out within the surface and bend with it, or the brain would be a hedgehog.
      const up = dot(off, out);
      const flat = off.sub(out.mul(up));
      return home.xyz.add(flat).add(out.mul(up.mul(mix(0.8, 0.16, smoothstep(0, 0.25, along))).sub(dot(flat, flat).div(90 * brain.scale))));
    };
    const t = this.u.time;
    return { now: place(at, lean.xy, t), then: place(was, lean.zw, t.sub(this.u.dt)), turn: (v: N) => leanBy(turned(v, q), lean.xy), q, size, at };
  }

  /** How brightly a cell is lit: the focus, and the flash as it fires. */
  private lit(id: N): N {
    const look = this.pages.read(id, LOOK);
    return vec2(mix(0.22, 1, smoothstep(0.3, 1, look.x)).add(look.x.sub(1).max(0).mul(0.12)), look.y);
  }

  private tissue(): THREE.MeshBasicNodeMaterial {
    const { night } = this;
    const m = this.f.material;
    const mat = new THREE.MeshBasicNodeMaterial();
    const id = attribute("aId", "float");
    const branch = attribute("aBranch", "vec3");
    const normal = attribute("normal", "vec3");
    const place = this.grown(id, positionGeometry, branch.x);
    mat.positionNode = place.now;
    if (this.f.temporal) mat.mrtNode = mrt({ velocity: motion(place.now, place.then) });
    const inverse = vec4(place.q.xyz.negate(), place.q.w);
    const [local, nLocal, nWorld, b] = [varying(positionGeometry), varying(normal), varying(place.turn(normal)), varying(branch)];
    const eye = varying(turned(cameraPosition.sub(place.at.xyz), inverse).div(place.size.max(1e-3)));
    const tint = varying(this.stain(id));
    const [lit, seed] = [varying(this.lit(id)), varying(seedOf(id, 5))];
    const side = this.brain && varying(this.facing(id));
    mat.colorNode = Fn(() => {
      const look = normalize(cameraPosition.sub(positionWorld));
      const nl = normalize(nLocal).toVar();
      const bump = float(0).toVar();
      if (m >= 1) {
        // A membrane is never smooth: soft folds, and up close a fine grain.
        const w = pow(abs(nl), vec3(4));
        const tri = (k: number, ch: "r" | "g" | "b"): N => {
          const q = local.mul(k).add(seed.mul(9));
          return texture(this.noise, q.yz)[ch].mul(w.x).add(texture(this.noise, q.zx)[ch].mul(w.y)).add(texture(this.noise, q.xy)[ch].mul(w.z)).div(w.x.add(w.y).add(w.z)).sub(0.5);
        };
        bump.assign(tri(0.13, "r").mul(0.7).add(tri(0.47, "g").mul(0.5)));
        if (m >= 3) bump.addAssign(tri(1.9, "b").mul(0.4));
        const e = 0.05;
        const slope = (o: V3): N => texture(this.noise, local.add(vec3(...o)).yz.mul(0.47)).g.add(texture(this.noise, local.add(vec3(...o)).xy.mul(0.47)).g);
        const [gx, gy, gz] = [slope([e, 0, 0]), slope([0, e, 0]), slope([0, 0, e])];
        const g0 = slope([0, 0, 0]);
        nl.subAssign(vec3(gx.sub(g0), gy.sub(g0), gz.sub(g0)).mul(m >= 2 ? 1.5 : 1));
      }
      const nw = normalize(nWorld.add(nl.sub(normalize(nLocal)).mul(0.8)));
      const facing = dot(nw, look).clamp(0, 1);
      const rim = pow(facing.oneMinus(), 2.6);
      const thin = exp(b.y.mul(-5)); // 1 at the finest tips
      const along = b.x;

      // Inside the body floats the nucleus, seen through the membrane.
      const dir = normalize(local.sub(eye));
      const mid = vec3(seed.sub(0.5).mul(0.3), 0.06, fract(seed.mul(7)).sub(0.5).mul(0.3));
      const oc = local.sub(mid);
      const half = dot(oc, dir);
      const off2 = dot(oc, oc).sub(half.mul(half));
      const chord = sqrt(float(0.23).sub(off2).max(0)).mul(2.08); // 0 at its edge, 1 through its middle
      const inBody = smoothstep(0.12, 0, along).mul(m >= 2 ? 1 : 0.7);
      const deep = local.add(dir.mul(half.negate()));
      const grain = texture(this.noise, deep.xy.mul(0.6).add(deep.z)).b;
      const kernel = smoothstep(0.02, 0.5, chord).mul(inBody);
      const seedling = exp(dot(deep.sub(mid).sub(vec3(0.1, 0.07, 0)), deep.sub(mid).sub(vec3(0.1, 0.07, 0))).mul(-55)).mul(kernel); // the nucleolus

      const flash = lit.y;
      if (!night) {
        // Silver stain: it lets the amber light through only where the branch is thin.
        const dye = mix(tint, vec3(dot(tint, vec3(0.33))), 0.08);
        const top = nw.y.mul(0.5).add(0.5);
        const body = dye.mul(mix(0.045, 0.15, top)).mul(bump.mul(0.9).add(1)).mul(kernel.mul(-0.35).add(1));
        const through = vec3(0.5, 0.42, 0.34).mul(dye.mul(0.92).add(0.08)) // truly amber light would turn blue stain brown, and it has to match the legend
         .mul(thin.mul(0.26).add(rim.mul(0.22)));
        const wet = pow(dot(reflectOf(look, nw), normalize(vec3(-0.35, 0.75, 0.4))).max(0), 24).mul(0.05);
        const c = body.add(through).add(vec3(1, 0.74, 0.4).mul(wet)).add(dye.mul(flash).mul(0.3));
        return mix(vec3(0.72, 0.46, 0.18), c, side ? lit.x.clamp(0.5, 1).mul(side) : lit.x.clamp(0.5, 1));
      }
      // A soft lamp above and behind, a weaker one near the lens, and light that soaks through what's thin.
      const lamp = normalize(vec3(-0.45, 0.62, -0.5));
      const wrap = dot(nw, lamp).mul(0.6).add(0.4).max(0);
      const near = dot(nw, normalize(look.add(vec3(0.25, 0.3, 0)))).max(0);
      const soak = pow(dot(look.negate(), lamp).mul(0.5).add(0.5), 2).mul(thin.mul(0.9).add(0.25));
      const flesh = tint.mul(pow(wrap, 1.6).mul(0.5).add(near.mul(0.13)).add(0.025)).mul(bump.mul(1.9).add(1));
      const pale = mix(tint, vec3(0.75, 0.9, 1), 0.3);
      const wet = pow(dot(reflectOf(look, nw), lamp).max(0), 30).mul(0.35).add(pow(dot(reflectOf(look, nw), normalize(vec3(0.5, 0.7, 0.55))).max(0), 60).mul(0.4));
      const kernelLight = tint.mul(mix(0.16, 0.62, smoothstep(0.35, 0.75, grain))).mul(near.mul(0.7).add(0.45)).add(pale.mul(seedling).mul(0.8));
      const skin = mix(flesh, kernelLight, kernel.mul(0.78));
      const c = skin.add(tint.mul(soak).mul(0.7)).add(pale.mul(rim).mul(0.55)).add(pale.mul(wet));
      const fire = mix(tint, vec3(1, 0.95, 0.85), 0.25).mul(flash).mul(pow(facing, 1.5).mul(0.8).add(0.12)).mul(bump.mul(1.6).add(1)).mul(mix(1.5, 0.4, smoothstep(0, 0.7, along)).add(kernel.mul(1.1))); // it's inside the cell, so deepest where there's most of it
      const seen = c.mul(0.85).mul(lit.x).add(fire);
      return side ? mix(this.medium(look.negate()), seen, side) : seen; // the far side sinks into the tissue
    })();
    return mat;
  }

  /** The stain as light: green leans a little towards blue, or the warm lamps turn it yellow. */
  private stain(id: N): N {
    return this.pages.read(id, TINT).xyz;
  }

  private async makeCells(n: number) {
    const { f } = this;
    const own = n <= 15;
    const kinds = own ? n : SHAPES;
    // The best a cell can look at this preset, then plainer ones from these radii in px downwards.
    const levels = f.material >= 2 ? [[2, 46], [1, 13], [0, 3.4]] : f.material ? [[1, 22], [0, 3.4]] : [[1, 40], [0, 4.5]];
    const shapes = await cells(kinds, levels.map((l) => l[0]) as (0 | 1 | 2)[], f.material >= 3 ? (f.material >= 4 ? 1 : 0.5) : 0);
    if (this.gone) return;
    const mat = this.tissue();
    const far = speckle();
    for (let k = 0; k < kinds; k++) {
      const crowd = new Crowd([...levels.map(([, from], j) => ({ geometry: bodyOf(shapes[k][j]), from })), { geometry: far, from: 0 }], mat, own ? 1 : Math.ceil(n / kinds));
      this.kinds.push({ crowd, own: (i) => i % kinds === k });
      this.scene.add(...crowd.meshes);
    }
    if (this.extras) this.makeExtras(n, shapes.at(-1)!.at(-1)!, mat);
  }

  /** Cells between the pages' own, small and without colour: they fill the brain, and nothing else knows about them. */
  private makeExtras(n: number, shape: Neuron, mat: THREE.Material) {
    const { pages, night, extras } = this;
    const { spare, scale } = this.brain!;
    for (let k = 0; k < extras; k++) {
      for (const block of [AT, WAS]) pages.data.set([...spare.at.subarray(3 * k, 3 * k + 3), 1], pages.slot(n + k, block));
      pages.data.set(spare.out.subarray(3 * k, 3 * k + 3), pages.slot(n + k, OUT));
      pages.data.set([night ? 0.62 : 0.4, 0, (0.75 + 0.35 * ((k * 0.61803) % 1)) * scale, (k * 0.381) % 1], pages.slot(n + k, LOOK));
      pages.data.set(night ? [0.3, 0.42, 0.52, 1] : [0.42, 0.24, 0.1, 1], pages.slot(n + k, TINT));
    }
    this.alike = new Array<number>(n + extras).fill(1);
    this.crowd = new Crowd([{ geometry: bodyOf(shape), from: 0 }], mat, extras);
    this.scene.add(...this.crowd.meshes);
  }

  // --- Axons ---

  private makeAxons() {
    const { data, f, night, world } = this;
    const parts = [14, 22, f.cordPoints ? 64 : 34][f.links - 1];
    const cords = (this.cords = new Cords(world, data, parts, SLACK));
    if (cords.texture) this.own(cords.texture);
    this.sent = new THREE.InstancedBufferAttribute(this.firing.sent, 2);
    cords.geometry.setAttribute("aSent", this.sent);
    const { pair, hot, long } = cords;
    const [ra, rb] = [this.pages.read(pair.x, LOOK).z, this.pages.read(pair.y, LOOK).z];
    const s = fract(pair.x.mul(0.371).add(pair.y.mul(0.717)));
    // Axons wander: nothing in tissue runs straight.
    const roam = min(long.mul(0.075), 5);
    const wander = (t: N): N => {
      const w = sin(t.mul(3.1416)).mul(roam);
      const a = t.mul(min(long, 110)).mul(0.11); // long ones wander in longer curves, or their few parts would show
      return vec3(sin(a.add(s.mul(40))).add(sin(a.mul(2.3).add(s.mul(17))).mul(0.4)), sin(a.mul(1.2).add(s.mul(71))).add(sin(a.mul(2.7).add(s.mul(31))).mul(0.35)), cos(a.mul(0.9).add(s.mul(53)))).mul(w);
    };
    const knot = (id: N, now: boolean) => this.pages.read(id, now ? AT : WAS).xyz;
    // It ends in a bulb just short of the other cell's skin.
    const end = float(1).sub(rb.mul(BODY * 1.12).add(0.25).div(long)).max(0.5);
    const x = positionGeometry.x.add(0.5);
    const t = x.mul(end);
    // On the brain it follows its tract (tracts.ts); in a bundle it wanders less, so that they run side by side.
    const [c, d] = [attribute("aOut", "vec4"), attribute("aBack", "vec3")];
    if (this.tracts) {
      cords.geometry.setAttribute("aOut", new THREE.InstancedBufferAttribute(this.tracts.out, 4));
      cords.geometry.setAttribute("aBack", new THREE.InstancedBufferAttribute(this.tracts.back, 3));
      cords.geometry.setAttribute("aLong", new THREE.InstancedBufferAttribute(this.tracts.long, 1));
    }
    const dive = (at: boolean) => (t: N): N => {
      const [a, b, u] = [knot(pair.x, at), knot(pair.y, at), t.oneMinus()];
      return a.mul(u.mul(u).mul(u)).add(c.xyz.mul(u.mul(u).mul(t).mul(3))).add(d.mul(u.mul(t).mul(t).mul(3))).add(b.mul(t.mul(t).mul(t))).add(wander(t).mul(mix(0.35, 0.5, c.w)));
    };
    const [now, then] = this.brain ? [dive(true), dive(false)] : [cords.curve(true, knot, wander), cords.curve(false, knot, wander)];
    const [p, q] = [now(t), then(t)];
    const dir = normalize(now(t.add(0.012)).sub(now(t.sub(0.012).max(0))).add(vec3(1e-5, 0, 0)));
    const to = cameraPosition.sub(p);
    const side = normalize(cross(dir, to));
    const gone = t.mul(long); // units from the first cell's middle
    const left = end.sub(t).mul(long); // and from the synapse
    const root = ra.mul(0.34).mul(exp(gone.sub(ra.mul(0.6)).max(0).div(ra.mul(0.55)).negate())).mul(length(cross(dir, normalize(to)))); // seen end-on it's hidden in the body
    const bulb = exp(pow(left.sub(0.42).div(0.36), 2).negate()).mul(0.3);
    const beads = pow(sin(gone.mul(0.9).add(s.mul(20))).mul(0.5).add(0.5), 6).mul(0.05);
    const real = root.add(0.15).add(beads).add(bulb).mul(hot.mul(0.18).add(1)).mul(mix(0.45, 1, max(this.pages.read(pair.x, LOOK).x, this.pages.read(pair.y, LOOK).x).min(1))).mul(smoothstep(-0.02, 0.35, left).mul(0.9).add(0.1)).mul(smoothstep(ra.mul(0.42), ra.mul(0.78), gone)); // it starts at the skin
    const wide = max(real, length(to).mul(this.pixel).mul(0.6));
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, side: THREE.DoubleSide });
    mat.positionNode = p.add(side.mul(positionGeometry.y).mul(wide));
    if (f.temporal) mat.mrtNode = mrt({ velocity: motion(p, q) });
    const inside = this.brain && varying(c.w.mul(sin(t.mul(3.1416))));
    const since = attribute("aSent", "vec2");
    // Packed: WebGPU passes at most 16 values from vertex to fragment.
    const v1 = varying(vec4(x, positionGeometry.y, real.div(wide), hot));
    const v2 = varying(vec4(long, left, gone, s));
    const [vt, vs, vw, vh, vLong, vLeft, vGone, vSeed] = [v1.x, v1.y, v1.z, v1.w, v2.x, v2.y, v2.z, v2.w];
    const [vSide, vDir] = [varying(side), varying(dir)];
    const v3 = varying(vec4(this.lit(pair.x), this.lit(pair.y)));
    const [la, lb] = [v3.xy, v3.zw];
    const sides = this.brain && varying(vec2(this.facing(pair.x), this.facing(pair.y)));
    const [v4, v5] = [varying(vec4(this.stain(pair.x), since.x)), varying(vec4(this.stain(pair.y), since.y))];
    const [ta, tb, sentA, sentB] = [v4.xyz, v5.xyz, v4.w, v5.w];
    mat.colorNode = Fn(() => {
      const look = normalize(cameraPosition.sub(positionWorld));
      // Round, although it's a ribbon: the normal turns across it.
      const h = sqrt(vs.mul(vs).oneMinus().max(0));
      const grain = texture(this.noise, vec2(vGone.mul(0.19), vs.mul(0.12).add(vSeed))).r.sub(0.5);
      const n = normalize(vSide.mul(vs).add(look.mul(h)).add(vDir.mul(grain.mul(0.5))));
      const tint = mix(ta, tb, smoothstep(0.6, 1, vt)).toVar();
      const rim = pow(h.oneMinus(), 1.6);
      const lift = mix(min(la.x, lb.x), max(la.x, lb.x).max(1), vh);
      // On the surface a link fades with the side it's on; a tract inside shows from every side.
      const dim = sides ? lift.clamp(night ? 0.2 : 0.5, 1).mul(mix(mix(sides.x, sides.y, vt).mul(0.6), float(0.9), max(inside!, vh))).mul(this.form) : lift;
      const run = (t0: N, from: N): N => {
        const at = this.u.time.sub(t0).mul(SPEED);
        const d = from.sub(at);
        const tail = exp(d.min(0).mul(0.28)).mul(exp(d.max(0).mul(-1.6)));
        return tail.mul(smoothstep(vLong.add(14), vLong, at)).mul(smoothstep(0, 2, at)); // it dies away at the far end
      };
      // Faint ones take the fluid's colour rather than being see-through: the murk is laid on by depth.
      const murk = this.medium(look.negate());
      const pulse = run(sentA, vGone).add(run(sentB, vLong.sub(vGone))).mul(smoothstep(2, 6, vGone)); // inside the cell, the cell itself lights up
      if (!night) {
        const dye = mix(tint, vec3(dot(tint, vec3(0.33))), 0.2);
        const c = dye.mul(0.1).add(vec3(0.3, 0.16, 0.05).mul(rim.mul(0.5).add(0.12))).mul(grain.mul(0.7).add(1)).add(dye.mul(pulse).mul(0.9));
        return vec4(mix(murk, c, dim.clamp(this.brain ? 0 : 0.5, 1)), vw);
      }
      const lamp = normalize(vec3(-0.45, 0.62, -0.5));
      const flesh = mix(tint, vec3(0.5, 0.62, 0.72), smoothstep(4, 14, vGone).mul(smoothstep(1, 8, vLeft)).mul(0.42)); // its cell's colour at the root
      const c = flesh.mul(dot(n, lamp).mul(0.5).add(0.5).mul(0.3).add(h.mul(0.1)).mul(exp(vGone.mul(-0.16)).mul(0.7).add(1))).mul(grain.mul(1.1).add(1)).add(flesh.mul(rim).mul(0.3))
        .add(tint.mul(exp(vLeft.mul(-1.4))).mul(0.18)).add(vec3(0.9, 0.97, 1).mul(pow(dot(reflectOf(look, n), lamp).max(0), 28)).mul(0.18));
      const fire = mix(tint, vec3(1, 0.93, 0.8), 0.4).mul(pulse).mul(h.mul(0.8).add(0.3)).mul(3.2);
      return vec4(mix(murk, c, dim.clamp(this.brain ? 0 : 0.2, 1)).add(fire), vw.max(pulse.clamp(0, 1).mul(0.8)));
    })();
    if (this.brain) {
      // Tracts shine through the surface, faintly; the open page's links are drawn over everything.
      const over = mat.clone() as THREE.MeshBasicNodeMaterial;
      over.positionNode = p.add(side.mul(positionGeometry.y).mul(wide).mul(max(hot, smoothstep(0.6, 0.9, c.w))));
      const line = mat.colorNode as N;
      over.colorNode = vec4(line.rgb, line.a.mul(mix(inside!.mul(inside!).mul(night ? 0.6 : 0.4), 1, vh)).mul(smoothstep(0.7, 1, this.form)));
      over.mrtNode = mat.mrtNode;
      over.depthTest = over.depthWrite = false;
      this.open = new THREE.Mesh(cords.geometry, over);
      this.open.frustumCulled = false;
      this.open.renderOrder = 5;
      this.scene.add(this.open);
    }
    this.axons = new THREE.Mesh(cords.geometry, mat);
    this.axons.frustumCulled = false;
    this.axons.renderOrder = 2;
    this.scene.add(this.axons);
  }

  // --- Synapses ---

  /** What an impulse sets free at the synapse: a puff of specks that spreads and fades. */
  private makeBursts() {
    const each = Math.round(SPECKS * Math.min(1, 0.3 + this.f.decoration * 0.25));
    const geo = quads(BURSTS * each);
    const [spots, tints] = [uniformArray(this.bursts), uniformArray(this.burstOf)];
    const k = instanceIndex.mod(BURSTS);
    const [b, tint] = [spots.element(k), tints.element(k)];
    const age = this.u.time.sub(b.w);
    const own = vec3(hash(instanceIndex), hash(instanceIndex.add(5000)), hash(instanceIndex.add(9000)));
    const dir = normalize(own.sub(0.5).add(1e-4));
    const at = b.xyz.add(dir.mul(exp(age.mul(-2.4)).oneMinus()).mul(own.x.mul(2.6).add(0.5)));
    const size = own.y.mul(0.09).add(0.05);
    const to = cameraPosition.sub(at);
    const x = normalize(cross(vec3(0, 1, 0), to));
    const wide = max(size, length(to).mul(this.pixel).mul(0.9)).mul(age.lessThan(1.6).select(1, 0));
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: this.night ? THREE.AdditiveBlending : THREE.NormalBlending });
    mat.positionNode = at.add(x.mul(positionGeometry.x).add(normalize(cross(to, x)).mul(positionGeometry.y)).mul(wide));
    const fade = varying(smoothstep(0, 0.2, age).mul(smoothstep(1.6, 0.3, age)).mul(size.div(wide.max(1e-3)).min(1)));
    const c = varying(tint.xyz);
    mat.colorNode = Fn(() => {
      const d = length(uv().sub(0.5)).mul(2);
      const a = smoothstep(1, 0.3, d).mul(fade);
      return this.night ? vec4(mix(c, vec3(1, 0.92, 0.8), 0.35).mul(a).mul(2.4), 1) : vec4(c.mul(0.3), a.mul(0.8));
    })();
    this.burstMesh = new THREE.Mesh(geo, mat);
    this.burstMesh.frustumCulled = false;
    this.burstMesh.renderOrder = 7;
    this.scene.add(this.burstMesh);
  }

  /** On the brain an impulse arrives along its tract, not straight from the other page. */
  private comesFrom(k: number, way: 0 | 1): V3 | null {
    if (!this.tracts) return null;
    const { out, back } = this.tracts;
    return (way ? [out[4 * k], out[4 * k + 1], out[4 * k + 2]] : [back[3 * k], back[3 * k + 1], back[3 * k + 2]]) as V3;
  }
  private puff(k: number, way: 0 | 1) {
    const { pairs } = this.data;
    const [i, j] = [pairs[2 * k + way], pairs[2 * k + 1 - way]];
    const [a, b] = [this.comesFrom(k, way) ?? this.at(i), this.at(j)];
    const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) || 1;
    const r = this.radius[j] * BODY * 1.1 + 0.3;
    const s = this.burst++ % BURSTS;
    this.bursts[s].set(b[0] + ((a[0] - b[0]) / d) * r, b[1] + ((a[1] - b[1]) / d) * r, b[2] + ((a[2] - b[2]) / d) * r, this.time);
    const o = this.pages.slot(i, TINT);
    this.burstOf[s].set(this.pages.data[o], this.pages.data[o + 1], this.pages.data[o + 2], 1);
  }

  private makeDrift() {
    const { night, f } = this;
    const wide = Math.max(this.extent * 2.6, 90);
    const count = Math.round(520 * f.decoration);
    const t = this.u.time;
    this.drift = this.own(adrift({
      count, life: 16, lag: 1.1, reach: this.extent * 0.2, shove: 14, least: 0.8, solid: !night,
      spot: (k) => vec3(hash(k), hash(k.add(count)), hash(k.add(2 * count))).sub(0.5).mul(vec3(wide, wide * 0.8, wide)),
      flow: (p) => vec3(0.5, -0.25, 0.2).add(swirl(p, t, 26, 1.3)),
      size: (own) => pow(own, 5).mul(0.42).add(0.06),
      colour: (own) => (night ? mix(vec3(0.1, 0.17, 0.24), vec3(0.24, 0.26, 0.22), own) : vec3(0.26, 0.12, 0.04)),
      shape: (d) => smoothstep(1, 0.35, d).mul(0.6),
    }, this.stage.renderer, this.u, this.pixel, this.pages, this.shown, f.feels, f.temporal));
    this.scene.add(this.drift.mesh);
  }

  // --- Changes ---

  protected paint() {
    if (!this.axons) return;
    const { ctx, state, data, pages, night } = this;
    const c = nodeColours(ctx.tokens, data, state.colourMode === "group");
    for (let i = 0; i < data.nodes.length; i++) {
      const peak = Math.max(c[3 * i], c[3 * i + 1], c[3 * i + 2], 1e-3);
      pages.data.set([c[3 * i] / peak, c[3 * i + 1] / peak, c[3 * i + 2] / peak, 1], pages.slot(i, TINT));
    }
    if (this.areas) {
      // Each region faintly in its cluster's colour. Coloured by group, a region has no colour of its own.
      const byGroup = state.colourMode === "group";
      const own = clusterColours(ctx.tokens, data.whole.clusters.map((q) => q.id));
      const { area } = this.brain!.skin;
      const to = this.areas.array as Float32Array;
      for (let i = 0; i < area.length; i++) for (let a = 0; a < 3; a++) to[3 * i + a] = byGroup ? (night ? [0.35, 0.6, 0.85] : [0.95, 0.65, 0.33])[a] : own[3 * area[i] + a];
      this.areas.needsUpdate = true;
    }
    const main = state.hover ?? state.selected;
    this.cords.mark(main);
  }

  protected cut(nodes: number, links: number) {
    this.cords.cut(links);
    this.axons.visible = links > 0;
    if (this.open) this.open.visible = links > 0;
    this.shown.value = nodes;
  }

  /** Opening a page makes its cell fire; the others follow when the impulses reach them. */
  wave(from: number) {
    this.firing.excite(from);
    if (this.brain) this.startRipple(from);
  }
  protected pulsed(at: V3) {
    // What the pulse washes over fires, nearest first.
    const near = [...this.data.nodes.keys()].filter((i) => i < this.state.shownNodes)
      .map((i) => [Math.hypot(...this.at(i).map((v, a) => v - at[a])), i]).sort((a, b) => a[0] - b[0]);
    for (const [d, i] of near.slice(0, 6)) if (d < 0.5 * this.rig.dist) this.firing.excite(i);
  }

  protected tick(dt: number) {
    const { camera, state } = this;
    this.pixel.value = this.rig.tall / Math.max(1, this.height.value);
    this.depth.value = this.rig.dist;
    this.toWorld.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    for (const { crowd, own } of this.kinds) crowd.sort(this, this.height.value, own);
    this.cords.move(this.time, camera.position, state.shownLinks);
    this.form.value = Math.min(1, this.form.value + dt / 3);
    for (const m of this.skins) m.visible = this.form.value > 0.55;
    this.crowd?.sort({ inView: () => this.extrasInView() }, 1);
    if (dt <= 0) return;
    if (this.brain) this.ripple(dt);
    this.firing.step(dt, state.shownNodes, state.shownLinks, state.hover, (i) => {
      this.flare(i, 0.9);
      if (this.brain && this.time - this.lastRipple > 6) this.startRipple(i);
    }, (k, way) => this.puff(k, way));
    this.sent.needsUpdate = true;
  }

  private startRipple(i: number) {
    const k = this.rippleAge.indexOf(Math.max(...this.rippleAge));
    this.lastRipple = this.time;
    this.rippleAge[k] = 0;
    this.ripples[k].set(...this.at(i), 0);
  }
  /** Waves of firing: every cell the front passes may fire, fewer the further it gets, and only on its own half. */
  private ripple(dt: number) {
    const mm = this.brain!.scale;
    this.ripples.forEach((w, k) => {
      if (this.rippleAge[k] > RIPPLE_S) return void (w.w = 0);
      const from = w.w * RIPPLE_MM * mm;
      const s = Math.min(1, (this.rippleAge[k] += dt) / RIPPLE_S);
      w.w = s * (1.6 - 0.6 * s); // it slows down
      const to = w.w * RIPPLE_MM * mm;
      const p = this.world.pos;
      for (let i = 0; i < this.state.shownNodes; i++) {
        const d = Math.hypot(p[3 * i] - w.x, p[3 * i + 1] - w.y, p[3 * i + 2] - w.z);
        if (d > from && d <= to && p[3 * i] * w.x > 0 && (i * 0.61803) % 1 > 0.35 + 0.6 * s) this.firing.excite(i);
      }
    });
  }

  protected before(renderer: THREE.WebGPURenderer) {
    if (this.drift && !this.state.reducedMotion) renderer.compute(this.drift.step);
  }
}

/** Brings clusters together: tissue has no empty rooms in it. Stragglers come in further than the rest. */
function gather(home: Float32Array, clusterOf: ArrayLike<number>, share: number, tail: boolean) {
  const sums = new Map<number, number[]>();
  const n = home.length / 3;
  for (let i = 0; i < n; i++) {
    const s = sums.get(clusterOf[i]) ?? [0, 0, 0, 0];
    for (let a = 0; a < 3; a++) s[a] += home[3 * i + a];
    s[3]++;
    sums.set(clusterOf[i], s);
  }
  const far = Float32Array.from({ length: n }, (_, i) => Math.hypot(home[3 * i], home[3 * i + 1], home[3 * i + 2])).sort()[Math.floor(0.8 * n)];
  for (let i = 0; i < n; i++) {
    const s = sums.get(clusterOf[i])!;
    for (let a = 0; a < 3; a++) home[3 * i + a] -= (share * s[a]) / s[3];
    const d = Math.hypot(home[3 * i], home[3 * i + 1], home[3 * i + 2]);
    const most = 0.62 * far;
    if (tail && d > most) for (let a = 0; a < 3; a++) home[3 * i + a] *= (most + (d - most) * 0.35) / d;
  }
}

const reflectOf = (look: N, n: N): N => n.mul(dot(n, look).mul(2)).sub(look);

/** A cell too far away for its shape to be made out: a small body with five spikes, never a dot. */
function speckle() {
  const [p, n, b, index]: number[][] = [[], [], [], []];
  const body = new THREE.IcosahedronGeometry(0.95, 1);
  const at = body.attributes.position.array;
  for (let k = 0; k < at.length; k += 3) {
    p.push(at[k] * 0.9, at[k + 1] * 1.25, at[k + 2] * 0.9);
    n.push(at[k] / 0.95, at[k + 1] / 0.95, at[k + 2] / 0.95);
    b.push(0, 0.8, 0.5);
    index.push(k / 3);
  }
  const ways = [[0.1, 1, 0.1], [-0.8, -0.5, 0.3], [0.7, -0.6, 0.4], [0.1, -0.5, -0.9], [0.6, 0.3, -0.6]];
  ways.forEach((w, j) => {
    const d = new THREE.Vector3(...(w as V3)).normalize();
    const x = new THREE.Vector3(d.y, -d.x, 0.3).cross(d).normalize();
    const y = d.clone().cross(x);
    const [first, long] = [p.length / 3, j ? 4.2 : 6.2];
    for (let k = 0; k < 3; k++) {
      const s = x.clone().multiplyScalar(Math.cos(2.0944 * k)).addScaledVector(y, Math.sin(2.0944 * k));
      const foot = d.clone().multiplyScalar(0.6).addScaledVector(s, 0.42);
      p.push(...foot.toArray());
      n.push(...s.toArray());
      b.push(0.05, 0.4, j / 5);
    }
    p.push(...d.clone().multiplyScalar(long).toArray());
    n.push(...d.toArray());
    b.push(1, 0.03, j / 5);
    for (let k = 0; k < 3; k++) index.push(first + k, first + ((k + 1) % 3), first + 3);
  });
  body.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute("aBranch", new THREE.Float32BufferAttribute(b, 3));
  g.setIndex(index);
  return g;
}
