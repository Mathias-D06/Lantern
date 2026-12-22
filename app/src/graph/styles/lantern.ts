// Lantern festival (shortlist #4): notes as paper lanterns (one InstancedMesh, ~64 triangles each), spread by the
// shared 2D layout and risen by age (the newest just launched, the oldest highest); a candle-lit gradient shader in
// the cluster colour; halos and rising embers in the dark; sunlit paper with dark rims in light; faint threads for
// links, bright ones round the note in focus. Sway and embers stop when motion is reduced.
import * as THREE from "three";
import { cloud, rng, type Cloud } from "../points";
import { ThreeStyle, focusLevels, focusPairs } from "../three-style";
import { colour, nodeColours } from "../tokens";

const VERT = /* glsl */ `
  attribute float aPhase;
  attribute float aLevel;
  uniform float uTime;
  uniform float uSway;
  varying float vH;
  varying vec3 vColour;
  varying float vLevel;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vH = position.y / 1.7;
    vColour = instanceColor;
    vLevel = aLevel;
    vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
    wp.x += uSway * sin(uTime * 0.7 + aPhase) * 0.7;
    wp.y += uSway * sin(uTime * 0.45 + aPhase * 1.7) * 0.9;
    vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
    vView = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const FRAG = /* glsl */ `
  uniform float uDark;
  uniform vec3 uBg;
  uniform vec3 uCandle;
  varying float vH;
  varying vec3 vColour;
  varying float vLevel;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vec3 paper = mix(vColour, uCandle, 0.16);
    float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 2.0);
    // Dark: lit from inside, brightest near the candle at the bottom, darker towards the crown so shapes read clearly.
    // Light: matte paper, dark rim.
    vec3 glow = paper * (0.34 + 0.72 * pow(1.0 - vH, 1.6)) + uCandle * pow(1.0 - vH, 6.0) * 0.35;
    vec3 day = paper * (0.72 + 0.28 * vH) * (1.0 - 0.55 * rim);
    vec3 c = mix(day, glow, uDark);
    c = mix(uBg, c, clamp(vLevel, 0.2, 1.0));
    c *= vLevel > 1.9 ? 1.35 : vLevel > 1.5 ? 1.12 : 1.0;
    if (vLevel > 1.9 && uDark > 0.5) c += uCandle * 0.28;
    gl_FragColor = vec4(c, 1.0);
  }
