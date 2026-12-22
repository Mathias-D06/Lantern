// Topographic archipelago (shortlist #6): the shared 2D layout becomes a relief map. Note density (weighted by
// links_in) is splatted onto a grid and blurred into terrain; contour lines by fwidth in the fragment shader, major
// lines every fifth; sea below a threshold; notes as pins on the surface; arcs over the water round the note in
// focus. Static (idle sleep after 2 s); best in light mode, as a paper atlas.
import * as THREE from "three";
import { ThreeStyle, focusLevels, focusPairs } from "../three-style";
import { colour, nodeColours } from "../tokens";

const VERT = /* glsl */ `
  varying float vH;
  varying vec3 vNormal;
  varying vec2 vUv;
  void main() {
    vH = position.y;
    vNormal = normal; // world space: the light stays put while the camera turns
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const FRAG = /* glsl */ `
  uniform float uPeak;
  uniform float uSea;
  uniform vec3 uBg;
  uniform vec3 uDeep;
  uniform vec3 uShallow;
  uniform vec3 uLow;
  uniform vec3 uHigh;
  uniform vec3 uInk;
  uniform float uBands;
  varying float vH;
  varying vec3 vNormal;
  varying vec2 vUv;
  void main() {
    float h = vH / uPeak;
    vec3 land = mix(uLow, uHigh, smoothstep(uSea, 1.0, h));
    vec3 sea = mix(uDeep, uShallow, smoothstep(0.0, uSea, h));
    vec3 c = h < uSea ? sea : land;
    float shade = 0.78 + 0.22 * clamp(dot(normalize(vNormal), normalize(vec3(-0.4, 1.0, 0.3))), 0.0, 1.0);
    c *= h < uSea ? 1.0 : shade;
    float x = h * uBands;
    float w = fwidth(x);
    float minor = 1.0 - smoothstep(0.0, w * 1.2, min(fract(x), 1.0 - fract(x)));
    float y = x / 5.0;
    float major = 1.0 - smoothstep(0.0, fwidth(y) * 1.6, min(fract(y), 1.0 - fract(y)));
    float coast = 1.0 - smoothstep(0.0, fwidth(h) * 1.5, abs(h - uSea));
    float lineA = max(max(minor * 0.35, major * 0.7), coast * 0.9) * step(uSea - 0.02, h);
    vec3 col = mix(c, uInk, lineA);
    // Feather the outer sea border into the background so the map never cuts off as a hard slab.
    float edge = max(abs(vUv.x - 0.5), abs(vUv.y - 0.5)) * 2.0;
    float fade = smoothstep(0.78, 1.0, edge);
    gl_FragColor = vec4(mix(col, uBg, fade), 1.0);
  }
