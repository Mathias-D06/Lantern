// Neural (shortlist #1): somas sized by links_in on the shared 3D layout; every link a curved dendrite (one
// quadratic Bézier per link, all in one draw call); signal pulses that run along dendrites: ambient firing, a
// steady stream round the note in focus, and a burst when a note is opened (second-brain-3d's path "photon" and
// Astra-Graph's degree-scaled pulses as ideas; no code copied). Dark: bloom and additive light. Light: inked curves,
// solid somas, dark pulses. Reduce motion stops the pulses.
import * as THREE from "three";
import { rng } from "../common/points";
import { ThreeStyle, centreOf, focusLevels } from "../common/three-style";
import { colour, nodeColours } from "../common/tokens";

const PULSE_VERT = /* glsl */ `
  attribute vec3 aFrom;
  attribute vec3 aCtrl;
  attribute vec3 aTo;
  attribute float aStart;
  attribute float aSpeed;
  uniform float uTime;
  uniform float uPixel;
  varying float vAlpha;
  void main() {
    float t = (uTime - aStart) * aSpeed;
    vAlpha = step(0.0, t) * step(t, 1.0) * sin(clamp(t, 0.0, 1.0) * 3.14159);
    float s = clamp(t, 0.0, 1.0);
    vec3 p = mix(mix(aFrom, aCtrl, s), mix(aCtrl, aTo, s), s);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = vAlpha > 0.0 ? clamp(9.0 * uPixel * 300.0 / -mv.z, 2.0, 22.0) : 0.0;
  }
`;
const PULSE_FRAG = /* glsl */ `
  uniform vec3 uColour;
  uniform float uSoft;
  varying float vAlpha;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0) discard;
    float a = mix(1.0 - smoothstep(0.6, 1.0, r), pow(1.0 - r, 2.0), uSoft);
    gl_FragColor = vec4(uColour, a * vAlpha);
  }
`;

export class NeuralStyle extends ThreeStyle {
  readonly id = "neural";
  readonly name = "Neural";
  readonly darkOnly = false;
  readonly animated = true;
  protected bloomStrength = 0.75;
  private somas!: THREE.InstancedMesh;
  private dendrites!: THREE.LineSegments;
  private pulses!: THREE.Points;
  private ctrl = new Float32Array(0); // one control point per link
  private segs = 8;
  private slot = 0;
  private time = 0;
  private nextAmbient = 0;
  private nextFocus = 0;
  private rand = rng(9);
  private level = new Float32Array(0);