`;

export class LanternStyle extends ThreeStyle {
  readonly animated = true;
  protected bloomStrength = 0.24;
  private lanterns!: THREE.InstancedMesh;
  private halos!: Cloud;
  private embers!: Cloud;
  private threads!: THREE.LineSegments;
  private hot!: THREE.LineSegments;
  private level!: THREE.InstancedBufferAttribute;
  private extent = 100;
  private top = 60;
  private few = 0;
  private big = 1;
  private emberCount = -1;
  private time = 0;

  protected nodeRadius(i: number) {
    return (3 + 1.1 * Math.sqrt(this.ctx.data.nodes[i].links_in)) * this.big;
  }

  protected async build() {
    const { data } = this.ctx;
    const nodes = data.nodes;
    const n = nodes.length;
    const flat = await this.ctx.layout(2);
    const box = new THREE.Box3().setFromArray(flat);
    this.extent = Math.max(60, box.getSize(new THREE.Vector3()).length() / 2);
    this.top = this.extent * 0.3;
    const c = box.getCenter(new THREE.Vector3());
    this.pos = new Float32Array(n * 3);
    // A big festival is seen from further away, so its lanterns are larger so their shapes stay readable at home.
    // Bloom stays restrained at every size: dense clusters already add up through their halos.
    this.big = THREE.MathUtils.clamp(this.extent / 130, 0.8, 2.4);
    this.few = 1 - Math.min(1, n / 400);
    this.bloomStrength = 0.24 - 0.04 * this.few;
    const scale = Float32Array.from(nodes, (_, i) => this.nodeRadius(i));
    for (let i = 0; i < n; i++) {
      this.pos[3 * i] = flat[3 * i] - c.x;
      this.pos[3 * i + 1] = 4 + (1 - data.age[i]) * this.top + scale[i] * 0.85;
      this.pos[3 * i + 2] = flat[3 * i + 1] - c.y;
    }

    const profile = [[0.42, 0], [0.78, 0.22], [0.92, 0.75], [0.82, 1.3], [0.5, 1.62], [0.32, 1.7]].map(([x, y]) => new THREE.Vector2(x, y));
    const geo = new THREE.LatheGeometry(profile, 8);
    geo.translate(0, -0.85, 0);
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT.replace("position.y / 1.7", "(position.y + 0.85) / 1.7"),
      fragmentShader: FRAG,
      uniforms: { uTime: { value: 0 }, uSway: { value: 1 }, uDark: { value: 1 }, uBg: { value: new THREE.Color() }, uCandle: { value: new THREE.Color(1, 0.72, 0.38) } },
      side: THREE.DoubleSide,
    });
    this.lanterns = new THREE.InstancedMesh(geo, mat, n);
    const m = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
      m.makeScale(scale[i], scale[i], scale[i]).setPosition(this.pos[3 * i], this.pos[3 * i + 1], this.pos[3 * i + 2]);
      this.lanterns.setMatrixAt(i, m);
      this.lanterns.setColorAt(i, new THREE.Color(1, 1, 1));
    }
    const r = rng(17);
    geo.setAttribute("aPhase", new THREE.InstancedBufferAttribute(Float32Array.from({ length: n }, () => r.u() * 6.28), 1));
    this.level = new THREE.InstancedBufferAttribute(new Float32Array(n).fill(1), 1);
    geo.setAttribute("aLevel", this.level);
    this.lanterns.frustumCulled = false;

    // Tighter halos as the festival grows so clusters glow in their own hue instead of merging into a white wash.
    const haloSpan = 8 + 4 * this.few;
    this.halos = cloud(this.pos, Float32Array.from(scale, (s) => s * haloSpan), { scale: 300, maxSize: 64 });
    this.embers = cloud(new Float32Array(0), new Float32Array(0), { scale: 300, maxSize: 6 });
    this.emberCount = -1;
    this.makeEmbers();

    const tp = new Float32Array(data.pairs.length * 3);
    data.pairs.forEach((i, k) => tp.set(this.pos.subarray(3 * i, 3 * i + 3), 3 * k));
    this.threads = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(tp, 3)),
      new THREE.LineBasicMaterial({ transparent: true, depthWrite: false }),
    );
    this.hot = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ transparent: true, depthWrite: false }));
    this.nodeSpace.add(this.threads, this.hot, this.halos.points, this.embers.points, this.lanterns);
    this.focusDistance = 110;
  }

  private makeEmbers() {
    const count = Math.round(2500 * this.amount() * (1 - 0.7 * this.few));
    if (count === this.emberCount) return;
    this.emberCount = count;
    const r = rng(23);
    const p: number[] = [];
    for (let i = 0; i < count; i++) p.push((r.u() - 0.5) * this.extent * 2, r.u() * this.top * 1.4, (r.u() - 0.5) * this.extent * 2);
    const g = this.embers.points.geometry;
    g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute("aColour", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute("aSize", new THREE.BufferAttribute(Float32Array.from({ length: count }, () => 2 + 3 * r.u()), 1));
    g.setAttribute("aLevel", new THREE.BufferAttribute(new Float32Array(count).fill(0.7), 1));
    g.setAttribute("aPhase", new THREE.BufferAttribute(Float32Array.from({ length: count }, () => r.u() * 6.28), 1));
    this.embers.colour = g.getAttribute("aColour") as THREE.BufferAttribute;
  }

  protected qualityChanged() {
    if (!this.embers) return;
    this.makeEmbers();
    this.paint();
    for (const c of [this.halos, this.embers]) c.material.uniforms.uPixel.value = this.renderer.getPixelRatio();
  }

  protected cameraHome() {
    const n = this.ctx.data.nodes.length;
    const bounds = new THREE.Box3();
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      // +1 covers the lantern sway amplitude so swaying lanterns don't clip the window edge.
      const pad = this.nodeRadius(i) + 1;
      const x = this.pos[3 * i];
      const y = this.pos[3 * i + 1];
      const z = this.pos[3 * i + 2];
      bounds.expandByPoint(v.set(x - pad, y - pad, z - pad));
      bounds.expandByPoint(v.set(x + pad, y + pad, z + pad));
    }
    const target = n > 0 ? bounds.getCenter(new THREE.Vector3()) : new THREE.Vector3(0, this.top * 0.45, 0);
    // Gentle upward gaze towards the rising lanterns; distance fits every lantern's radius and depth at any aspect.
    const dir = new THREE.Vector3(0, -0.06, 1).normalize();
    const forward = dir.clone().negate();
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(right, forward).normalize();
    const margin = 1.14;
    const tv = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / margin;
    const th = tv * Math.max(0.1, this.camera.aspect);
    const invSinV = Math.hypot(1, tv) / tv;
    const invSinH = Math.hypot(1, th) / th;
    // Keep a small minimum room round one to three lanterns.
    let dist = 25 * Math.max(invSinV, invSinH);
    for (let i = 0; i < n; i++) {
      v.set(this.pos[3 * i] - target.x, this.pos[3 * i + 1] - target.y, this.pos[3 * i + 2] - target.z);
      const xc = Math.abs(v.dot(right));
      const yc = Math.abs(v.dot(up));
      const zc = v.dot(dir);
      const pad = this.nodeRadius(i) + 1;
      dist = Math.max(dist, zc + xc / th + pad * invSinH, zc + yc / tv + pad * invSinV);
    }
    return { position: target.clone().addScaledVector(dir, dist), target };
  }

  protected cut(nodes: number, links: number) {
    this.lanterns.count = nodes;
    this.halos.points.geometry.setDrawRange(0, nodes);
    this.threads.geometry.setDrawRange(0, 2 * links);
  }

  protected paint() {
    if (!this.lanterns) return;
    const t = this.ctx.tokens;
    const { data } = this.ctx;
    const nodes = data.nodes;
    const n = nodes.length;
    const dark = this.state.mode === "dark";
    const cols = nodeColours(t, data, this.state.colourMode === "group");
    const sel = colour(t.selected);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      c.setRGB(cols[3 * i], cols[3 * i + 1], cols[3 * i + 2]);
      if (!dark && (i === this.state.selected || i === this.state.hover)) c.copy(sel); // in the dark the lift and halo mark it
      this.lanterns.setColorAt(i, c);
    }
    this.lanterns.instanceColor!.needsUpdate = true;
    focusLevels(n, this.state, this.level.array as Float32Array);
    this.level.needsUpdate = true;
    const u = (this.lanterns.material as THREE.ShaderMaterial).uniforms;
    u.uDark.value = dark ? 1 : 0;
    u.uBg.value.copy(colour(t.bg));
    u.uSway.value = this.state.reducedMotion ? 0 : 1;

    // Halos and embers only light up the dark; in light mode they'd wash out the paper.
    // Keep mostly the cluster hue in the halo and dim overlapping halos as the graph grows so clusters stay distinct.
    this.halos.points.visible = this.embers.points.visible = dark;
    const warm = new THREE.Color(1, 0.7, 0.35);
    for (let i = 0; i < n; i++) {
      this.halos.colour.setXYZ(
        i,
        cols[3 * i] * 0.86 + warm.r * 0.14,
        cols[3 * i + 1] * 0.86 + warm.g * 0.14,
        cols[3 * i + 2] * 0.86 + warm.b * 0.14,
      );
    }
    this.halos.colour.needsUpdate = true;
    const hl = this.halos.level.array as Float32Array;
    const lv = this.level.array as Float32Array;
    const haloGain = 0.055 + 0.075 * this.few;
    for (let i = 0; i < n; i++) {
      // Focused lanterns still light up warmly even when background halos are dimmed for a large graph.
      hl[i] = lv[i] > 1.5 ? Math.max(lv[i] * haloGain, 0.16) : lv[i] * haloGain;
    }
    this.halos.level.needsUpdate = true;
    const ec = this.embers.colour.array as Float32Array;
    for (let i = 0; i < ec.length; i += 3) ec.set([warm.r, warm.g * 0.8, warm.b * 0.5], i);
    this.embers.colour.needsUpdate = true;
    for (const cl of [this.halos, this.embers]) cl.material.uniforms.uTwinkle.value = this.state.reducedMotion ? 0 : 1;

    const tm = this.threads.material as THREE.LineBasicMaterial;
    tm.color.copy(dark ? warm.clone().multiplyScalar(0.6) : colour(t.link));
    tm.opacity = t.linkAlpha * 0.5;
    this.threads.visible = this.quality === "ultra"; // all threads only on Ultra: they cross the sky vertically
    const fp = focusPairs(data.pairs, this.state);
    const hp = new Float32Array(fp.length * 3);
    fp.forEach((i, k) => hp.set(this.pos.subarray(3 * i, 3 * i + 3), 3 * k));
    this.hot.geometry.dispose();
    this.hot.geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(hp, 3));
    const hm = this.hot.material as THREE.LineBasicMaterial;
    hm.color.copy(dark ? warm : colour(t.accent));
    hm.opacity = 0.9;
  }

  protected tick(dt: number) {
    if (this.state.reducedMotion) return;
    this.time += dt;
    (this.lanterns.material as THREE.ShaderMaterial).uniforms.uTime.value = this.time;
    for (const cl of [this.halos, this.embers]) cl.material.uniforms.uTime.value = this.time;
    // Embers rise and wrap round (dark mode only).
    if (!this.embers.points.visible) return;
    const p = this.embers.points.geometry.getAttribute("position") as THREE.BufferAttribute;
    const arr = p.array as Float32Array;
    const h = this.top * 1.4;
    for (let i = 1; i < arr.length; i += 3) arr[i] = (arr[i] + dt * (2 + (i % 7))) % h;
    p.needsUpdate = true;
  }
}
