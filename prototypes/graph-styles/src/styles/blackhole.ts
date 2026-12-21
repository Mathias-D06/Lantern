// Black hole (shortlist #3): notes as stardust on Kepler orbits, the most linked and newest nearest the horizon
// (log-spaced radii); a shader accretion disc with Doppler brightening; a black horizon; and one cheap image-space
// lens pass that bends the frame round the centre (docs/research/graph-visuals.md, "The black-hole look": pass 2,
// written for Lantern; no code copied from the MPL / CC BY-NC / unlicensed sources). Picking and labels use the
// undistorted orbit positions (P1). Dark-only.
import * as THREE from "three";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { cloud, rng, type Cloud } from "../common/points";
import { ThreeStyle, centreOf, focusLevels, focusPairs } from "../common/three-style";
import { colour, nodeColours } from "../common/tokens";

const H = 12; // horizon radius, world units

const LENS = {
  uniforms: {
    tDiffuse: { value: null },
    uCentre: { value: new THREE.Vector2(0.5, 0.5) },
    uRadius: { value: 0.05 },
    uAspect: { value: 1 },
    uStrength: { value: 1.6 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uCentre;
    uniform float uRadius;
    uniform float uAspect;
    uniform float uStrength;
    varying vec2 vUv;
    void main() {
      if (uStrength <= 0.001) {
        gl_FragColor = texture2D(tDiffuse, vUv);
        return;
      }
      vec2 d = vUv - uCentre;
      d.x *= uAspect;
      float r = max(length(d), 1e-5);
      // Point-lens bending: the sample moves towards the centre by k / r, which folds the far side into a ring.
      float k = uStrength * uRadius * uRadius;
      float rs = r - k / r;
      vec2 s = d / r * rs;
      s.x /= uAspect;
      vec4 c = texture2D(tDiffuse, uCentre + s);
      float shadow = smoothstep(uRadius * 0.92, uRadius * 1.05, r);
      float ring = exp(-pow((r - uRadius * 1.5) / (uRadius * 0.08), 2.0));
      gl_FragColor = vec4(c.rgb * shadow + vec3(1.0, 0.82, 0.55) * ring * 0.6, 1.0);
    }
  `,
};

const DISC_VERT = /* glsl */ `
  varying vec2 vPos;
  void main() { vPos = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const DISC_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uHot;
  uniform vec3 uWarm;
  uniform float uInner;
  uniform float uOuter;
  varying vec2 vPos;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  void main() {
    float r = length(vPos);
    float t = (r - uInner) / (uOuter - uInner);
    float a = atan(vPos.y, vPos.x);
    float spin = uTime * 1.8 / pow(max(r / uInner, 1.0), 1.5);
    float bands = noise(vec2((a + spin) * 6.0, r * 0.35)) * 0.6 + noise(vec2((a + spin) * 17.0, r * 1.1)) * 0.4;
    float glow = pow(1.0 - clamp(t, 0.0, 1.0), 2.2) * smoothstep(0.0, 0.06, t);
    float doppler = 1.0 + 0.55 * sin(a);
    vec3 col = mix(uWarm, uHot, pow(1.0 - t, 3.0)) * (0.35 + 0.9 * bands) * doppler;
    gl_FragColor = vec4(col * glow, glow);
  }
`;

const DUST_VERT = /* glsl */ `
  attribute float aR;
  attribute float aPhase;
  attribute float aY;
  uniform float uTime;
  uniform float uPixel;
  varying vec3 vColour;
  varying float vAlpha;
  uniform vec3 uColour;
  void main() {
    float w = 6.0 / pow(aR / ${H.toFixed(1)}, 1.5);
    float a = aPhase + uTime * w * 0.08;
    vec4 mv = modelViewMatrix * vec4(aR * cos(a), aY, aR * sin(a), 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(2.2 * uPixel * 300.0 / -mv.z, 1.0, 6.0);
    vColour = uColour;
    vAlpha = 0.5;
  }
`;

export class BlackHoleStyle extends ThreeStyle {
  readonly id = "blackhole";
  readonly name = "Black hole";
  readonly darkOnly = true;
  readonly animated = true;
  protected bloomStrength = 0.8;
  private stars!: Cloud;
  private dust!: THREE.Points;
  private disc!: THREE.Mesh;
  private hot!: THREE.LineSegments;
  private lens = new ShaderPass(LENS);
  private orbitR = new Float32Array(0);
  private orbitA = new Float32Array(0);
  private orbitY = new Float32Array(0);
  private orbitW = new Float32Array(0);
  private hotPairs: number[] = [];
  private hotAttr: THREE.BufferAttribute | null = null;
  private dustCount = -1;
  private outer = 400;
  private time = 0;

  protected async build() {
    const { data } = this.ctx;
    const nodes = data.graph.nodes;
    const n = nodes.length;
    // Closeness to the centre: links (ranked) and recency together.
    const byLinks = [...nodes.keys()].sort((a, b) => nodes[b].links_in - nodes[a].links_in);
    const linkRank = new Float32Array(n);
    byLinks.forEach((i, k) => (linkRank[i] = 1 - k / Math.max(1, n - 1)));
    const r = rng(3);
    const inner = H * 4;
    this.outer = H * (8 + 1.4 * Math.sqrt(n));
    this.orbitR = new Float32Array(n);
    this.orbitA = new Float32Array(n);
    this.orbitY = new Float32Array(n);
    this.orbitW = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const score = 0.6 * linkRank[i] + 0.4 * data.age[i];
      const rad = inner * Math.exp(Math.log(this.outer / inner) * (1 - score) ** 0.85);
      this.orbitR[i] = rad * (0.97 + 0.06 * r.u());
      this.orbitA[i] = r.u() * Math.PI * 2;
      this.orbitY[i] = r.normal() * (1 + rad * 0.025);
      this.orbitW[i] = 0.48 / Math.pow(this.orbitR[i] / H, 1.5);
    }
    this.pos = new Float32Array(n * 3);
    this.placeNodes(0);
    this.stars = cloud(this.pos, Float32Array.from(nodes, (d) => 7 + 6 * Math.sqrt(d.links_in)), { scale: 380, maxSize: 40 });

    const discGeo = new THREE.RingGeometry(H * 1.7, H * 13, 192, 1);
    this.disc = new THREE.Mesh(discGeo, new THREE.ShaderMaterial({
      vertexShader: DISC_VERT,
      fragmentShader: DISC_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uHot: { value: new THREE.Color(1, 0.95, 0.85) },
        uWarm: { value: new THREE.Color() },
        uInner: { value: H * 1.7 },
        uOuter: { value: H * 13 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }));
    this.disc.rotation.x = -Math.PI / 2;
    const horizon = new THREE.Mesh(new THREE.SphereGeometry(H, 48, 24), new THREE.MeshBasicMaterial({ color: 0x000000 }));
    this.hot = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.dust = new THREE.Points(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      vertexShader: DUST_VERT,
      fragmentShader: /* glsl */ `
        varying vec3 vColour; varying float vAlpha;
        void main() { float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0) discard; gl_FragColor = vec4(vColour, (1.0 - r) * vAlpha); }
      `,
      uniforms: { uTime: { value: 0 }, uPixel: { value: 1 }, uColour: { value: new THREE.Color() } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }));
    this.dust.frustumCulled = false;
    this.dustCount = -1;
    this.hotPairs = [];
    this.hotAttr = null;
    this.makeDust();
    this.nodeSpace.add(this.disc, this.dust, horizon, this.hot, this.stars.points);
    this.focusDistance = 70;
  }

  private makeDust() {
    const count = Math.round(20000 * this.amount());
    if (count === this.dustCount) return;
    this.dustCount = count;
    const r = rng(5);
    const aR = new Float32Array(count);
    const aP = new Float32Array(count);
    const aY = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      aR[i] = H * 2 + Math.pow(r.u(), 1.5) * (this.outer - H * 2);
      aP[i] = r.u() * Math.PI * 2;
      aY[i] = r.normal() * (0.5 + aR[i] * 0.02);
    }
    const g = this.dust.geometry;
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute("aR", new THREE.BufferAttribute(aR, 1));
    g.setAttribute("aPhase", new THREE.BufferAttribute(aP, 1));
    g.setAttribute("aY", new THREE.BufferAttribute(aY, 1));
  }

  private placeNodes(time: number) {
    for (let i = 0; i < this.orbitR.length; i++) {
      const R = this.orbitR[i];
      const a = this.orbitA[i] + time * this.orbitW[i];
      this.pos[3 * i] = R * Math.cos(a);
      this.pos[3 * i + 1] = this.orbitY[i];
      this.pos[3 * i + 2] = R * Math.sin(a);
    }
  }

  protected extraPasses() {
    return [this.lens];
  }

  protected qualityChanged() {
    if (!this.dust) return;
    this.makeDust();
    const px = this.renderer.getPixelRatio();
    this.stars.material.uniforms.uPixel.value = px;
    (this.dust.material as THREE.ShaderMaterial).uniforms.uPixel.value = px;
  }

  protected cameraHome() {
    return { position: new THREE.Vector3(0, this.outer * 0.16, this.outer * 0.55), target: new THREE.Vector3() };
  }

  protected paint() {
    if (!this.stars) return;
    const t = this.ctx.tokens;
    const { data } = this.ctx;
    const nodes = data.graph.nodes;
    const cols = nodeColours(t, nodes.map((d) => d.cluster), nodes.map((d) => data.groupIndex.get(d.group) ?? 0), this.state.colourMode === "group");
    const sel = colour(t.selected);
    for (const i of [this.state.selected, this.state.hover]) if (i !== null) cols.set([sel.r, sel.g, sel.b], 3 * i);
    this.stars.colour.copyArray(cols).needsUpdate = true;
    focusLevels(nodes.length, this.state, this.stars.level.array as Float32Array);
    this.stars.level.needsUpdate = true;
    this.stars.material.uniforms.uTwinkle.value = this.state.reducedMotion ? 0 : 1;
    // A neutral amber disc, so the Okabe–Ito stars stay distinct from it.
    (this.disc.material as THREE.ShaderMaterial).uniforms.uWarm.value.copy(colour(t.palette[0])).lerp(new THREE.Color(0.6, 0.45, 0.35), 0.5);
    (this.dust.material as THREE.ShaderMaterial).uniforms.uColour.value.copy(colour(t.muted)).multiplyScalar(0.55);
    (this.hot.material as THREE.LineBasicMaterial).color.copy(colour(t.accent));
    this.hotPairs = focusPairs(data.pairs, centreOf(this.state));
    this.syncHot(true);
  }

  private syncHot(reallocate = false) {
    const count = this.hotPairs.length;
    if (reallocate || !this.hotAttr || this.hotAttr.count < count) {
      this.hot.geometry.dispose();
      const attr = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
      attr.setUsage(THREE.DynamicDrawUsage);
      this.hotAttr = attr;
      this.hot.geometry = new THREE.BufferGeometry().setAttribute("position", attr);
    }
    const arr = this.hotAttr.array as Float32Array;
    for (let k = 0; k < count; k++) {
      const i = 3 * this.hotPairs[k];
      arr[3 * k] = this.pos[i];
      arr[3 * k + 1] = this.pos[i + 1];
      arr[3 * k + 2] = this.pos[i + 2];
    }
    this.hot.geometry.setDrawRange(0, count);
    this.hotAttr.needsUpdate = true;
  }

  protected tick(dt: number) {
    if (!this.state.reducedMotion) {
      this.time += dt;
      this.placeNodes(this.time);
      (this.stars.points.geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
      if (this.hotPairs.length > 0) this.syncHot(false);
    }
    (this.disc.material as THREE.ShaderMaterial).uniforms.uTime.value = this.time;
    (this.dust.material as THREE.ShaderMaterial).uniforms.uTime.value = this.time;
    this.stars.material.uniforms.uTime.value = this.time;
    // The lens follows the horizon on screen.
    const c = new THREE.Vector3().project(this.camera);
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0).multiplyScalar(H);
    const e = right.project(this.camera);
    const aspect = this.camera.aspect;
    const u = this.lens.uniforms;
    u.uCentre.value.set((c.x + 1) / 2, (c.y + 1) / 2);
    u.uRadius.value = (Math.abs(e.x - c.x) / 2) * aspect;
    u.uAspect.value = aspect;
    u.uStrength.value = c.z < 1 ? 1.6 : 0;
  }
}
