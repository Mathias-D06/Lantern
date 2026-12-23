// What several styles are built from: things drawn once per page with as much detail as they need, the cords between
// pages, and small stuff adrift in the air or the water.
import * as THREE from "three/webgpu";
import type { Features } from "./features";
import { AT, LOOK, motion, TINT, TSL, type N, type PageData } from "./nodes";
import { CORD_POINTS, type World } from "./physics";
import type { Data } from "./types";

const {
  Fn, If, attribute, cameraPosition, cross, dot, exp, floor, fract, hash, instancedArray, instanceIndex, ivec2, length,
  max, mix, mrt, normalize, positionGeometry, pow, smoothstep, sqrt, textureLoad, uv, varying, vec3, vec4,
} = TSL;
type V3 = [number, number, number];

/** n copies of a square from -1 to 1. */
export function quads(n: number) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.instanceCount = n;
  return g;
}

export const ids = (n: number, first = 0) => new THREE.InstancedBufferAttribute(Float32Array.from({ length: n }, (_, i) => first + i), 1);

interface Seen {
  inView(): { ids: number[]; px: number[] };
}

/** One kind of thing per page, drawn with as much detail as its size on screen deserves, and not at all outside it. */
export class Crowd {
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
  /** `own`: which pages are of this kind; all of them without it. */
  sort(s: Seen, height: number, own?: (i: number) => boolean) {
    const count = this.from.map(() => 0);
    const seen = s.inView();
    for (const i of seen.ids) {
      if (own && !own(i)) continue;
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

/** One ribbon per link, bent on the GPU: along the simulated cord where the link has one, else as it would hang. */
export class Cords {
  readonly geometry = new THREE.InstancedBufferGeometry();
  /** Shader inputs per link: its two pages, whether it touches the page in focus, and its length. */
  readonly pair: N = attribute("aPair", "vec2");
  readonly hot: N = attribute("aHot", "float");
  readonly long: N = attribute("aLong", "float");
  readonly texture: THREE.DataTexture | null = null;
  private slotOf: THREE.InstancedBufferAttribute;
  private hotOf: THREE.InstancedBufferAttribute;
  private at = -1;

  constructor(private world: World, private data: Data, parts: number, slack: number) {
    const n = Math.max(1, data.pairs.length / 2);
    const strip = new THREE.PlaneGeometry(1, 2, parts, 1); // x runs along the cord, y across it
    const g = this.geometry;
    g.index = strip.index;
    g.setAttribute("position", strip.attributes.position);
    g.setAttribute("aPair", new THREE.InstancedBufferAttribute(Float32Array.from(data.pairs.length ? data.pairs : [0, 0]), 2));
    g.setAttribute("aSlot", (this.slotOf = new THREE.InstancedBufferAttribute(new Float32Array(n).fill(-1), 1)));
    g.setAttribute("aHot", (this.hotOf = new THREE.InstancedBufferAttribute(new Float32Array(n), 1)));
    g.setAttribute("aLong", new THREE.InstancedBufferAttribute(Float32Array.from({ length: n }, (_, k) => {
      if (!data.pairs.length) return 1;
      const [a, b] = [3 * data.pairs[2 * k], 3 * data.pairs[2 * k + 1]];
      const h = world.home;
      return slack * Math.hypot(h[a] - h[b], h[a + 1] - h[b + 1], h[a + 2] - h[b + 2]);
    }), 1));
    const slots = world.cordPair.length;
    if (!slots) return;
    this.texture = new THREE.DataTexture(new Float32Array(CORD_POINTS * slots * 2 * 4), CORD_POINTS, slots * 2, THREE.RGBAFormat, THREE.FloatType);
    this.texture.needsUpdate = true;
  }

  /** Where the cord is at t, 0..1 along it, now or a frame ago. `knot`: where it's tied to a page; `extra`: added on top. */
  curve(now: boolean, knot: (id: N, now: boolean) => N, extra: (t: N, a: N, b: N, span: N) => N = () => vec3(0)): (t: N) => N {
    const { texture, long } = this;
    const slot = attribute("aSlot", "float");
    const slots = this.world.cordPair.length;
    const [a, b] = [knot(this.pair.x, now), knot(this.pair.y, now)];
    const span = length(b.sub(a)).max(1e-3);
    const sag = span.mul(sqrt(long.div(span).sub(1).max(0).mul(0.375)));
    return (t: N) => {
      const add = extra(t, a, b, span);
      const hung = mix(a, b, t).sub(vec3(0, sag.mul(4).mul(t).mul(t.oneMinus()), 0)).add(add);
      if (!texture) return hung;
      const k = t.mul(CORD_POINTS - 1);
      const row = slot.max(0).add(now ? 0 : slots).toInt();
      const at = (o: number) => textureLoad(texture, ivec2(floor(k).add(o).clamp(0, CORD_POINTS - 1).toInt(), row)).xyz;
      const [p0, p1, p2, p3, u] = [at(-1), at(0), at(1), at(2), fract(k)];
      // A smooth curve through the points, not a chain of straight pieces.
      const soft = p1.add(p2.sub(p0).mul(0.5).mul(u)).add(p0.sub(p1.mul(2.5)).add(p2.mul(2)).sub(p3.mul(0.5)).mul(u.mul(u)))
        .add(p1.sub(p2).mul(1.5).add(p3.sub(p0).mul(0.5)).mul(u.mul(u).mul(u)));
      return slot.lessThan(0).select(hung, soft.add(add));
    };
  }

  /** Marks the links of the page in focus. */
  mark(main: number | null) {
    const hot = this.hotOf.array as Float32Array;
    const { pairs } = this.data;
    for (let k = 0; k < pairs.length / 2; k++) hot[k] = main !== null && (pairs[2 * k] === main || pairs[2 * k + 1] === main) ? 1 : 0;
    this.hotOf.needsUpdate = true;
  }

  /** The first `links` links exist. */
  cut(links: number) {
    this.geometry.instanceCount = links;
    this.at = -1;
  }

  /** Each frame: the simulated points for the shader. Every half second they go to the links nearest to the camera. */
  move(time: number, camera: THREE.Vector3, links: number) {
    const { world, texture, data } = this;
    if (!texture) return;
    let fresh: Int32Array | null = null; // which link each slot held before
    if (time - this.at > 0.5 || time < this.at || this.at < 0) {
      this.at = time;
      const p = world.pos;
      fresh = Int32Array.from(world.cordPair);
      const near = (i: number) => (p[3 * i] - camera.x) ** 2 + (p[3 * i + 1] - camera.y) ** 2 + (p[3 * i + 2] - camera.z) ** 2;
      world.chooseCords((k) => Math.min(near(data.pairs[2 * k]), near(data.pairs[2 * k + 1])), links);
      const slot = this.slotOf.array as Float32Array;
      slot.fill(-1);
      world.cordPair.forEach((k, s) => k >= 0 && (slot[k] = s));
      this.slotOf.needsUpdate = true;
    }
    const d = texture.image.data as unknown as Float32Array;
    d.copyWithin(d.length / 2, 0, d.length / 2);
    for (let k = 0; k < world.cords.length / 3; k++) for (let a = 0; a < 3; a++) d[4 * k + a] = world.cords[3 * k + a];
    // A cord that has just been given to another link has no last frame of its own.
    const row = 4 * CORD_POINTS;
    if (fresh) for (let s = 0; s < fresh.length; s++) if (fresh[s] !== world.cordPair[s]) d.copyWithin(d.length / 2 + s * row, s * row, (s + 1) * row);
    texture.needsUpdate = true;
  }
}

export interface Adrift {
  count: number;
  /** Where one starts out, from a random seed. */
  spot: (k: N) => N;
  /** The speed of the air or water at a place. */
  flow: (p: N) => N;
  /** Seconds it lasts, how fast it takes on the flow's speed, and when it's lost earlier. */
  life: number;
  lag: number;
  gone?: (p: N) => N;
  /** The pointer's breeze reaches this far; pages push within a few units, this hard. */
  reach: number;
  shove: number;
  /** Radius from a random 0..1, and never smaller than this many pixels: then it's fainter instead. */
  size: (own: N) => N;
  least: number;
  /** Its colour, from a random 0..1. */
  colour: (own: N) => N;
  /** How it fades from its middle (0) to its edge (1). */
  shape?: (d: N) => N;
  solid?: boolean;
}

/** Specks moved on the GPU by the flow, the pointer and the pages. */
export function adrift(
  o: Adrift, renderer: THREE.WebGPURenderer, u: Record<"time" | "dt" | "frame" | "breeze" | "breezeAt" | "breezeTo", N>, pixel: N,
  pages: PageData, shown: N, feels: number, velocity: boolean,
) {
  const { count } = o;
  const [pos, vel, was] = [instancedArray(count, "vec4"), instancedArray(count, "vec3"), instancedArray(count, "vec3")];
  const start = Fn(() => {
    pos.element(instanceIndex).assign(vec4(o.spot(instanceIndex), hash(instanceIndex.add(7 * count)).mul(o.life)));
    vel.element(instanceIndex).assign(vec3(0));
    was.element(instanceIndex).assign(o.spot(instanceIndex));
  })().compute(count);
  const step = Fn(() => {
    const [p, v] = [pos.element(instanceIndex), vel.element(instanceIndex)];
    was.element(instanceIndex).assign(p.xyz);
    const air = o.flow(p.xyz).toVar();
    if (feels) {
      const from = p.xyz.sub(u.breezeAt);
      const off = from.sub(u.breezeTo.mul(dot(from, u.breezeTo)));
      air.addAssign(u.breeze.mul(exp(dot(off, off).div(o.reach * o.reach).negate())).mul(1.6));
    }
    if (feels > 1) {
      // One page a frame, at random: over a second every speck has felt the pages round it.
      const page = pages.read(hash(instanceIndex.add(u.frame.mul(131).toUint())).mul(shown).toInt(), AT).xyz;
      const away = p.xyz.sub(page);
      air.addAssign(away.div(max(dot(away, away), 4)).mul(o.shove));
    }
    v.addAssign(air.sub(v).mul(u.dt.mul(o.lag).min(1)));
    p.addAssign(vec4(v.mul(u.dt), u.dt));
    const old = p.w.greaterThan(o.life);
    If(o.gone ? old.or(o.gone(p.xyz)) : old, () => {
      const next = o.spot(instanceIndex.add(u.time.mul(60).toUint().mul(17)));
      p.assign(vec4(next, 0));
      was.element(instanceIndex).assign(next);
      v.assign(vec3(0));
    });
  })().compute(count);
  renderer.compute(start);
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: o.solid ? THREE.NormalBlending : THREE.AdditiveBlending });
  const at = pos.toAttribute();
  const to = cameraPosition.sub(at.xyz);
  const right = normalize(cross(vec3(0, 1, 0), to));
  const up = o.solid ? normalize(cross(to, right)) : vec3(0, 1, 0);
  const own = hash(instanceIndex.add(5 * count));
  const real = o.size(own);
  const size = max(real, length(to).mul(pixel).mul(o.least));
  const off = right.mul(positionGeometry.x).add(up.mul(positionGeometry.y)).mul(size);
  mat.positionNode = at.xyz.add(off);
  if (velocity) mat.mrtNode = mrt({ velocity: motion(at.xyz.add(off), was.toAttribute().add(off)) });
  const life = varying(smoothstep(0, 1.2, at.w).mul(smoothstep(o.life, o.life * 0.67, at.w)).mul(pow(real.div(size), 1.4)));
  const vOwn = varying(own);
  mat.colorNode = Fn(() => {
    const d = length(uv().sub(0.5)).mul(2);
    d.greaterThan(1).discard();
    const a = (o.shape ?? ((x: N) => exp(x.mul(x).mul(-4))))(d).mul(life);
    return o.solid ? vec4(o.colour(vOwn), a) : vec4(o.colour(vOwn).mul(a), 1);
  })();
  const mesh = new THREE.Mesh(quads(count), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  const dispose = () => {
    // Freed with nothing else: a material doesn't own the buffers it reads.
    for (const c of [start, step] as N[]) c.dispose();
    for (const b of [pos, vel, was] as N[]) b.value.dispose();
  };
  return { step: step as unknown as THREE.ComputeNode, mesh, dispose };
}

/** The order to draw see-through pages in: farthest first. */
export class Farthest {
  private far: Float32Array;
  private all: Uint32Array;
  constructor(n: number) {
    this.far = new Float32Array(n);
    this.all = new Uint32Array(n);
  }
  sort(pos: ArrayLike<number>, n: number, from: THREE.Vector3, out: THREE.BufferAttribute) {
    const { far } = this;
    const list = this.all.subarray(0, n);
    for (let i = 0; i < n; i++) {
      far[i] = (pos[3 * i] - from.x) ** 2 + (pos[3 * i + 1] - from.y) ** 2 + (pos[3 * i + 2] - from.z) ** 2;
      list[i] = i;
    }
    list.sort((a, b) => far[b] - far[a]);
    (out.array as Float32Array).set(list);
    out.needsUpdate = true;
  }
}

/** A cheap wandering flow: two sizes of swirl that drift with time. */
export const swirl = (p: N, t: N, wide: number, power: number): N => {
  const { sin, cos } = TSL;
  const at = (k: number, a: number, o: number): N => {
    const q = p.mul(k / wide).add(vec3(t.mul(0.2), o, t.mul(-0.13)));
    return vec3(sin(q.y).sub(cos(q.z)), sin(q.z).sub(cos(q.x)).mul(0.6), sin(q.x).sub(cos(q.y))).mul(a);
  };
  return at(1, power, 0).add(at(3, power / 2, 7));
};

export type { V3 };

/** Light that has the shade it casts worked into it already: added on top of what's left of the light behind. */
export function over(mat: THREE.Material) {
  mat.blending = THREE.CustomBlending;
  mat.blendSrc = THREE.OneFactor;
  mat.blendDst = THREE.OneMinusSrcAlphaFactor;
}

/** Threads of glowing gas between pages. */
export class Threads {
  readonly mesh: THREE.Mesh;
  private links: THREE.InstancedBufferAttribute;
  constructor(pages: PageData, noise: THREE.Texture, f: Features, pixel: N, time: N, private most: number, shape: {
    /** Where a point appears, and how much of its light gets through. */
    place: (p: N) => N;
    /** The way from page a to page b, t from 0 to 1; `s` is the link's own number. */
    way: (a: N, b: N, t: N, s: N) => N;
  }) {
    const { abs, attribute, cameraPosition, cross, exp, fract, length, max, mix, mrt, normalize, positionGeometry, smoothstep, texture, varying, vec2, vec3, vec4 } = TSL;
    const strip = new THREE.PlaneGeometry(1, 2, [24, 36, 56][f.links - 1], 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = strip.index;
    geo.setAttribute("position", strip.attributes.position);
    this.links = new THREE.InstancedBufferAttribute(new Float32Array(3 * most), 3);
    geo.setAttribute("aLink", this.links);
    geo.instanceCount = 0;
    const link = attribute("aLink", "vec3"); // its two pages, and how bright
    const read = (id: N) => pages.read(id, AT).xyz;
    const [a, b] = [read(link.x), read(link.y)];
    const s = fract(link.x.mul(0.371).add(link.y.mul(0.717)));
    const t = positionGeometry.x.add(0.5);
    const now = shape.place(shape.way(a, b, t, s));
    const next = shape.place(shape.way(a, b, t.add(0.01), s)).xyz;
    const to = cameraPosition.sub(now.xyz);
    const side = normalize(cross(next.sub(now.xyz).add(vec3(1e-5, 0, 0)), to));
    const swell = pages.read(link.x, LOOK).z.mul(exp(t.mul(-9))).add(pages.read(link.y, LOOK).z.mul(exp(t.oneMinus().mul(-9)))).mul(0.24).add(0.13);
    const wide = max(swell, length(to).mul(pixel).mul(1.6));
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthFunc: THREE.AlwaysDepth, side: THREE.DoubleSide });
    over(mat);
    mat.positionNode = now.xyz.add(side.mul(positionGeometry.y).mul(wide));
    if (f.temporal) mat.mrtNode = mrt({ velocity: motion(now.xyz) });
    const v = varying(vec4(t, positionGeometry.y, length(b.sub(a)), s));
    const [ta, tb] = [varying(pages.read(link.x, TINT).xyz), varying(pages.read(link.y, TINT).xyz)];
    const seen = varying(now.w.mul(link.z).mul(pages.read(link.x, AT).w).mul(pages.read(link.y, AT).w));
    mat.colorNode = TSL.Fn(() => {
      const flow = v.x.mul(v.z).mul(0.045);
      const n = texture(noise, vec2(flow.sub(time.mul(0.06)), v.y.mul(0.09).add(v.w))).r.mul(0.6)
        .add(texture(noise, vec2(flow.mul(2.7).sub(time.mul(0.11)), v.y.mul(0.3).add(v.w.mul(3)))).g.mul(0.4));
      const edge = exp(v.y.mul(v.y).mul(-3.2)).mul(smoothstep(1, 0.7, abs(v.y)));
      const thread = smoothstep(0.4, 0.66, n.add(edge.mul(0.1))).mul(edge).toVar();
      edge.lessThan(0.08).discard();
      const c = mix(ta, tb, smoothstep(0.15, 0.85, v.x));
      return vec4(mix(c, vec3(1, 0.95, 0.88), edge.mul(0.12)).mul(thread.mul(0.55).add(edge.mul(0.07))).mul(seen), thread.mul(0.4).mul(seen));
    })();
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  /** Draws the first `links` pairs, each as bright as `level` says; 0 leaves it out. */
  show(pairs: ArrayLike<number>, links: number, level: (i: number, j: number) => number) {
    const out = this.links.array as Float32Array;
    let n = 0;
    for (let k = 0; k < links && n < this.most; k++) {
      const l = level(pairs[2 * k], pairs[2 * k + 1]);
      if (l > 0) out.set([pairs[2 * k], pairs[2 * k + 1], l], 3 * n++);
    }
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = n;
    this.mesh.visible = n > 0;
    this.links.needsUpdate = true;
  }
}