  protected async build() {
    const { data } = this.ctx;
    const n = data.graph.nodes.length;
    this.pos = await this.ctx.layout(3);
    const geo = new THREE.IcosahedronGeometry(1, 1);
    this.somas = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ toneMapped: false }), n);
    const m = new THREE.Matrix4();
    data.graph.nodes.forEach((d, i) => {
      const s = 1.2 + 0.7 * Math.sqrt(d.links_in);
      m.makeScale(s, s, s).setPosition(this.pos[3 * i], this.pos[3 * i + 1], this.pos[3 * i + 2]);
      this.somas.setMatrixAt(i, m);
      this.somas.setColorAt(i, new THREE.Color(1, 1, 1));
    });
    this.somas.computeBoundingSphere();

    // A control point per link: the midpoint pushed sideways, so links bow like dendrites.
    const L = data.pairs.length / 2;
    this.ctrl = new Float32Array(L * 3);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const side = new THREE.Vector3();
    for (let k = 0; k < L; k++) {
      a.fromArray(this.pos, 3 * data.pairs[2 * k]);
      b.fromArray(this.pos, 3 * data.pairs[2 * k + 1]);
      const mid = a.clone().add(b).multiplyScalar(0.5);
      side.subVectors(b, a).cross(mid.lengthSq() > 1 ? mid : new THREE.Vector3(0, 1, 0)).normalize();
      mid.addScaledVector(side, a.distanceTo(b) * 0.22 * (k % 2 ? 1 : -1));
      this.ctrl.set([mid.x, mid.y, mid.z], 3 * k);
    }
    this.dendrites = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
    this.pulses = new THREE.Points(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      vertexShader: PULSE_VERT,
      fragmentShader: PULSE_FRAG,
      uniforms: { uTime: { value: 0 }, uPixel: { value: 1 }, uColour: { value: new THREE.Color() }, uSoft: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }));
    this.pulses.frustumCulled = false;
    this.makeDendrites();
    this.makePulsePool();
    this.level = new Float32Array(n);
    this.nodeSpace.add(this.dendrites, this.somas, this.pulses);
    this.focusDistance = 70;
  }

  private bezier(k: number, s: number, out: THREE.Vector3) {
    const { pairs } = this.ctx.data;
    const i = 3 * pairs[2 * k];
    const j = 3 * pairs[2 * k + 1];
    const c = 3 * k;
    const u = 1 - s;
    out.set(
      u * u * this.pos[i] + 2 * u * s * this.ctrl[c] + s * s * this.pos[j],
      u * u * this.pos[i + 1] + 2 * u * s * this.ctrl[c + 1] + s * s * this.pos[j + 1],
      u * u * this.pos[i + 2] + 2 * u * s * this.ctrl[c + 2] + s * s * this.pos[j + 2],
    );
  }

  /** All dendrites as one LineSegments; segments per curve follow the quality preset. */
  private makeDendrites() {
    this.segs = this.quality === "low" ? 3 : this.quality === "medium" ? 5 : 8;
    const L = this.ctx.data.pairs.length / 2;
    const p = new Float32Array(L * this.segs * 6);
    const v = new THREE.Vector3();
    let o = 0;
    for (let k = 0; k < L; k++) {
      for (let s = 0; s < this.segs; s++) {
        this.bezier(k, s / this.segs, v);
        p.set([v.x, v.y, v.z], o);
        this.bezier(k, (s + 1) / this.segs, v);
        p.set([v.x, v.y, v.z], o + 3);
        o += 6;
      }
    }
    const g = this.dendrites.geometry;
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(p.length), 3));
  }

  private makePulsePool() {
    const size = Math.round(600 * this.amount()) + 64;
    const g = this.pulses.geometry;
    for (const [name, w] of [["aFrom", 3], ["aCtrl", 3], ["aTo", 3], ["aStart", 1], ["aSpeed", 1]] as const) {
      const attr = new THREE.BufferAttribute(new Float32Array(size * w), w);
      attr.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, attr);
    }
    (g.getAttribute("aStart") as THREE.BufferAttribute).array.fill(-1e9);
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(size * 3), 3));
    this.slot = 0;
  }

  /** Fire a pulse along link k, from end `from` (0 = source, 1 = target). */
  private fire(k: number, from: 0 | 1, speed: number) {
    const g = this.pulses.geometry;
    const size = (g.getAttribute("aStart") as THREE.BufferAttribute).count;
    const s = this.slot++ % size;
    const { pairs } = this.ctx.data;
    const i = 3 * pairs[2 * k + from];
    const j = 3 * pairs[2 * k + 1 - from];
    const set = (name: string, vals: ArrayLike<number>) => {
      const a = g.getAttribute(name) as THREE.BufferAttribute;
      (a.array as Float32Array).set(vals, s * a.itemSize);
      a.addUpdateRange(s * a.itemSize, a.itemSize);
      a.needsUpdate = true;
    };
    set("aFrom", this.pos.subarray(i, i + 3));
    set("aTo", this.pos.subarray(j, j + 3));
    set("aCtrl", this.ctrl.subarray(3 * k, 3 * k + 3));
    set("aStart", [this.time]);
    set("aSpeed", [speed]);
  }

  private linksOf(i: number) {
    const out: number[] = [];
    const { pairs } = this.ctx.data;
    for (let k = 0; k < pairs.length; k += 2) if (pairs[k] === i || pairs[k + 1] === i) out.push(k / 2);
    return out;
  }

  setState(state: Parameters<ThreeStyle["setState"]>[0]) {
    const opened = state.selected !== null && state.selected !== this.state?.selected;
    super.setState(state);
    if (opened && !state.reducedMotion) {
      for (const k of this.linksOf(state.selected!)) this.fire(k, this.ctx.data.pairs[2 * k] === state.selected ? 0 : 1, 0.9);
    }
  }

  protected qualityChanged() {
    if (!this.dendrites) return;
    this.makeDendrites();
    this.makePulsePool();
    this.paint();
    const px = this.renderer.getPixelRatio();
    (this.pulses.material as THREE.ShaderMaterial).uniforms.uPixel.value = px;
  }

  protected paint() {
    if (!this.somas) return;
    const t = this.ctx.tokens;
    const { data } = this.ctx;
    const nodes = data.graph.nodes;
    const n = nodes.length;
    const dark = this.state.mode === "dark";
    const cols = nodeColours(t, nodes.map((d) => d.cluster), nodes.map((d) => data.groupIndex.get(d.group) ?? 0), this.state.colourMode === "group");
    focusLevels(n, this.state, this.level);
    const bg = colour(t.bg);
    const sel = colour(t.selected);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      c.setRGB(cols[3 * i], cols[3 * i + 1], cols[3 * i + 2]);
      if (i === this.state.selected || i === this.state.hover) c.copy(sel);
      else if (this.level[i] < 1) c.lerp(bg, 0.75);
      else if (dark && this.level[i] > 1) c.multiplyScalar(1.4);
      this.somas.setColorAt(i, c);
    }
    this.somas.instanceColor!.needsUpdate = true;

    // Dendrite colour: the link token, brighter round the focus, faded elsewhere when something is in focus.
    const link = colour(t.link);
    const hot = colour(t.accent);
    const any = this.state.focus.size > 0;
    const centre = centreOf(this.state);
    const arr = (this.dendrites.geometry.getAttribute("color") as THREE.BufferAttribute).array as Float32Array;
    const base = dark ? t.linkAlpha * 0.4 : t.linkAlpha * 0.45;
    const L = data.pairs.length / 2;
    for (let k = 0; k < L; k++) {
      const touches = centre !== null && (data.pairs[2 * k] === centre || data.pairs[2 * k + 1] === centre);
      const col = touches ? hot : link;
      const f = touches ? 1 : any ? base * 0.35 : base;
      for (let s = 0; s < this.segs * 2; s++) arr.set([col.r * f, col.g * f, col.b * f], (k * this.segs * 2 + s) * 3);
    }
    (this.dendrites.geometry.getAttribute("color") as THREE.BufferAttribute).needsUpdate = true;
    const dm = this.dendrites.material as THREE.LineBasicMaterial;
    dm.blending = dark ? THREE.AdditiveBlending : THREE.NormalBlending;
    dm.opacity = dark ? 1 : 0.9;

    const pm = this.pulses.material as THREE.ShaderMaterial;
    pm.uniforms.uColour.value.copy(dark ? colour(t.selected).lerp(hot, 0.3) : hot.clone().multiplyScalar(0.7));
    pm.uniforms.uSoft.value = dark ? 1 : 0;
    pm.blending = dark ? THREE.AdditiveBlending : THREE.NormalBlending;
    this.pulses.visible = !this.state.reducedMotion;
  }

  protected tick(dt: number) {
    if (this.state.reducedMotion) return;
    this.time += dt;
    (this.pulses.material as THREE.ShaderMaterial).uniforms.uTime.value = this.time;
    const { data } = this.ctx;
    const L = data.pairs.length / 2;
    if (!L) return;
    // Ambient firing, scaled by the quality preset: hubs fire more often (pick a node by degree, then a link).
    if (this.time > this.nextAmbient) {
      this.nextAmbient = this.time + 0.06 / this.amount();
      this.fire(Math.floor(this.rand.u() * L), this.rand.u() < 0.5 ? 0 : 1, 0.5 + this.rand.u() * 0.5);
    }
    const centre = centreOf(this.state);
    if (centre !== null && this.time > this.nextFocus) {
      this.nextFocus = this.time + 0.35;
      for (const k of this.linksOf(centre).slice(0, 24)) this.fire(k, data.pairs[2 * k] === centre ? 0 : 1, 1.1);
    }
  }
}
