// Constellation: a star chart. Each cluster is a constellation, a real one as long as there are any (assign.ts); its lines
// are that figure's, and the real links show for the page in focus. Dark is the night sky from a dark place, with pages as its bright stars. Light is a plate from an
// old engraved atlas (atlas.ts) lying on a desk, where colour is a hand-laid wash. Written from the pictures listed in
// docs/research/graph-realism.md.
import * as THREE from "three/webgpu";
import { burinLine, ink, paper, print, raking, ruled, starMark, stipple, wash } from "../atlas";
import { skyOf, type Sky } from "../figure-layout";
import { AT, LOOK, motion, seedOf, TINT, TSL, WAS, type N } from "../nodes";
import { ids, over, quads } from "../parts";
import { captions } from "../lettering";
import type { Feel } from "../physics";
import type { View } from "../rig";
import { milkyWay, starfield } from "../sky";
import { StageStyle } from "../stage";
import { noiseTexture } from "../textures";
import { clusterColours, nodeColours } from "../tokens";
import type { Place } from "../types";

const {
  Fn, abs, atan, attribute, cameraPosition, cos, dot, exp, float, floor, fract, hash, instanceIndex, length, max, min, mix, mrt,
  normalize, positionGeometry, positionWorld, pow, sin, smoothstep, step, texture, uniform, uv, varying, vec2, vec3, vec4,
} = TSL;

const FEEL: Feel = { homeHz: 0.75, homeDamping: 0.22, linkHz: 0.5, drag: 0.15, gap: 0, most: 320 };
const INK: Feel = { homeHz: 1.1, homeDamping: 0.55, linkHz: 0.35, drag: 0.4, gap: 0, most: 260, flat: true };
const HOT = 200; // links of the page in focus that are drawn at most
const TILT = 0.24; // how far above the horizon the chart's middle stands, in radians
const HALF: [number, number] = [210, 150]; // the sheet, in mm from its middle
const WASH = 224; // the colouring's own map, texels a side

const PAPER = [0.83, 0.74, 0.56]; // what the sheet throws back
/** The pigment that looks like this colour (linear) on cream paper, through the wash round the figure and the dab on the
 *  star. What two thin coats can't reach is mixed paler, which keeps its hue. */
export function pigment(rgb: number[]): number[] {
  const [wash, dab] = [0.35, 0.5]; // how much each coat covers, about
  const least = (1 - wash) * (1 - dab);
  const srgb = new THREE.Color(...(rgb as [number, number, number])).convertLinearToSRGB().toArray();
  const top = Math.max(...srgb, 1e-3);
  for (let pale = 0; ; pale += 0.04) {
    const goal = new THREE.Color(...(srgb.map((v) => v / top + (1 - v / top) * Math.min(1, pale)) as [number, number, number])).convertSRGBToLinear().toArray();
    const through = goal.map((v, k) => v / PAPER[k]);
    const most = Math.max(...through);
    const need = through.map((v) => (v / most) * top ** 0.55); // a darker colour is laid on darker
    if (Math.min(...need) < least && pale < 1) continue;
    // Solve (1 - wash + wash f)(1 - dab + dab f) = need for f.
    const [a, b] = [wash * dab, (1 - wash) * dab + wash * (1 - dab)];
    return need.map((v) => Math.min(1, Math.max(0, (-b + Math.sqrt(Math.max(0, b * b - 4 * a * (least - v)))) / (2 * a))));
  }
}

/** A page that's hidden but is a star of a figure: drawn dimly, as part of the sky. Nothing else knows about it. */
interface Ghost {
  slot: number;
  /** It's there once so many of the visible pages are. */
  from: number;
}

export class ConstellationStyle extends StageStyle {
  private half: [number, number] = [10, 10]; // of the whole chart
  private D = 100; // how far away the whole chart is seen from
  private big = 1;
  private mm = 1; // millimetres on the sheet per unit
  private fine = 1; // how small the engraver's work is: 1 on a plate with few stars
  private chart!: Sky;
  /** The figures' lines, as places in `pages`, and how many visible pages it takes for each to show. */
  private tree: [number, number, number][] = [];
  private ghosts: Ghost[] = [];
  /** Each figure's name, the middle, top and bottom of its stars, and how many visible pages it takes to be there. */
  private names: { text: string; own: boolean; c: number; x: number; top: number; bottom: number; wide: number; from: number }[] = [];
  private shown = uniform(-1);
  private spots!: Float32Array; // x y z of the pages and then the ghosts
  readonly steady = true;
  private each: THREE.Mesh[] = [];
  private noise!: THREE.Texture;
  private pixel = uniform(0.001);
  private lines!: {
    mesh: THREE.Mesh; pair: THREE.InstancedBufferAttribute; look: THREE.InstancedBufferAttribute;
    level: Float32Array; drawn: Float32Array; hot: number[]; main: number | null; still: boolean;
  };
  private hills: THREE.Group | null = null;
  private meteor = { from: uniform(new THREE.Vector3(0, 0, -1)), to: uniform(new THREE.Vector3(0.1, 0, -1)), at: uniform(2), by: uniform(0), next: 9, count: 0, mesh: null as THREE.Mesh | null };
  private washes: THREE.DataTexture | null = null;
  private colours = new Float32Array(0);
  private hue = new THREE.Color();

  // --- The scene ---

  protected async build() {
    const { data, night } = this;
    const n = data.nodes.length;
    const { whole, slot } = data;
    const chart = (this.chart = skyOf(whole));
    const [ex, ey] = (this.half = chart.half);
    const span = Math.max(ex, ey);
    this.big = chart.big;
    // Hidden pages leave a dim star where a line needs one.
    const seenAt = new Int32Array(whole.ids.length).fill(-1);
    slot.forEach((k, i) => (seenAt[k] = i));
    const ends = new Set(chart.lines.flat());
    let older = 0;
    for (let k = 0; k < seenAt.length; k++) {
      if (seenAt[k] >= 0) older = seenAt[k] + 1;
      else if (ends.has(k)) {
        seenAt[k] = n + this.ghosts.length;
        this.ghosts.push({ slot: k, from: Math.max(1, older) });
      }
    }
    const every = [...slot, ...this.ghosts.map((g) => g.slot)];
    // Stars aren't all equally far away; a sheet of paper is flat.
    this.spots = Float32Array.from(every.flatMap((k) => [chart.at[2 * k], chart.at[2 * k + 1], night ? (((k * 0.61803) % 1) - 0.5) * span * 0.16 : 0]));
    const radius = Float32Array.from(slot, (k) => chart.radius[k]);
    this.makeWorld({ home: this.spots.slice(0, 3 * n), radius, pairs: data.pairs, mass: new Float32Array(n).fill(1) }, night ? FEEL : INK, 5, this.ghosts.length);
    this.ghosts.forEach((g, k) => {
      for (const block of [AT, WAS]) this.pages.data.set([...this.spots.subarray(3 * (n + k), 3 * (n + k) + 3), 1], this.pages.slot(n + k, block));
      this.pages.data.set([night ? 0.3 : 0.55, 0, chart.radius[g.slot] * 0.75, (k * 0.61803) % 1], this.pages.slot(n + k, LOOK));
    });
    const need = (i: number) => (i < n ? i + 1 : this.ghosts[i - n].from);
    this.tree = chart.lines.map(([a, b]): [number, number, number] => {
      const [i, j] = [seenAt[a], seenAt[b]];
      return need(i) < need(j) ? [i, j, need(j)] : [j, i, need(i)]; // drawn from the older page to the newer
    }).sort((p, q) => p[2] - q[2]);

    this.rig.flat = true;
    this.rig.round = 0.24;
    this.rig.phi = [Math.PI / 2 - 0.2, Math.PI / 2 + 0.2];
    this.reach = 1.12;
    this.bokeh = 0; // everything is far away, or on one sheet
    this.noise = this.own(noiseTexture());
    this.mm = Math.min((HALF[0] - 34) / ex, (HALF[1] - 30) / ey, 6);
    this.fine = Math.min(1, (3 * this.big * this.mm) / 6);
    this.D = this.homeView().dist;
    this.camera.near = 0.5;
    this.camera.far = this.D * 40;
    if (night) {
      this.glow = { strength: 0.3, radius: 0.6, threshold: 1.2 };
      this.makeSky();
      this.makeField();
      if (this.f.field) this.makeMeteor();
      this.makeHills();
    } else {
      this.glow = { strength: 0.05, radius: 0.4, threshold: 3 };
      this.makeSheet();
    }
    this.nameThem();
    if (!night) this.makeLettering();
    this.makeLines();
    const g = this.ghosts.length;
    this.each = [night ? this.makeStars(0, n) : this.makeMarks(0, n), ...(g ? [night ? this.makeStars(n, g) : this.makeMarks(n, g)] : [])];
  }

