// Neural (shortlist #1): somas sized by links_in on the shared 3D layout; every link a curved dendrite (one
// quadratic Bézier per link, all in one draw call); signal pulses that run along dendrites: ambient firing, a
// steady stream round the note in focus, and a burst when a note is opened (second-brain-3d's path "photon" and
// Astra-Graph's degree-scaled pulses as ideas; no code copied). Dark: bloom and additive light. Light: inked curves,
// solid somas, dark pulses. Reduce motion stops the pulses.
import * as THREE from "three";
import { rng } from "../points";
import { ThreeStyle, centreOf, focusLevels } from "../three-style";
import { colour, nodeColours } from "../tokens";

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
  readonly animated = true;
  protected bloomStrength = 0.75;
  private somas!: THREE.InstancedMesh;
  private dendrites!: THREE.LineSegments;
  private hot!: THREE.LineSegments;
  private pulses!: THREE.Points;
  private ctrl = new Float32Array(0); // one control point per link
  private nodeLinks: number[][] = [];
  private segs = 0;
  private poolSize = 0;
  private slot = 0;
  private time = 0;
  private nextAmbient = 0;
  private nextFocus = 0;
  private rand = rng(9);
  private level = new Float32Array(0);

  protected nodeRadius(i: number) {
    return 1.2 + 0.7 * Math.sqrt(this.ctx.data.nodes[i].links_in);
  }

  protected async build() {
    const { data } = this.ctx;
    const n = data.nodes.length;
    this.pos = await this.ctx.layout(3);
    const few = 1 - Math.min(1, n / 400); // a small graph is seen close up: rounder somas, gentler glow
    this.bloomStrength = 0.75 - 0.45 * few;
    const geo = new THREE.IcosahedronGeometry(1, few > 0.5 ? 5 : 1);
    const soma = new THREE.MeshBasicMaterial({ toneMapped: false });
    // Darker towards the edge, so a soma reads as a ball rather than a disc.
    soma.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace("void main() {",
        "varying float vFacing;\nvoid main() {\n  vFacing = normalize(normalMatrix * mat3(instanceMatrix) * normal).z;");
      s.fragmentShader = s.fragmentShader.replace("void main() {", "varying float vFacing;\nvoid main() {")
        .replace("#include <color_fragment>", "#include <color_fragment>\n  diffuseColor.rgb *= 0.35 + 0.65 * smoothstep(0.0, 0.9, vFacing);");
    };
    this.somas = new THREE.InstancedMesh(geo, soma, n);
    const m = new THREE.Matrix4();
    data.nodes.forEach((_, i) => {
      const s = this.nodeRadius(i);
      m.makeScale(s, s, s).setPosition(this.pos[3 * i], this.pos[3 * i + 1], this.pos[3 * i + 2]);
      this.somas.setMatrixAt(i, m);
      this.somas.setColorAt(i, new THREE.Color(1, 1, 1));
    });
    this.somas.computeBoundingSphere();

    // A control point per link: the midpoint pushed sideways, so links bow like dendrites.
    const L = data.pairs.length / 2;
    this.ctrl = new Float32Array(L * 3);
    this.nodeLinks = Array.from({ length: n }, () => []);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const side = new THREE.Vector3();
    for (let k = 0; k < L; k++) {
      const ia = data.pairs[2 * k];
      const ib = data.pairs[2 * k + 1];
      this.nodeLinks[ia].push(k);
      this.nodeLinks[ib].push(k);
      a.fromArray(this.pos, 3 * ia);
      b.fromArray(this.pos, 3 * ib);
      const mid = a.clone().add(b).multiplyScalar(0.5);
      side.subVectors(b, a).cross(mid.lengthSq() > 1 ? mid : new THREE.Vector3(0, 1, 0)).normalize();
      mid.addScaledVector(side, a.distanceTo(b) * 0.22 * (k % 2 ? 1 : -1));
      this.ctrl.set([mid.x, mid.y, mid.z], 3 * k);
    }
    this.dendrites = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ transparent: true, depthWrite: false }));
    this.hot = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ transparent: true, depthWrite: false }));
    this.hot.renderOrder = 1;
    this.pulses = new THREE.Points(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      vertexShader: PULSE_VERT,
      fragmentShader: PULSE_FRAG,
      uniforms: { uTime: { value: 0 }, uPixel: { value: 1 }, uColour: { value: new THREE.Color() }, uSoft: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }));
    this.pulses.frustumCulled = false;
    this.segs = 0;
    this.poolSize = 0;
    this.makeDendrites();
    this.makePulsePool();
    this.level = new Float32Array(n);
    this.nodeSpace.add(this.dendrites, this.hot, this.somas, this.pulses);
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
    const segs = this.quality === "low" ? 3 : this.quality === "medium" ? 5 : 8;
    if (segs === this.segs) return;
    this.segs = segs;
    const L = this.ctx.data.pairs.length / 2;
    const p = new Float32Array(L * this.segs * 6);
    const v = new THREE.Vector3();
    let o = 0;
    for (let k = 0; k < L; k++) {
      for (let s = 0; s < this.segs; s++) {
        this.bezier(k, s / this.segs, v);
        p[o] = v.x; p[o + 1] = v.y; p[o + 2] = v.z;
        this.bezier(k, (s + 1) / this.segs, v);
        p[o + 3] = v.x; p[o + 4] = v.y; p[o + 5] = v.z;
        o += 6;
      }
    }
    this.dendrites.geometry.dispose();
    this.dendrites.geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(p, 3));
  }

  private makePulsePool() {
    const size = Math.round(600 * this.amount()) + 64;
    if (size === this.poolSize) return;
    this.poolSize = size;
    const g = new THREE.BufferGeometry();
    for (const [name, w] of [["aFrom", 3], ["aCtrl", 3], ["aTo", 3], ["aStart", 1], ["aSpeed", 1]] as const) {
      const attr = new THREE.BufferAttribute(new Float32Array(size * w), w);
      attr.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, attr);
    }
    (g.getAttribute("aStart") as THREE.BufferAttribute).array.fill(-1e9);
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(size * 3), 3));
    this.pulses.geometry.dispose();
    this.pulses.geometry = g;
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
    return (this.nodeLinks[i] ?? []).filter((k) => k < this.state.shownLinks);
  }

  private shownLinks = 0;
  protected cut(nodes: number, links: number) {
    this.somas.count = nodes;
    if (links < this.shownLinks) { // the timeline went back: stop signals on links that are gone
      const start = this.pulses.geometry.getAttribute("aStart") as THREE.BufferAttribute;
      start.array.fill(-1e9);
      start.clearUpdateRanges();
      start.needsUpdate = true;
    }
    this.shownLinks = links;
    this.dendrites.geometry.setDrawRange(0, 2 * this.segs * links);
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
    const nodes = data.nodes;
    const n = nodes.length;
    const dark = this.state.mode === "dark";
    const cols = nodeColours(t, data, this.state.colourMode === "group");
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

    // Dendrite colour: uniform subtle link colour on the base mesh, and only focused links in the hot overlay
    // (avoids rewriting hundreds of thousands of vertices on hover and keeps light-mode normal blending pale).
    const link = colour(t.link);
    const hot = colour(t.accent);
    const any = this.state.focus.size > 0;
    const centre = centreOf(this.state);
    const dm = this.dendrites.material as THREE.LineBasicMaterial;
    dm.color.copy(link);
    dm.blending = dark ? THREE.AdditiveBlending : THREE.NormalBlending;
    dm.opacity = Math.min(1, t.linkAlpha * (dark ? 0.4 : 0.45) * (any ? 0.35 : 1));

    const links = centre !== null ? this.linksOf(centre) : [];
    const hp = new Float32Array(links.length * this.segs * 6);
    const v = new THREE.Vector3();
    let o = 0;
    for (const k of links) {
      for (let s = 0; s < this.segs; s++) {
        this.bezier(k, s / this.segs, v);
        hp[o] = v.x; hp[o + 1] = v.y; hp[o + 2] = v.z;
        this.bezier(k, (s + 1) / this.segs, v);
        hp[o + 3] = v.x; hp[o + 4] = v.y; hp[o + 5] = v.z;
        o += 6;
      }
    }
    this.hot.geometry.dispose();
    this.hot.geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(hp, 3));
    const hm = this.hot.material as THREE.LineBasicMaterial;
    hm.color.copy(hot);
    hm.blending = dark ? THREE.AdditiveBlending : THREE.NormalBlending;
    hm.opacity = 0.9;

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
    const L = this.state.shownLinks;
    if (!L) return;
    // Ambient firing, scaled by the quality preset: hubs fire more often (pick a node by degree, then a link).
    if (this.time > this.nextAmbient) {
      this.nextAmbient = this.time + (0.06 / this.amount()) * Math.max(1, 40 / L); // a few links fire now and then, not in a stream
      this.fire(Math.floor(this.rand.u() * L), this.rand.u() < 0.5 ? 0 : 1, 0.5 + this.rand.u() * 0.5);
    }
    const centre = centreOf(this.state);
    if (centre !== null && this.time > this.nextFocus) {
      this.nextFocus = this.time + 0.35;
      for (const k of this.linksOf(centre).slice(0, 24)) this.fire(k, data.pairs[2 * k] === centre ? 0 : 1, 1.1);
    }
  }
}