`;

export class TopographicStyle extends ThreeStyle {
  readonly animated = false;
  private terrain!: THREE.Mesh;
  private pins!: THREE.InstancedMesh;
  private hot!: THREE.LineSegments;
  private extent = 100;
  private peak = 30;
  private flat: Float32Array = new Float32Array(0);
  private level = new Float32Array(0);
  /** Grid cells per side; follows the quality preset. */
  private G = 0;
  /** The highest density with every note shown, so the land keeps its scale while the timeline runs. */
  private max = 0;
  private raised = -1;

  protected async build() {
    const n = this.ctx.data.nodes.length;
    const box = new THREE.Box3().setFromArray(await this.ctx.layout(2));
    const c = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    // Layout y becomes world -z, so the map isn't mirrored.
    this.flat = (await this.ctx.layout(2)).map((v, k) => (k % 3 === 0 ? v - c.x : k % 3 === 1 ? c.y - v : 0));
    this.extent = Math.max(size.x, size.y) * 0.62 + 20;
    this.peak = this.extent * 0.16;
    this.level = new Float32Array(n);
    this.pos = new Float32Array(n * 3);
    this.terrain = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uPeak: { value: this.peak }, uSea: { value: 0.14 }, uBands: { value: 18 },
        uBg: { value: new THREE.Color() },
        uDeep: { value: new THREE.Color() }, uShallow: { value: new THREE.Color() },
        uLow: { value: new THREE.Color() }, uHigh: { value: new THREE.Color() }, uInk: { value: new THREE.Color() },
      },
    }));
    this.pins = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 6), new THREE.MeshBasicMaterial(), n);
    this.pins.frustumCulled = false;
    this.hot = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ transparent: true }));
    this.nodeSpace.add(this.terrain, this.pins, this.hot);
    this.focusDistance = 50;
    this.makeGrid();
  }

  /** A flat grid at the preset's resolution; raise() then lifts it. */
  protected nodeRadius(i: number) {
    return (1.6 + 0.7 * Math.sqrt(this.ctx.data.nodes[i].links_in)) * THREE.MathUtils.clamp(this.extent / 130, 0.55, 1);
  }

  private makeGrid() {
    const G = { low: 128, medium: 192, high: 256, ultra: 320 }[this.quality];
    if (G === this.G) return;
    this.G = G;
    const geo = new THREE.PlaneGeometry(this.extent * 2, this.extent * 2, G - 1, G - 1);
    geo.rotateX(-Math.PI / 2); // rows now run from -z to +z
    this.terrain.geometry.dispose();
    this.terrain.geometry = geo;
    this.max = 0;
    this.raised = -1;
    this.raise(this.ctx.data.nodes.length);
  }

  /** Land where the first `count` notes are: their weights splatted onto the grid, then a separable Gaussian blur. */
  private raise(count: number) {
    if (count === this.raised) return;
    this.raised = count;
    const { G, extent } = this;
    const { nodes } = this.ctx.data;
    const at = (v: number) => THREE.MathUtils.clamp(((v + extent) / (2 * extent)) * (G - 1), 0, G - 1);
    const grid = new Float32Array(G * G);
    for (let i = 0; i < count; i++) {
      grid[Math.round(at(this.flat[3 * i + 1])) * G + Math.round(at(this.flat[3 * i]))] += 1 + 0.5 * Math.sqrt(nodes[i].links_in);
    }
    // Hills as wide as the map is large; a small graph's notes need wider ones to join into an island.
    const sigma = (0.02 * extent + 7 * Math.exp(-nodes.length / 150)) * (G / (2 * extent));
    const R = Math.ceil(sigma * 3);
    const k = Array.from({ length: 2 * R + 1 }, (_, j) => Math.exp(-((j - R) ** 2) / (2 * sigma * sigma)));
    const tmp = new Float32Array(G * G);
    for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
      let s = 0;
      for (let j = Math.max(-R, -x); j <= Math.min(R, G - 1 - x); j++) s += grid[y * G + x + j] * k[j + R];
      tmp[y * G + x] = s;
    }
    let top = 1e-6;
    for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
      let s = 0;
      for (let j = Math.max(-R, -y); j <= Math.min(R, G - 1 - y); j++) s += tmp[(y + j) * G + x] * k[j + R];
      grid[y * G + x] = s;
      top = Math.max(top, s);
    }
    if (!this.max) this.max = top;
    const p = this.terrain.geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let v = 0; v < G * G; v++) {
      grid[v] = this.peak * Math.pow(grid[v] / this.max, 0.6);
      p.setY(v, grid[v]);
    }
    p.needsUpdate = true;
    this.terrain.geometry.computeVertexNormals();
    // The surface under a pin, between the four grid points round it.
    const height = (x: number, z: number) => {
      const [gx, gz] = [at(x), at(z)];
      const [x0, z0] = [Math.min(G - 2, Math.floor(gx)), Math.min(G - 2, Math.floor(gz))];
      const { lerp } = THREE.MathUtils;
      const row = (r: number) => lerp(grid[r * G + x0], grid[r * G + x0 + 1], gx - x0);
      return lerp(row(z0), row(z0 + 1), gz - z0);
    };
    const m = new THREE.Matrix4();
    for (let i = 0; i < nodes.length; i++) {
      const [x, z] = [this.flat[3 * i], this.flat[3 * i + 1]];
      const r = this.nodeRadius(i);
      this.pos.set([x, height(x, z) + r * 0.6, z], 3 * i);
      this.pins.setMatrixAt(i, m.makeScale(r, r, r).setPosition(this.pos[3 * i], this.pos[3 * i + 1], this.pos[3 * i + 2]));
    }
    this.pins.instanceMatrix.needsUpdate = true;
  }

  protected cut(nodes: number) {
    this.pins.count = nodes;
    this.raise(nodes);
  }

  protected qualityChanged() {
    if (this.terrain) this.makeGrid();
  }

  protected cameraHome() {
    return { position: new THREE.Vector3(0, 0.67, 0.74).setLength(this.fit(this.extent * 0.8, this.extent * 0.72)), target: new THREE.Vector3(0, 0, 0) };
  }

  protected paint() {
    if (!this.terrain) return;
    const t = this.ctx.tokens;
    const { data } = this.ctx;
    const nodes = data.nodes;
    const dark = this.state.mode === "dark";
    const u = (this.terrain.material as THREE.ShaderMaterial).uniforms;
    const bg = colour(t.bg);
    const accent = colour(t.accent);
    u.uBg.value.copy(bg);
    if (dark) {
      // Bathymetric relief: dark water, slate land, muted ridges.
      u.uDeep.value.copy(bg).multiplyScalar(0.7);
      u.uShallow.value.copy(bg).lerp(accent, 0.18);
      u.uLow.value.copy(colour(t.surface));
      u.uHigh.value.copy(colour(t.muted)).multiplyScalar(0.7);
      u.uInk.value.copy(colour(t.muted));
    } else {
      // Paper atlas: pale sea, white land, slate ink.
      u.uDeep.value.copy(accent).lerp(new THREE.Color(1, 1, 1), 0.72);
      u.uShallow.value.copy(accent).lerp(new THREE.Color(1, 1, 1), 0.88);
      u.uLow.value.copy(colour(t.surface));
      u.uHigh.value.copy(colour(t.surface2)).lerp(colour(t.muted), 0.25);
      u.uInk.value.copy(colour(t.muted));
    }
    const cols = nodeColours(t, data, this.state.colourMode === "group");
    focusLevels(nodes.length, this.state, this.level);
    const sel = colour(t.selected);
    const land = u.uLow.value as THREE.Color;
    const c = new THREE.Color();
    for (let i = 0; i < nodes.length; i++) {
      c.setRGB(cols[3 * i], cols[3 * i + 1], cols[3 * i + 2]);
      if (i === this.state.selected || i === this.state.hover) c.copy(sel);
      else if (this.level[i] < 1) c.lerp(land, 0.7);
      this.pins.setColorAt(i, c);
    }
    this.pins.instanceColor!.needsUpdate = true;
    // Arcs over the map from the note in focus to its links.
    const fp = focusPairs(data.pairs, this.state);
    const pts: number[] = [];
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const v = new THREE.Vector3();
    for (let k = 0; k < fp.length; k += 2) {
      a.fromArray(this.pos, 3 * fp[k]);
      b.fromArray(this.pos, 3 * fp[k + 1]);
      const lift = 4 + a.distanceTo(b) * 0.25;
      let prev = a.clone();
      for (let s = 1; s <= 12; s++) {
        const q = s / 12;
        v.lerpVectors(a, b, q);
        v.y += Math.sin(q * Math.PI) * lift;
        pts.push(prev.x, prev.y, prev.z, v.x, v.y, v.z);
        prev = v.clone();
      }
    }
    this.hot.geometry.dispose();
    this.hot.geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    const hm = this.hot.material as THREE.LineBasicMaterial;
    hm.color.copy(dark ? accent : colour(t.fg));
    hm.opacity = 0.85;
  }
}