  facts(): Record<string, string> {
    const kinds = ["real", "chinese", "invented"].map((k) => this.chart.figures.filter((f) => f?.kind === k).length);
    return { figures: kinds.join("/"), layout: `${this.chart.ms} ms` };
  }

  private nameThem() {
    const { chart, data } = this;
    const { clusterOf, clusters } = data.whole;
    const box = clusters.map(() => [Infinity, Infinity, -Infinity, -Infinity]);
    clusterOf.forEach((c, k) => {
      if (!chart.star[k]) return;
      const [x, y, b] = [chart.at[2 * k], chart.at[2 * k + 1], box[c]];
      box[c] = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)];
    });
    const from = new Map<number, number>();
    data.slot.forEach((k, i) => from.has(clusterOf[k]) || from.set(clusterOf[k], i + 1));
    chart.figures.forEach((f, c) => {
      if (!f || !from.has(c)) return; // one page, or all of them hidden
      const [x0, y0, x1, y1] = box[c];
      const own = f.kind === "invented";
      // A Chinese name comes with its reading in brackets: that's for the legend.
      this.names.push({ text: own ? clusters[c].name : f.name.replace(/ ?\(.*/, ""), own, c, x: (x0 + x1) / 2, top: y1, bottom: y0, wide: Math.max(x1 - x0, y1 - y0), from: from.get(c)! });
    });
    this.names.sort((a, b) => b.wide - a.wide);
  }
  /** Quiet names by the figures, for as many as are large enough. On the sheet they're engraved instead. */
  captions(): Place[] {
    if (!this.night) return [];
    const { camera, size, spot } = this;
    const on = (x: number, y: number) => {
      spot.set(x, y, 0).project(camera);
      return [((spot.x + 1) / 2) * size.w, ((1 - spot.y) / 2) * size.h];
    };
    const px = size.h / (this.rig.tall * this.rig.dist);
    const out: Place[] = [];
    for (const n of this.names) {
      if (n.wide * px < 44 || n.from > this.state.shownNodes) continue;
      const [x, low] = on(n.x, n.bottom);
      out.push({ id: n.c, text: n.own ? `${n.text} (invented)` : n.text, x, y: [low + 9, on(n.x, n.top)[1] - 27] });
    }
    return out;
  }
  private spot = new THREE.Vector3();

  protected homeView(): View {
    if (!this.night) {
      // The whole plate, with a little of the desk round it.
      const all = Math.max((2 * (HALF[1] + 7)) / this.rig.tall, (2 * (HALF[0] + 7)) / (this.rig.tall * this.camera.aspect)) / this.mm;
      return { target: [0, 0, 0], dist: all, theta: 0, phi: Math.PI / 2 };
    }
    // The whole chart, whatever pages are on show, with room for the land below.
    const land = this.f.environment >= 2 ? 0.075 : 0.055;
    const t = this.rig.tall / 2;
    const dist = Math.max(this.half[1] / (t * (0.94 - 2 * land)), this.half[0] / (t * this.camera.aspect * 0.96), 30);
    return { target: [0, -land * this.rig.tall * dist, 0], dist, theta: 0, phi: Math.PI / 2 };
  }
  protected openingView(): View {
    const h = this.homeView();
    if (!this.night) return { ...h, dist: h.dist * 0.45, target: [-0.2 * h.dist, 0.12 * h.dist, 0], theta: -0.24, phi: Math.PI / 2 - 0.15 };
    return { ...h, target: [h.target[0], h.target[1] + 0.25 * h.dist, h.target[2]], dist: h.dist * 0.7 };
  }
  protected viewOf(i: number): View {
    return { target: this.at(i), dist: this.radius[i] * 11 + 8, theta: 0, phi: Math.PI / 2 };
  }

  // --- Night: the sky ---

  /** The sine of the height above the horizon. */
  private up(dir: N): N {
    return dir.y.mul(Math.cos(TILT)).sub(dir.z.mul(Math.sin(TILT)));
  }

  private makeSky() {
    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
    mat.colorNode = Fn(() => this.sky(normalize(positionWorld.sub(cameraPosition)).toVar(), true))();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(this.D * 30, 32, 24), mat);
    dome.renderOrder = -10;
    dome.frustumCulled = false;
    this.scene.add(dome);
  }

  /** A meteor: a short bright head and the glow it leaves. A thing of its own with its own motion, because the passes that
   *  smooth over time would wipe a light that runs across a still sky. */
  private makeMeteor() {
    const m = this.meteor;
    const LONG = 0.4; // of its path
    const far = this.D * 25;
    const k = positionGeometry.x.mul(0.5).add(0.5);
    const way = normalize(m.to.sub(m.from));
    const side = normalize(vec3(way.y.negate(), way.x, 0));
    const place = (at: N): N => cameraPosition.add(mix(m.from, m.to, at.sub(k.oneMinus().mul(LONG))).mul(far)).add(side.mul(positionGeometry.y).mul(max(float(0.004), this.pixel.mul(5)).mul(far)));
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    mat.positionNode = place(m.at);
    if (this.f.temporal) mat.mrtNode = mrt({ velocity: motion(place(m.at), place(m.at.sub(m.by))) });
    mat.colorNode = Fn(() => {
      const [x, y] = [uv().x, uv().y.sub(0.5).mul(2)];
      const slim = mix(0.05, 0.22, pow(x, 3));
      const line = exp(y.div(slim).pow2().negate()).add(exp(abs(y).mul(-7)).mul(0.12));
      const light = pow(x, 2.6).mul(smoothstep(1, 0.985, x)).mul(smoothstep(0, 0.12, m.at)).mul(smoothstep(1.3, 0.75, m.at));
      return vec4(mix(vec3(1, 0.7, 0.5), vec3(0.72, 1, 0.86), smoothstep(0.55, 0.95, x)).mul(line).mul(light).mul(3.2), 1);
    })();
    m.mesh = new THREE.Mesh(quads(1), mat);
    m.mesh.frustumCulled = false;
    m.mesh.renderOrder = -6;
    m.mesh.visible = false;
    this.scene.add(m.mesh);
  }

  /** The sky in a direction; `all` for the real one, without for its mirror image in the lake. */
  private sky(dir: N, all: boolean): N {
    const { f, u } = this;
    const h = this.up(dir).toVar();
    const t = u.time;
    const flat = vec2(atan(dir.x, dir.z.negate()), h);
    const px = this.pixel;
    // It isn't black: grey-violet overhead, and the air's own faint light in bands that get stronger near the horizon.
    const c = mix(vec3(0.016, 0.0165, 0.021), vec3(0.0062, 0.0064, 0.0105), smoothstep(0, 0.6, h)).toVar();
    const wave = texture(this.noise, flat.mul(vec2(0.35, 1.7)).add(vec2(t.mul(0.0011), t.mul(-0.0006)))).level(1);
    const fine = texture(this.noise, flat.mul(vec2(1.3, 6)).add(vec2(t.mul(0.002), 0))).level(1);
    const ripple = wave.r.mul(0.65).add(fine.g.mul(0.35));
    const band = (at: number, wide: number): N => exp(h.sub(at).add(wave.b.sub(0.5).mul(0.09)).div(wide).pow2().negate());
    c.addAssign(vec3(0.0095, 0.0175, 0.0085).mul(band(0.15, 0.1)).mul(smoothstep(0.25, 0.75, ripple).mul(1.2).add(0.25)));
    c.addAssign(vec3(0.026, 0.021, 0.009).mul(band(0.02, 0.055)).mul(ripple.mul(0.8).add(0.6)));
    c.addAssign(vec3(0.006, 0.0026, 0.0032).mul(band(0.4, 0.15)).mul(ripple.add(0.3)));
    c.addAssign(vec3(0.06, 0.034, 0.014).mul(exp(h.max(0).mul(-26))).mul(exp(flat.x.sub(0.42).div(0.24).pow2().negate()))); // a town behind the hills
    // Thick air near the horizon dims the stars, and makes them shimmer.
    const clear = smoothstep(-0.02, 0.3, h).mul(0.85).add(0.15).toVar();
    const river = milkyWay(dir, this.noise, [0.76, 0.62, 0.17]).toVar();
    c.addAssign(river.mul(f.environment ? 0.085 : 0.05).mul(clear));
    const crowd = river.g.mul(1.6).add(0.25); // the faint stars are the Milky Way's own
    const shake = mix(0.6, 0.12, smoothstep(0, 0.5, h));
    const twinkle = (own: N): N => sin(t.mul(own.mul(5).add(5))).mul(sin(t.mul(own.mul(3.1).add(2.3)).add(own.mul(40)))).mul(shake).add(1);
    c.addAssign(starfield(dir, px.mul(0.8), twinkle, f.environment >= 1 ? 3 : 2).mul(0.8).mul(clear));
    if (all && f.environment >= 2) c.addAssign(starfield(dir.zxy, px.mul(0.7), twinkle, 3).mul(crowd).mul(0.9).mul(clear));
    if (f.environment >= 4) {
      // Thin cloud, warm from the town below it; stars go out behind it.
      const at = vec2(flat.x.mul(0.5), h.mul(2.4)).add(wave.xy.mul(0.12));
      const veil = texture(this.noise, at.add(vec2(t.mul(0.0035), 0))).level(0).g.mul(0.6).add(texture(this.noise, at.mul(vec2(2.3, 3.1)).add(vec2(t.mul(0.005), 0.4))).level(0).r.mul(0.4));
      const thick = smoothstep(0.42, 0.68, veil).mul(smoothstep(-0.05, 0.06, h)).mul(smoothstep(0.46, 0.2, h)).mul(0.88);
      const warm = exp(flat.x.sub(0.42).div(0.5).pow2().negate()).mul(exp(h.max(0).mul(-6)));
      c.assign(mix(c, mix(vec3(0.024, 0.025, 0.031), vec3(0.115, 0.074, 0.044), warm).mul(veil.mul(1.5).add(0.15)), thick));
    }
    return c.mul(2.1);
  }

  /** Faint stars at many distances behind the pages: they slide past each other when the chart is moved. */
  private makeField() {
    const { D, f } = this;
    const count = Math.round(1500 * Math.min(4, f.decoration * 2 + 0.4));
    const own = (k: number): N => hash(instanceIndex.add(k * count));
    const deep = pow(own(1), 0.7).mul(2.4).add(0.12).mul(D);
    const wide = deep.add(D).mul(1.05); // fills the view at every depth
    const at = vec3(own(2).sub(0.5).mul(wide).mul(1.9), own(3).sub(0.5).mul(wide).mul(1.25), deep.negate());
    const seen = length(cameraPosition.sub(at)).mul(this.pixel);
    const p = at.add(vec3(positionGeometry.xy.mul(seen).mul(2.6), 0));
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    mat.positionNode = p;
    if (f.temporal) mat.mrtNode = mrt({ velocity: motion(p) });
    const power = pow(own(4), 14).mul(1.5).add(pow(own(4), 3).mul(0.1)).add(0.012);
    const h = this.up(normalize(at.sub(cameraPosition)));
    const shimmer = sin(this.u.time.mul(own(5).mul(6).add(5)).add(own(6).mul(20))).mul(mix(0.5, 0.08, smoothstep(0, 0.45, h))).add(1);
    const c = mix(mix(vec3(1, 0.76, 0.56), vec3(1, 0.96, 0.9), smoothstep(0, 0.4, own(7))), vec3(0.7, 0.82, 1), smoothstep(0.5, 1, own(7)));
    const v = varying(vec4(c, power.mul(shimmer).mul(smoothstep(0, 0.25, h))));
    mat.colorNode = Fn(() => {
      const q = uv().sub(0.5).mul(5.2);
      return vec4(v.rgb.mul(exp(dot(q, q).mul(-0.95))).mul(v.w), 1);
    })();
    const mesh = new THREE.Mesh(quads(count), mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -5;
    this.scene.add(mesh);
  }

  /** Three ridges in front of the stars, the nearest with trees on it, the second with an observatory. In shares of the
   *  home distance, seen from the home view. */
  private makeHills() {
    const group = (this.hills = new THREE.Group());
    const noise = (x: number, k: number) => {
      const at = (i: number) => {
        const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
        return s - Math.floor(s);
      };
      const i = Math.floor(x);
      const t = x - i;
      return at(i) + (at(i + 1) - at(i)) * t * t * (3 - 2 * t);
    };
    const many = this.f.environment >= 1;
    const lake = this.f.environment >= 2;
    const misty = this.f.environment >= 3;
    const lift = lake ? 0.17 : 0; // room for the water
    const t = this.u.time;
    const mist = (at: N): N => texture(this.noise, at.mul(vec2(0.55, 2.2)).add(vec2(t.mul(0.004), t.mul(0.0012)))).level(0).r.mul(0.65)
      .add(texture(this.noise, at.mul(vec2(1.7, 5)).add(vec2(t.mul(-0.006), 0))).level(0).g.mul(0.35));
    const fog = (x: N): N => mix(vec3(0.042, 0.045, 0.052), vec3(0.105, 0.072, 0.047), exp(x.sub(0.45).div(0.4).pow2().negate()));
    [[0.72, 0.905 - lift, 0.075, 5], [0.52, 0.93 - lift, 0.095, 8], [0.36, lake ? 1.03 : 0.99, 0.05, 11]].forEach(([far, low, high, k], layer) => {
      const edge = (this.rig.tall / 2) * far; // the bottom of the picture, at this distance
      const wide = 5 * far;
      const steps = many ? 6000 : 900;
      const [p, index]: [number[], number[]] = [[], []];
      const land = (x: number) => {
        const s = x / far;
        let y = 0;
        for (let o = 0, w = 0.55; o < 5; o++, w *= 0.46) y += w * noise(s * 2.3 * 2 ** o + 31, k + o);
        return -edge * (low - high * 2.1 * (y - 0.35));
      };
      for (let i = 0; i <= steps; i++) {
        const x = (i / steps - 0.5) * wide;
        let y = land(x);
        const s = x / far;
        if (layer === 2 && many) {
          // Pines: narrow, ragged, in groups.
          const wood = noise(s * 1.7, 60) * 0.7 + noise(s * 6.1, 61) * 0.3; // where they stand close, and where not
          for (const o of [0, 1, 2]) {
            const cell = [41, 67, 109][o];
            const at = Math.floor(s * cell);
            const [there, tall] = [noise(at + 0.01, 40 + o), noise(at * 1.7, 50 + o)];
            if (there > wood * 1.75 - (lake ? 0.5 : 0.32)) continue; // openings, to see the water through
            const mid = at + 0.5 + 0.5 * (noise(at + 0.3, 70 + o) - 0.5);
            const half = (0.55 + 0.4 * tall) / [1.5, 1.1, 0.9][o];
            const up = 1 - Math.abs(s * cell - mid) / half;
            const height = (lake ? 1.25 : 1) * [0.15, 0.1, 0.06][o] * (0.35 + 0.9 * tall * tall);
            // Boughs: the outline steps in and out, less towards the top.
            const ragged = 0.2 * (1 - up) * Math.abs(((up * (7 + 5 * tall)) % 1) - 0.2);
            if (up > 0) y = Math.max(y, land((mid / cell) * far) + edge * height * Math.max(0, up ** 1.25 - ragged));
          }
        }
        if (layer === 1) {
          // A telescope's dome on its drum.
          const q = (s - 0.43) / 0.021;
          if (Math.abs(q) < 1) y = Math.max(y, land(0.43 * far) + edge * (0.03 + (Math.abs(q) < 0.94 ? 0.042 * Math.sqrt(1 - q * q) : 0)));
        }
        p.push(x, y, -far, x, -3 * edge, -far);
        if (i < steps) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 2, 2 * i + 1, 2 * i + 3);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
      g.setAttribute("aDown", new THREE.Float32BufferAttribute(p.map((_, i) => i).filter((i) => i % 3 === 0).map((i) => (i % 2 ? 1 : 0)), 1));
      g.setIndex(index);
      const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false, side: THREE.DoubleSide });
      const down = varying(attribute("aDown", "float"));
      const haze = [0.55, 0.25, 0.08][layer];
      mat.colorNode = Fn(() => {
        const grain = texture(this.noise, positionGeometry.xy.mul(5 / far)).r;
        const top = exp(down.mul(-26)); // a little of the sky's light on the crests
        const c = vec3(0.034, 0.036, 0.042).mul(haze).add(vec3(0.012, 0.015, 0.013).mul(top).mul(grain)).add(vec3(0.004, 0.0044, 0.0055)).toVar();
        if (misty) {
          // Mist lies in the valleys and leaves the crests free.
          const at = positionGeometry.xy.div(far);
          const deep = at.y.div(this.rig.tall / 2).negate().sub(low); // below the crest line
          const lies = smoothstep(layer === 2 ? 0.0 : -0.05, layer === 2 ? 0.09 : 0.035, deep).mul(smoothstep(0.32, 0.62, mist(at.add(layer * 0.37)))).mul([0.95, 0.85, 0.3][layer]);
          c.assign(mix(c, fog(at.x), lies));
        }
        return vec4(c, 1);
      })();
      const mesh = new THREE.Mesh(g, mat);
      mesh.renderOrder = 20 + layer;
      mesh.frustumCulled = false;
      group.add(mesh);
    });
    if (lake) {
      // Still water between the far shore and the pines, with the sky upside down in it.
      const far = 0.44;
      const edge = (this.rig.tall / 2) * far;
      const g = new THREE.PlaneGeometry(5 * far, edge * 0.5);
      g.translate(0, -edge * (0.93 - lift + 0.02 + 0.25), -far);
      const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false });
      mat.colorNode = Fn(() => {
        const at = positionGeometry.xy.div(far).toVar();
        const deep = at.y.div(this.rig.tall / 2).negate().sub(0.93 - lift + 0.03).toVar(); // under the far shore
        const shore = texture(this.noise, vec2(at.x.mul(0.8), 0.31)).level(1).r.sub(0.5).mul(0.035).add(texture(this.noise, vec2(at.x.mul(5), 0.7)).level(0).g.sub(0.5).mul(0.008));
        const wet = deep.add(shore).toVar();
        const near = wet.max(0).mul(9).add(1);
        const wind = texture(this.noise, vec2(at.x.mul(2.2), wet.mul(19)).div(near.sqrt()).add(vec2(t.mul(0.011), t.mul(0.021)))).level(0).xy.sub(0.5);
        const fine = texture(this.noise, vec2(at.x.mul(9), wet.mul(90)).div(near.sqrt()).add(vec2(t.mul(-0.02), t.mul(0.05)))).level(0).xy.sub(0.5);
        const dir = normalize(positionWorld.sub(cameraPosition));
        const u = vec3(0, Math.cos(TILT), -Math.sin(TILT));
        const flat = dir.sub(u.mul(dot(dir, u)));
        const up = wet.mul(2.3).add(0.015).add(wind.y.mul(0.05)).add(fine.y.mul(0.03)).max(0.004);
        const back = this.sky(normalize(normalize(flat).add(u.mul(up)).add(vec3(wind.x.mul(0.02).add(fine.x.mul(0.012)), 0, 0))).toVar(), false);
        // The far hills stand in it too.
        const hill = smoothstep(0.035, 0.012, wet.add(wind.y.mul(0.02)).add(fine.y.mul(0.012)));
        const c = mix(back.mul(vec3(0.62, 0.66, 0.72)), vec3(0.008, 0.009, 0.011), hill).toVar();
        if (misty) c.assign(mix(c, fog(at.x), smoothstep(0.05, 0, abs(wet.sub(0.004))).mul(smoothstep(0.3, 0.6, mist(at.add(0.7)))).mul(0.8)));
        return vec4(c, smoothstep(0, 0.0025, wet));
      })();
      const water = new THREE.Mesh(g, mat);
      water.renderOrder = 21.5;
      water.frustumCulled = false;
      group.add(water);
    }
    this.scene.add(group);
  }

  // --- Night: the pages ---

  private makeStars(first: number, n: number) {
    const { f } = this;
    const geo = quads(n);
    geo.setAttribute("aId", ids(n, first));
    const id = attribute("aId", "float");
    const [at, was, look, tint] = [this.pages.read(id, AT), this.pages.read(id, WAS), this.pages.read(id, LOOK), this.pages.read(id, TINT)];
    const r = look.z.mul(at.w);
    const seen = length(cameraPosition.sub(at.xyz)).mul(this.pixel); // a pixel, there
    const REACH = 3.6;
    const own = tint.w;
    const size = max(r.mul(REACH), seen.mul(mix(4.5, 11, own)));
    const off = vec3(positionGeometry.xy.mul(size), 0);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthFunc: THREE.AlwaysDepth });
    over(mat);
    mat.positionNode = at.xyz.add(off);
    if (f.temporal) mat.mrtNode = mrt({ velocity: motion(at.xyz.add(off), was.xyz.add(off)) });
    const h = this.up(normalize(at.xyz.sub(cameraPosition)));
    const [s1, s2] = [seedOf(id, 1), seedOf(id, 2)];
    const t = this.u.time;
    const shimmer = f.field
      ? sin(t.mul(s1.mul(4).add(6)).add(s2.mul(30))).mul(sin(t.mul(s2.mul(3).add(2)).add(s1.mul(30)))).mul(mix(0.34, 0.1, smoothstep(0.02, 0.45, h))).add(1)
      : float(1);
    const v = varying(vec4(tint.xyz, mix(0.22, 1, smoothstep(0.3, 1, look.x)).mul(look.x.sub(1).max(0).mul(0.5).add(1)).add(look.y.mul(1.1)).mul(at.w).mul(mix(0.5, 1.15, own))));
    const w = varying(vec4(s1, s2, shimmer, size.div(r.max(1e-3))));
    const px = varying(vec4(seen.div(r.max(1e-3)), look.z.div(this.big), 0, 0));
    mat.colorNode = Fn(() => {
      const q = uv().sub(0.5).mul(2).mul(w.w).toVar(); // in the star's radii
      const d = length(q).toVar();
      const out = d.div(w.w);
      out.greaterThan(1).discard();
      const fade = smoothstep(1, 0.55, out);
      const near = smoothstep(0.09, 0.012, px.x).toVar(); // how much of its own shape can be seen
      const a = atan(q.y, q.x).div(6.28319);
      // The point itself: white, because it's too bright for the eye to see its colour.
      const rank = px.y.sub(1.5).div(3.5).clamp(0, 1); // how well linked
      const point = max(float(0.085), px.x.mul(rank.mul(0.8).add(0.85)));
      const core = exp(d.div(point).pow2().negate()).mul(mix(mix(0.9, 3.4, rank), px.y.mul(0.9).add(1.6), near));
      // Its light spread by the air: a soft glow, broken into the fine rays that an eye sees.
      const rays = texture(this.noise, vec2(a.mul(9).add(w.x), d.mul(0.05).add(t.mul(0.02)).add(w.y))).g.mul(0.55)
        .add(texture(this.noise, vec2(a.mul(27).add(w.y), d.mul(0.03).sub(t.mul(0.03)))).r.mul(0.45));
      const fringe = mix(0.8, pow(rays.mul(1.7), 3), near.mul(0.8));
      const glow = float(0.05).div(d.mul(d).add(0.055)).mul(0.62).add(exp(d.mul(-2.6)).mul(0.5).mul(fringe));
      // The cross of a telescope's mirror mount, longer for brighter stars, its colours pulled apart a little.
      const cross_ = (x: N, y: N): N => exp(abs(y).div(max(float(0.012), px.x.mul(0.6))).negate()).mul(exp(abs(x).mul(-3.4).div(px.y.mul(0.35).add(0.5))));
      const spike = cross_(q.x, q.y).add(cross_(q.y, q.x)).mul(0.62).mul(smoothstep(0.45, 0.08, px.x));
      const split = sin(d.mul(34)).mul(0.5).add(0.5);
      const light = mix(v.rgb, vec3(1), near.mul(0.6).add(0.26)).mul(core).add(v.rgb.mul(glow)).add(mix(v.rgb, mix(v.rgb.brg, vec3(1), 0.6), split.mul(0.35)).mul(spike)).mul(w.z);
      // Close by: the dust it stands in, combed by its light, as round the Pleiades.
      let dust: N = float(0);
      if (f.material >= 1) {
        const comb = w.y.mul(6.28);
        const s = vec2(q.x.mul(cos(comb)).add(q.y.mul(sin(comb))), q.y.mul(cos(comb)).sub(q.x.mul(sin(comb))));
        const bend = texture(this.noise, q.mul(0.09).add(w.x)).xy.sub(0.5);
        const wisp = texture(this.noise, s.mul(vec2(0.06, 0.15)).add(bend.mul(0.3)).add(w.xy)).r.mul(0.6).add(texture(this.noise, s.mul(vec2(0.17, 0.42)).add(bend.mul(0.5)).add(w.yx)).g.mul(0.4));
        dust = smoothstep(0.3, 0.95, wisp).mul(exp(d.mul(-1.1))).mul(0.4).mul(near).mul(fade);
      }
      return vec4(light.mul(fade).add(mix(v.rgb, vec3(0.6, 0.75, 1), 0.12).mul(dust)).mul(v.w), core.mul(0.6).add(dust.mul(0.3)).clamp(0, 1).mul(v.w.min(1)));
    })();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    this.scene.add(mesh);
    return mesh;
  }

  // --- Lines, in both modes ---

  private makeLines() {
    const { f, night, big, mm, fine } = this;
    const most = this.tree.length + HOT;
    const strip = new THREE.PlaneGeometry(1, 2, 14, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = strip.index;
    geo.setAttribute("position", strip.attributes.position);
    const make = (k: number) => new THREE.InstancedBufferAttribute(new Float32Array(k * most), k).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    const [pair, look] = [make(2), make(3)];
    geo.setAttribute("aPair", pair);
    geo.setAttribute("aLook", look); // how strong, how much of it is drawn, and whether it's a link of the page in focus
    geo.instanceCount = 0;
    const [ij, how] = [attribute("aPair", "vec2"), attribute("aLook", "vec3")];
    const ends = (block: number) => {
      const [a, b] = [this.pages.read(ij.x, block).xyz, this.pages.read(ij.y, block).xyz];
      const way = b.sub(a);
      const long = length(way).max(1e-3);
      const dir = way.div(long);
      const [ra, rb] = [this.pages.read(ij.x, LOOK).z, this.pages.read(ij.y, LOOK).z];
      const room = long.mul(0.3);
      const from = a.add(dir.mul(ra.mul(0.55).min(room))); // a line stops short of its stars
      const to = b.sub(dir.mul(rb.mul(0.55).min(room)));
      return { from, to, dir, side: normalize(vec3(dir.y.negate(), dir.x, 0)) };
    };
    const [now, then] = [ends(AT), ends(WAS)];
    const t = positionGeometry.x.add(0.5);
    // A real link is an arc, where a figure's line is ruled: the two can't be taken for each other.
    const arc = (e: { from: N; to: N; side: N }): N => mix(e.from, e.to, t).add(e.side.mul(t.mul(t.oneMinus()).mul(0.62).mul(length(e.to.sub(e.from))).mul(how.z)));
    const middle = arc(now);
    const seen = length(cameraPosition.sub(middle)).mul(this.pixel);
    const wide = night ? max(float(0.34 * big), seen.mul(3.2)) : max(float((1.6 * fine) / mm), seen.mul(4.5));
    const add = normalize(now.side.sub(now.dir.mul(t.mul(-2).add(1).mul(0.62).mul(how.z)))).mul(positionGeometry.y).mul(wide);
    const grown = min(this.pages.read(ij.x, AT).w, this.pages.read(ij.y, AT).w);
    const v = varying(vec4(t, positionGeometry.y.mul(wide), seen, how.x.mul(smoothstep(0.7, 1, grown))));
    const v2 = varying(vec4(how.y, how.z, length(now.to.sub(now.from)), fract(ij.x.mul(0.371).add(ij.y.mul(0.717)))));
    const [ta, tb] = [varying(this.pages.read(ij.x, TINT).xyz), varying(this.pages.read(ij.y, TINT).xyz)];
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthFunc: THREE.AlwaysDepth, side: THREE.DoubleSide }); // depth, so that it stays sharp when it moves
    mat.positionNode = middle.add(add);
    if (f.temporal) mat.mrtNode = mrt({ velocity: motion(middle.add(add), arc(then).add(add)) });
    if (night) {
      over(mat);
      mat.colorNode = Fn(() => {
        const s = abs(v.y);
        const thin = max(float(0.018 * big), v.z.mul(0.62));
        const line = exp(s.div(thin).pow2().negate()).add(exp(s.div(thin).mul(-0.75)).mul(0.16));
        const front = smoothstep(v2.x, v2.x.sub(0.03), v.x);
        const pen = exp(abs(v.x.sub(v2.x)).mul(v2.z).div(big).mul(-1.4)).mul(smoothstep(1, 0.97, v2.x)).mul(1.6); // the light that draws it
        const taper = smoothstep(0, 0.12, v.x).mul(smoothstep(1, 0.88, v.x)).mul(0.65).add(0.35);
        const spark = f.field ? pow(sin(fract(v.x.sub(this.u.time.mul(0.16)).add(v2.w)).mul(3.14159)), 24).mul(v2.y).mul(0.9) : float(0);
        const tint = mix(mix(ta, tb, smoothstep(0.35, 0.65, v.x)), vec3(0.8, 0.88, 1), mix(0.3, 0.05, v2.y));
        return vec4(tint.mul(line).mul(taper.add(spark).add(pen)).mul(front).mul(v.w).mul(mix(0.5, 0.8, v2.y)), 0);
      })();
    } else {
      this.printed(mat);
      mat.colorNode = Fn(() => {
        const p = positionWorld.xy.mul(mm / fine);
        const a = vec2(0);
        const b = vec2(v2.z.mul(mm / fine), 0);
        const px = v.z.mul(mm / fine);
        const w = mix(0.42, 0.8, v2.y);
        const real = max(w, px.mul(2.4));
        // A figure's line is ruled, as thin at its ends as in its middle; a real link is cut by hand and swells.
        const by_ = vec2(v.x.mul(v2.z), v.y).mul(mm / fine).toVar();
        const straight = max(abs(by_.y).sub(real.mul(0.4)), by_.x.sub(b.x.mul(v2.x)));
        const d = mix(straight, burinLine(by_, a, b, real, v2.x), v2.y);
        const cover = ink(d, p, px).mul(float(w).div(real).mul(0.15).add(0.85)).mul(v.w);
        const colour = mix(vec3(0.1, 0.075, 0.062), mix(ta, tb, step(0.5, v.x)).mul(0.62), v2.y);
        return vec4(mix(vec3(1), colour, cover.clamp(0, 1)), 1);
      })();
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    this.scene.add(mesh);
    this.lines = { mesh, pair, look, level: new Float32Array(most), drawn: new Float32Array(most), hot: [], main: null, still: false };
  }

  /** Ink and wash let through what the paper throws back. */
  private printed(mat: THREE.Material) {
    mat.blending = THREE.CustomBlending;
    mat.blendSrc = THREE.DstColorFactor;
    mat.blendDst = THREE.ZeroFactor;
  }

  /** The sky twinkles; on the sheet only the leaves' shadows stir. */
  get animated() {
    return this.night || this.f.environment >= 2;
  }
  moving() {
    return super.moving() || (!this.animated && !this.lines.still); // a bare sheet lies still once its figures are drawn
  }

  /** Lines get drawn by a light or a burin, and ease between strong and faint. */
  private draw(dt: number) {
    const { lines, tree, state } = this;
    const { level, drawn, hot } = lines;
    const all = tree.length;
    const any = state.focus.size > 0;
    const k = dt > 0 ? 1 - Math.exp(-7 * dt) : 1;
    const speed = dt > 0 ? dt * 1.5 : 1;
    let left = 0;
    let count = 0;
    let begun = 0; // on opening, the figures come one after the other
    const [pair, look] = [lines.pair.array as Float32Array, lines.look.array as Float32Array];
    const put = (a: number, b: number, q: number, isHot: number) => {
      pair.set([a, b], 2 * count);
      look.set([level[q], drawn[q], isHot], 3 * count++);
    };
    const queue = Math.max(12, all * 0.3);
    for (let q = 0; q < all; q++) {
      const [a, b, need] = tree[q];
      if (need > state.shownNodes) {
        drawn[q] = level[q] = 0;
        continue;
      }
      const goal = !any ? 1 : state.focus.has(a) && state.focus.has(b) ? 0.9 : 0.25;
      level[q] += (goal - level[q]) * (drawn[q] ? k : 1);
      if (drawn[q] < 1 && (dt <= 0 || begun < queue)) {
        drawn[q] = Math.min(1, drawn[q] + speed);
        begun++;
      }
      left = Math.max(left, Math.abs(goal - level[q]), 1 - drawn[q]);
      if (drawn[q] > 0) put(a, b, q, 0);
    }
    for (let h = 0; h < hot.length; h++) {
      const q = all + h;
      drawn[q] = Math.min(1, drawn[q] + speed * 1.6);
      level[q] = 1;
      left = Math.max(left, 1 - drawn[q]);
      put(lines.main!, hot[h], q, 1);
    }
    lines.still = left < 0.004;
    (lines.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = count;
    lines.mesh.visible = count > 0;
    lines.pair.needsUpdate = lines.look.needsUpdate = true;
  }

  // --- Day: a plate from an engraved atlas ---

  private makeSheet() {
    const { f, mm } = this;
    const m = f.material;
    const map = (this.washes = this.own(new THREE.DataTexture(new Uint16Array(4 * WASH * WASH), WASH, WASH, THREE.RGBAFormat, THREE.HalfFloatType)));
    map.magFilter = map.minFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    const mat = new THREE.MeshBasicNodeMaterial();
    mat.colorNode = Fn(() => {
      const p = positionWorld.xy.mul(mm).toVar();
      const px = length(cameraPosition.sub(positionWorld)).mul(this.pixel).mul(mm).toVar();
      const rough = texture(this.noise, p.mul(0.021)).r.sub(0.5);
      const box = abs(p).sub(vec2(...HALF).add(rough.mul(2.2)));
      const edge = max(box.x, box.y).toVar(); // under 0 on the sheet
      // The window's light: broad panes with soft bars between them.
      const slant = vec2(p.x.add(p.y.mul(0.55)), p.y);
      const bar = (x: N, every: number, at: number): N => smoothstep(9, 34, abs(fract(x.div(every).add(at)).sub(0.5)).mul(every));
      const window_ = (f.environment ? bar(slant.x, 290, 0.18).mul(bar(slant.y, 240, 0.3)).mul(0.16).add(0.88) : float(1)).toVar();
      if (f.environment >= 2) {
        // Leaves outside the window, moving a little in the wind.
        const sway = vec2(sin(this.u.time.mul(0.55)).add(sin(this.u.time.mul(0.83))), sin(this.u.time.mul(0.67))).mul(1.4);
        const at = slant.add(sway);
        const bough = texture(this.noise, at.mul(0.0011).add(0.13)).level(0).g;
        const leaf = texture(this.noise, at.mul(0.0052)).level(2).r.mul(0.6).add(texture(this.noise, at.add(sway.yx).mul(0.0109)).level(2).b.mul(0.4));
        window_.mulAssign(smoothstep(0.43, 0.6, leaf.add(bough.sub(0.42).mul(1.1))).mul(m >= 3 ? 0.15 : 0.2).oneMinus());
      }

      const c = (m >= 1 ? paper(p, px, m >= 2).colour : vec3(0.76, 0.68, 0.51)).toVar();
      const lit = (m >= 2 ? raking((q: N) => paper(q, px, m >= 3).height, p, px) : float(1)).toVar();
      if (m >= 3) {
        // Old paper doesn't lie flat: it has cockled with the damp, and low light shows it.
        const swell = (q: N): N => texture(this.noise, q.mul(vec2(0.0016, 0.0011))).level(3).r.add(texture(this.noise, q.mul(vec2(0.0034, 0.0021)).add(0.4)).level(3).g.mul(0.3));
        lit.mulAssign(swell(p).sub(swell(p.add(vec2(-9, 8)))).mul(2.2).clamp(-0.15, 0.1).add(1));
      }

      // Colour first, by brush: round each figure, darker where it dried at the edge.
      const w = texture(map, p.div(vec2(...HALF).mul(2)).add(0.5)).toVar();
      c.assign(mix(c, c.mul(w.rgb), wash(w.a, p, float(0.37)).mul(0.62)));

      // Then the copper plate. The Milky Way, in dots; it runs across the plate and splits in two.
      const inner = vec2(HALF[0] - 21, HALF[1] - 19);
      const inFrame = max(abs(p.x).sub(inner.x), abs(p.y).sub(inner.y)).toVar();
      const slope = p.y.mul(0.86).sub(p.x.mul(0.51));
      const wander = texture(this.noise, p.mul(0.0017)).level(1).xy.sub(0.5);
      const lane = slope.add(wander.x.mul(90)).sub(18);
      const cloud = texture(this.noise, p.mul(0.0062)).level(0).b;
      const stream = exp(lane.div(33).pow2().negate()).mul(exp(lane.sub(wander.y.mul(50)).div(7).pow2().negate()).mul(0.75).oneMinus()).mul(smoothstep(0.2, 0.75, cloud));
      const plate = stipple(p, stream.mul(0.42), float(1.05));
      const dots = m >= 1 ? ink(max(plate, inFrame), p, px).mul(smoothstep(1.5, 0.5, px).mul(0.6).add(0.4)) : float(0);
      // Meridians and parallels, swinging round a pole far above the plate.
      const pole = p.sub(vec2(0, 420));
      const away = length(pole);
      const hair = 0.055;
      const thin = max(float(hair), px.mul(0.55));
      const pale = float(hair).div(thin).mul(0.7).add(0.3);
      const ring = abs(fract(away.div(58).add(0.5)).sub(0.5)).mul(58);
      const turn = atan(pole.x, pole.y.negate());
      const spoke = abs(fract(turn.div(0.1309).add(0.5)).sub(0.5)).mul(0.1309).mul(away);
      const net = max(min(ring, spoke).sub(thin), inFrame);
      const ecliptic = max(abs(length(p.sub(vec2(-40, -520))).sub(540)).sub(thin.mul(1.6)), max(inFrame, abs(fract(p.x.div(5)).sub(0.5)).mul(5).sub(1.5)));
      // The frame: a scale of degrees between two lines, a broad one outside.
      const line = (at: number, half: number): N => abs(inFrame.sub(at)).sub(max(float(half), px.mul(0.5)));
      const alongside = abs(p.x).sub(inner.x).greaterThan(abs(p.y).sub(inner.y)).select(p.y, p.x);
      const block = max(abs(inFrame.sub(2.6)).sub(0.85), abs(fract(alongside.div(12)).sub(0.5)).mul(12).sub(3));
      const tick = max(abs(inFrame.sub(1)).sub(0.75), abs(fract(alongside.div(2.4)).sub(0.5)).mul(2.4).sub(max(float(0.05), px.mul(0.4))));
      const frame = min(min(line(0, 0.09), line(1.75, 0.09)), min(min(line(3.45, 0.09), line(6.4, 0.75)), min(block, tick)));
      const engraved = min(frame, ecliptic);
      // Ruled shade outside the scale, as a mount for the plate.
      const shade = max(ruled(p, vec2(0.7071, 0.7071), float(0.2), float(0.9)), max(inFrame.sub(8.6), float(7.7).sub(inFrame)));
      const cover = max(ink(engraved, p, px).mul(0.94), max(ink(net, p, px).mul(pale).mul(0.62), max(dots.mul(0.5), ink(shade, p, px).mul(smoothstep(1.2, 0.3, px)).mul(0.5)))).toVar();
      c.assign(print(c, vec3(0.085, 0.062, 0.05), cover).colour);
      // The plate's own edge, pressed into the paper.
      const press = inFrame.sub(12.5);
      const dent = exp(press.div(max(float(0.5), px)).pow2().negate()).mul(0.09);
      c.mulAssign(lit.mul(dent.oneMinus()));

      // The desk under it: dark oak, and the sheet's shadow.
      const board = floor(p.y.div(118).add(0.37));
      const along = vec2(p.x.mul(0.0011).add(board.mul(0.37)), p.y.mul(0.021));
      const wave = texture(this.noise, along).r;
      const grain = texture(this.noise, vec2(p.x.mul(0.0045), p.y.mul(0.14).add(wave.mul(1.4)))).g;
      const pores = texture(this.noise, vec2(p.x.mul(0.02), p.y.mul(0.9))).b;
      const gap = smoothstep(0, 1, abs(fract(p.y.div(118).add(0.37).add(0.5)).sub(0.5)).mul(118));
      const wood = mix(vec3(0.05, 0.026, 0.013), vec3(0.17, 0.092, 0.046), grain.mul(0.7).add(wave.mul(0.3))).mul(smoothstep(0.3, 0.55, pores).mul(0.35).add(0.65)).mul(gap.mul(0.8).add(0.2));
      const under = abs(p.sub(vec2(3.2, -2.6))).sub(vec2(...HALF));
      const dark = smoothstep(9, -2, length(max(under, vec2(0))).add(min(max(under.x, under.y), 0))).mul(0.72);
      const all = mix(c, wood.mul(dark.oneMinus()), smoothstep(px.mul(-0.6), px.mul(0.6), edge)).toVar();
      if (m >= 3) this.tools(all, p, px, m >= 4);
      return all.mul(window_).mul(1.18);
    })();
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(4000 / mm, 3000 / mm), mat);
    mesh.position.z = -0.02 / mm;
    mesh.renderOrder = -10;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  /** What the engraver left on the desk: dividers, and at the finest setting a reading glass. Brass and steel, lit from the
   *  upper left like the paper. */
  private tools(c: N, p: N, px: N, glass: boolean) {
    const light = normalize(vec3(-0.55, 0.5, 0.67));
    const put = (d: N, normal: N, tone: N, shine: number) => {
      const n = normalize(normal);
      const h = normalize(light.add(vec3(0, 0, 1)));
      const wear = texture(this.noise, p.mul(0.03)).r.mul(0.35).add(0.8);
      const lit = tone.mul(max(dot(n, light), 0).mul(0.85).add(0.16)).mul(wear).add(tone.add(0.25).mul(pow(max(dot(n, h), 0), shine)).mul(1.1)).add(tone.mul(smoothstep(0.1, -0.7, n.y)).mul(0.12));
      c.assign(mix(c, lit, smoothstep(px.mul(0.6), px.mul(-0.6), d)));
    };
    const shade = (d: (q: N) => N, by: number) => c.mulAssign(smoothstep(-2, 5.5, d(p.sub(vec2(0.62, -0.58).mul(by)))).mul(0.62).add(0.38));
    const brass = vec3(0.62, 0.4, 0.13);
    const steel = vec3(0.36, 0.37, 0.4);
    /** A round bar from a to b, r0 thick at a and r1 at b: how far away it is, and which way its skin faces. */
    const rod = (q: N, a: [number, number], b: [number, number], r0: number, r1: number) => {
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const l = Math.hypot(dx, dy);
      const from = q.sub(vec2(...a));
      const t = dot(from, vec2(dx / l, dy / l)).div(l).clamp(0, 1);
      const off = from.sub(vec2(dx, dy).mul(t));
      const r = mix(r0, r1, t);
      const k = off.div(r).clamp(-1, 1);
      return { d: length(off).sub(r), n: vec3(k, dot(k, k).oneMinus().max(0.02).sqrt()), t };
    };
    const [hinge, left, right] = [[250, 8], [232, -128], [263, -130]] as [number, number][];
    const legs = [left, right].map((to) => (q: N) => rod(q, hinge, to, 3.6, 0.5));
    shade((q) => min(min(legs[0](q).d, legs[1](q).d), length(q.sub(vec2(...hinge))).sub(6)), 4);
    for (const leg of legs) {
      const { d, n, t } = leg(p);
      const collar = exp(t.sub(0.56).div(0.012).pow2().negate()).add(exp(t.sub(0.12).div(0.01).pow2().negate())).mul(0.7);
      put(d.sub(collar), n, mix(brass, steel, step(0.57, t)), 46);
    }
    const o = p.sub(vec2(...hinge));
    const ro = length(o);
    const dome = smoothstep(3.4, 6, ro).mul(0.85);
    put(ro.sub(6.2), vec3(o.div(ro.max(0.01)).mul(dome), dome.mul(dome).oneMinus().max(0.05).sqrt()), brass, 40);
    put(max(ro.sub(2.7), float(0.35).sub(abs(o.x.add(o.y.mul(0.6))))), vec3(o.mul(0.12), 1), steel, 30);
    if (!glass) return;
    const eye: [number, number] = [-246, 62];
    const R = 23;
    const grip = (q: N) => rod(q, [-248.6, 37], [-256, -34], 2.6, 4.2);
    const rim = (q: N) => abs(length(q.sub(vec2(...eye))).sub(R)).sub(2.1);
    shade((q) => min(rim(q), grip(q).d), 5);
    const g = p.sub(vec2(...eye));
    const rg = length(g).max(0.01);
    const inside = smoothstep(px.mul(0.6), px.mul(-0.6), rg.sub(R));
    // The lens: light gathers under it, and the window stands in it.
    const pane = (x: number, y: number): N => {
      const b = abs(g.sub(vec2(x, y)).sub(vec2(g.y, g.x).mul(0.12))).sub(vec2(3, 3.6));
      return smoothstep(0.5, -0.5, max(b.x, b.y));
    };
    c.assign(mix(c, c.mul(1.35).add(vec3(0.16, 0.12, 0.07).mul(exp(length(g.sub(vec2(7, -7))).div(9).pow2().negate()))).add(vec3(0.02, 0.024, 0.026)).add(pane(-11.5, 10.5).add(pane(-4.4, 10.5)).mul(0.3)), inside));
    const across = rg.sub(R).div(2.1).clamp(-1, 1);
    put(rim(p), vec3(g.div(rg).mul(across), across.mul(across).oneMinus().max(0.03).sqrt()), brass, 50);
    const handle = grip(p);
    put(handle.d, handle.n, mix(brass, vec3(0.07, 0.032, 0.02), step(0.1, handle.t)), 36);
  }

  /** The brush's outlines: how far each place is from the nearest line or star, and in whose colour. */
  private tintSheet() {
    const map = this.washes;
    if (!map) return;
    const { spots, mm, state, tree, colours } = this;
    const [near, other] = [new Float32Array(WASH * WASH).fill(99), new Float32Array(WASH * WASH).fill(99)];
    const who = new Int32Array(WASH * WASH).fill(-1);
    const same = (i: number, j: number) => colours[3 * i] === colours[3 * j] && colours[3 * i + 1] === colours[3 * j + 1] && colours[3 * i + 2] === colours[3 * j + 2];
    const [cx, cy] = [(2 * HALF[0]) / WASH, (2 * HALF[1]) / WASH];
    const few = Math.exp(-state.shownNodes / 60);
    const reach = 5 + 7 * few;
    const spot = (i: number): [number, number] => [spots[3 * i] * mm, spots[3 * i + 1] * mm];
    const dab = (i: number, j: number) => {
      const [[ax, ay], [bx, by]] = [spot(i), spot(j)];
      const [dx, dy] = [bx - ax, by - ay];
      const l2 = dx * dx + dy * dy || 1;
      const far = reach + 5;
      const col = (x: number, c: number, h: number) => (x + h) / c - 0.5;
      for (let y = Math.max(0, Math.floor(col(Math.min(ay, by) - far, cy, HALF[1]))); y <= Math.min(WASH - 1, col(Math.max(ay, by) + far, cy, HALF[1])); y++) {
        for (let x = Math.max(0, Math.floor(col(Math.min(ax, bx) - far, cx, HALF[0]))); x <= Math.min(WASH - 1, col(Math.max(ax, bx) + far, cx, HALF[0])); x++) {
          const [px, py] = [(x + 0.5) * cx - HALF[0], (y + 0.5) * cy - HALF[1]];
          const t = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / l2));
          const d = Math.hypot(px - ax - dx * t, py - ay - dy * t);
          const k = y * WASH + x;
          const own = t < 0.5 ? i : j;
          if (d < near[k]) {
            if (who[k] >= 0 && !same(who[k], own)) other[k] = near[k];
            near[k] = d;
            who[k] = own;
          } else if (d < other[k] && who[k] >= 0 && !same(who[k], own)) other[k] = d;
        }
      }
    };
    for (let i = 0; i < state.shownNodes; i++) if (this.chart.star[this.data.slot[i]]) dab(i, i);
    for (const [a, b, need] of tree) if (need <= state.shownNodes) dab(a, b);
    const out = map.image.data as unknown as Uint16Array;
    const half = THREE.DataUtils.toHalfFloat;
    for (let k = 0; k < WASH * WASH; k++) {
      const i = who[k];
      for (let c = 0; c < 3; c++) out[4 * k + c] = half(i < 0 ? 1 : this.pages.data[this.pages.slot(i, TINT) + c]);
      out[4 * k + 3] = half(Math.max(near[k] - reach, (near[k] - other[k]) / 2 + 0.8));
    }
    map.needsUpdate = true;
  }

  /** Each figure's name in spaced capitals along it, and a dotted boundary round its area. */
  private makeLettering() {
    const { mm, chart, names, data, noise } = this;
    if (!names.length) return;
    const { sheet, places } = captions(names, chart, data.whole);
    const map = this.own(new THREE.CanvasTexture(sheet));
    map.colorSpace = THREE.NoColorSpace;
    map.anisotropy = 4;
    const shown = (from: N): N => step(from, this.shown);
    const layer = (n: number, mat: THREE.MeshBasicNodeMaterial, data_: Record<string, [number, number[]]>) => {
      const geo = quads(n);
      for (const [name, [size, list]] of Object.entries(data_)) geo.setAttribute(name, new THREE.InstancedBufferAttribute(Float32Array.from(list), size));
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      this.scene.add(mesh);
    };
    const px = varying(length(cameraPosition.sub(positionWorld)).mul(this.pixel).mul(mm));
    const [box, uvs, turn] = [attribute("aBox", "vec4"), attribute("aUv", "vec4"), attribute("aTurn", "vec3")];
    const text = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    this.printed(text);
    const at = positionGeometry.xy.mul(box.zw).mul(shown(turn.z));
    text.positionNode = vec3(at.x.mul(turn.x).sub(at.y.mul(turn.y)).add(box.x), at.x.mul(turn.y).add(at.y.mul(turn.x)).add(box.y), 0);
    const where = varying(mix(uvs.xy, uvs.zw, positionGeometry.xy.mul(0.5).add(0.5)));
    text.colorNode = Fn(() => {
      const worn = texture(noise, positionWorld.xy.mul(mm * 0.09)).g.mul(0.5).add(0.62).min(1);
      return vec4(mix(vec3(1), vec3(0.16, 0.115, 0.09), smoothstep(0.08, 0.55, texture(map, where).r).mul(worn).mul(0.95)), 1);
    })();
    layer(places.length, text, { aBox: [4, places.flatMap((p) => p.box)], aUv: [4, places.flatMap((p) => p.uv)], aTurn: [3, places.flatMap((p) => [Math.cos(p.angle), Math.sin(p.angle), p.from])] });

    const ring = attribute("aRing", "vec4"); // x, y, radius, how many pages it takes
    const round = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    this.printed(round);
    round.positionNode = vec3(ring.xy.add(positionGeometry.xy.mul(ring.z).mul(shown(ring.w))), 0);
    const [q, R, seed] = [varying(positionGeometry.xy), varying(ring.z.mul(mm)), varying(fract(ring.x.mul(0.37).add(ring.y.mul(0.71))))];
    round.colorNode = Fn(() => {
      const a = atan(q.y, q.x);
      const bend = sin(a.mul(3).add(seed.mul(20))).mul(0.022).add(sin(a.mul(5).add(seed.mul(41))).mul(0.014));
      const off = length(q).sub(bend.add(0.955)).mul(R);
      const count = floor(R.mul(6.28319).div(1.9)).max(12);
      const along = fract(a.div(6.28319).mul(count)).sub(0.5).mul(1.9);
      const dot_ = max(float(0.2), px.mul(0.7));
      const cover = smoothstep(px.mul(0.7), px.mul(-0.7), length(vec2(along, off)).sub(dot_)).mul(float(0.3).div(dot_).min(1)).mul(0.75);
      return vec4(mix(vec3(1), vec3(0.2, 0.14, 0.1), cover), 1);
    })();
    layer(names.length, round, { aRing: [4, names.flatMap((n) => [...chart.circles.subarray(3 * n.c, 3 * n.c + 3), n.from])] });
  }

  /** Pages as engraved stars: six rays or eight, more for the well linked, each touched up with its own colour. */
  private makeMarks(first: number, n: number) {
    const { f, mm } = this;
    const geo = quads(n);
    geo.setAttribute("aId", ids(n, first));
    const id = attribute("aId", "float");
    const [at, was, look, tint] = [this.pages.read(id, AT), this.pages.read(id, WAS), this.pages.read(id, LOOK), this.pages.read(id, TINT)];
    const seen = length(cameraPosition.sub(at.xyz)).mul(this.pixel);
    const own = tint.w;
    const r = max(look.z.mul(1.25), seen.mul(mix(1.7, 4, own))).mul(at.w).mul(look.y.mul(0.12).add(1));
    const size = r.mul(1.9).add(seen.mul(2));
    const off = vec3(positionGeometry.xy.mul(size), 0);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthFunc: THREE.AlwaysDepth });
    this.printed(mat);
    mat.positionNode = at.xyz.add(off);
    if (f.temporal) mat.mrtNode = mrt({ velocity: motion(at.xyz.add(off), was.xyz.add(off)) });
    const v = varying(vec4(tint.xyz, look.x));
    const loose = varying(own.oneMinus());
    const w = varying(vec4(r.mul(mm), seen.mul(mm), id, look.z.div(this.big)));
    const q3 = varying(vec3(positionGeometry.xy.mul(size).mul(mm), look.z.mul(1.25).div(r.max(1e-3)).min(1)));
    const q = q3.xy;
    mat.colorNode = Fn(() => {
      const s = w.x.div(5); // the same star, smaller
      const p = positionWorld.xy.mul(mm).div(s);
      const px = w.y.div(s);
      const strong = mix(0.3, 1, smoothstep(0.3, 1, v.w)).mul(q3.z.sqrt()).mul(loose.mul(0.45).oneMinus()).toVar(); // paler where it's drawn larger than it is, or thousands add up to black
      const important = step(3.2, w.w);
      const star = starMark(q.div(s), float(5), mix(6, 8, important), w.z, important);
      const cover = ink(star, p, px).mul(strong);
      // Ink stands up from the paper: a bright edge towards the light and a thin shadow behind.
      const lean = f.material >= 3 ? ink(starMark(q.div(s).add(vec2(-0.16, 0.14)), float(5), mix(6, 8, important), w.z, important), p, px).mul(strong).sub(cover).mul(smoothstep(0.35, 0.08, px)) : float(0);
      const d = length(q).div(s);
      d.greaterThan(9).discard();
      // The colourist's dab, a little off its mark; and a ring round the page in focus.
      const dab = wash(length(q.div(s).sub(vec2(0.5, -0.4))).sub(5.2).mul(0.6), p.mul(0.7), fract(w.z.mul(0.618)));
      const ring = ink(abs(d.sub(7.1)).sub(max(float(0.14), px.mul(0.7))), p, px).mul(smoothstep(1.6, 1.95, v.w));
      const c = mix(vec3(1), v.rgb, dab.mul(strong).mul(0.95).min(1));
      return vec4(c.mul(mix(vec3(1), vec3(0.075, 0.055, 0.045), max(cover, ring.mul(0.9)))).mul(lean.max(0).mul(0.28).oneMinus()).add(lean.min(0).negate().mul(0.13)), 1);
    })();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    this.scene.add(mesh);
    return mesh;
  }

  // --- Changes ---

  protected paint() {
    const { ctx, state, data, pages, lines, night } = this;
    if (!lines) return;
    const byGroup = state.colourMode === "group";
    const own = nodeColours(ctx.tokens, data, byGroup);
    const n = data.nodes.length;
    const c = new Float32Array(own.length + 3 * this.ghosts.length).fill(byGroup ? 0.4 : 0); // a hidden page's group isn't known here
    c.set(own);
    if (!byGroup) c.set(clusterColours(ctx.tokens, this.ghosts.map((g) => data.whole.clusters[data.whole.clusterOf[g.slot]].id)), 3 * n);
    const mixed = new Map<string, number[]>();
    for (let i = 0; i < n + this.ghosts.length; i++) {
      const rgb = [c[3 * i], c[3 * i + 1], c[3 * i + 2]];
      const peak = Math.max(...rgb, 1e-3);
      // At night how bright it is comes from the star. By day it's what a wash lets through, mixed so that it has the
      // legend's colour on cream paper, not on white.
      const key = rgb.join();
      if (!night && !mixed.has(key)) mixed.set(key, pigment(rgb));
      // Real stars differ a little, and so do these: up to 6 degrees of hue, so the legend still fits.
      const one = (((i < n ? data.slot[i] : this.ghosts[i - n].slot) * 0.61803) % 1) - 0.5;
      const near = () => this.hue.setRGB(rgb[0] / peak, rgb[1] / peak, rgb[2] / peak).offsetHSL(one / 30, 0, Math.abs(one) * 0.12).toArray();
      pages.data.set(night ? near() : mixed.get(key)!, pages.slot(i, TINT));
      pages.data[pages.slot(i, TINT) + 3] = this.chart.star[i < n ? data.slot[i] : this.ghosts[i - n].slot]; // the other pages mustn't drown the figure
    }
    const recoloured = this.colours.length !== c.length || c.some((v, k) => v !== this.colours[k]);
    if (recoloured) {
      this.colours = Float32Array.from(c);
      this.tintSheet();
    }
    const main = state.hover ?? state.selected;
    const hot = main === null ? [] : data.neighbours[main].filter((j) => j < state.shownNodes && j !== main).slice(0, HOT);
    if (main !== lines.main) lines.drawn.fill(0, this.tree.length);
    lines.main = main;
    lines.hot = hot;
    lines.still = false;
    if (state.reducedMotion) this.draw(0);
  }

  protected cut(nodes: number) {
    if (this.shown.value === nodes) return; // every hover comes by here
    this.shown.value = nodes;
    const [pages, ghosts] = this.each.map((m) => m.geometry as THREE.InstancedBufferGeometry);
    pages.instanceCount = nodes;
    if (ghosts) ghosts.instanceCount = this.ghosts.filter((g) => g.from <= nodes).length;
    if (this.colours.length) this.tintSheet();
  }

  private homeFor = 0;
  private homeIs?: View;
  protected tick(dt: number) {
    const { rig, hills, meteor: m } = this;
    this.pixel.value = rig.tall / Math.max(1, this.height.value);
    if (!this.lines.still) this.draw(dt);
    if (hills) {
      const { aspect } = this.camera;
      if (this.homeFor !== aspect) [this.homeFor, this.homeIs] = [aspect, this.homeView()];
      const h = this.homeIs!;
      // They stay below: going down, the camera takes them along.
      const eye = this.camera.position;
      hills.scale.setScalar(h.dist);
      hills.position.set(h.target[0], Math.min(h.target[1], eye.y), h.target[2] + h.dist);
    }
    if (dt > 0 && m.mesh) {
      m.by.value = dt / 0.75;
      m.at.value += m.by.value;
      m.mesh.visible = m.at.value < 1.3;
      m.next -= dt;
      if (m.next < 0) {
        // One now and then, 20 to 50 seconds apart, never the same way twice.
        const r = (k: number) => (++m.count * 0.7548 + k * 0.5698) % 1;
        const [x, y, a] = [(r(1) - 0.5) * 0.9, 0.05 + 0.25 * r(2), -0.5 - 2.1 * r(3)];
        m.from.value.set(x, y, -1).normalize();
        m.to.value.set(x + 0.42 * Math.cos(a), y + 0.24 * Math.sin(a), -1).normalize();
        m.at.value = m.by.value = 0;
        m.next = 20 + 30 * r(4);
      }
    }
  }
}
