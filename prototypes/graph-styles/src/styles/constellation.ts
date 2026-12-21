// Constellation (shortlist #5): a flat star chart. Stars sized by links_in; each cluster drawn as its minimum
// spanning tree over its own links (the MST idea from constellation-journal, MIT; no code copied); other links show
// only around the note in focus; a faint graticule; twinkle unless motion is reduced. Works in dark and light.
import * as THREE from "three";
import { POINT_FRAG, ThreeStyle, centreOf, focusLevels, focusPairs } from "../common/three-style";
import { colour, nodeColours } from "../common/tokens";

const VERT = /* glsl */ `
  attribute vec3 aColour;
  attribute float aSize;
  attribute float aLevel;
  attribute float aPhase;
  uniform float uTime;
  uniform float uTwinkle;
  uniform float uPixel;
  varying vec3 vColour;
  varying float vAlpha;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float zoom = clamp(400.0 / -mv.z, 0.6, 3.0);
    gl_PointSize = clamp(aSize * zoom * mix(0.9, 1.35, step(1.5, aLevel)) * uPixel, 2.0, 40.0);
    float tw = 1.0 - uTwinkle * 0.25 * (0.5 + 0.5 * sin(uTime * 1.7 + aPhase));
    vColour = aColour;
    vAlpha = clamp(aLevel, 0.15, 1.0) * tw;
  }
`;

export class ConstellationStyle extends ThreeStyle {
  readonly id = "constellation";
  readonly name = "Constellation";
  readonly darkOnly = false;
  readonly animated = true; // twinkle; still under reduced motion
  private stars!: THREE.Points;
  private tree!: THREE.LineSegments;
  private hot!: THREE.LineSegments;
  private grid!: THREE.LineSegments;
  private level = new Float32Array(0);
  private extent = 100;

  protected async build() {
    const { data } = this.ctx;
    const n = data.graph.nodes.length;
    this.pos = await this.ctx.layout(2);
    const box = new THREE.Box3().setFromArray(this.pos);
    this.extent = Math.max(50, box.getSize(new THREE.Vector3()).length() / 2);

    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute("aColour", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute("aSize", new THREE.BufferAttribute(Float32Array.from(data.graph.nodes, (d) => 5 + 3 * Math.sqrt(d.links_in)), 1));
    this.level = new Float32Array(n).fill(1);
    g.setAttribute("aLevel", new THREE.BufferAttribute(this.level, 1));
    g.setAttribute("aPhase", new THREE.BufferAttribute(Float32Array.from({ length: n }, (_, i) => (i * 2.399) % 6.283), 1));
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: POINT_FRAG,
      uniforms: { uTime: { value: 0 }, uTwinkle: { value: 1 }, uPixel: { value: 1 }, uSoft: { value: 1 } },
      transparent: true,
      depthWrite: false,
    });
    this.stars = new THREE.Points(g, mat);
    this.stars.renderOrder = 2;

    // Minimum spanning forest per cluster over that cluster's links, by length (Kruskal).
    const edges: [number, number, number][] = [];
    const cl = data.graph.nodes.map((d) => d.cluster);
    for (let k = 0; k < data.pairs.length; k += 2) {
      const a = data.pairs[k];
      const b = data.pairs[k + 1];
      if (cl[a] !== cl[b]) continue;
      edges.push([Math.hypot(this.pos[3 * a] - this.pos[3 * b], this.pos[3 * a + 1] - this.pos[3 * b + 1]), a, b]);
    }
    edges.sort((x, y) => x[0] - y[0]);
    const parent = Int32Array.from({ length: n }, (_, i) => i);
    const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
    const treePos: number[] = [];
    for (const [, a, b] of edges) {
      const ra = find(a);
      const rb = find(b);
      if (ra === rb) continue;
      parent[ra] = rb;
      treePos.push(...this.pos.subarray(3 * a, 3 * a + 3), ...this.pos.subarray(3 * b, 3 * b + 3));
    }
    this.tree = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(treePos, 3)),
      new THREE.LineBasicMaterial({ transparent: true, depthWrite: false }),
    );
    this.hot = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ transparent: true, depthWrite: false }));
    this.hot.renderOrder = 1;

    // Graticule: rings and spokes round the chart's centre.
    const c = box.getCenter(new THREE.Vector3());
    const gp: number[] = [];
    for (let r = 1; r <= 5; r++) {
      const R = (this.extent * r) / 5;
      for (let s = 0; s < 96; s++) {
        const a0 = (s / 96) * Math.PI * 2;
        const a1 = ((s + 1) / 96) * Math.PI * 2;
        gp.push(c.x + R * Math.cos(a0), c.y + R * Math.sin(a0), -1, c.x + R * Math.cos(a1), c.y + R * Math.sin(a1), -1);
      }
    }
    for (let s = 0; s < 12; s++) {
      const a = (s / 12) * Math.PI * 2;
      gp.push(c.x, c.y, -1, c.x + this.extent * Math.cos(a), c.y + this.extent * Math.sin(a), -1);
    }
    this.grid = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(gp, 3)),
      new THREE.LineBasicMaterial({ transparent: true, depthWrite: false }),
    );
    this.nodeSpace.add(this.grid, this.tree, this.hot, this.stars);

    // A star chart: pan and zoom, no tumbling.
    this.controls.enableRotate = false;
    this.controls.screenSpacePanning = true;
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    this.focusDistance = this.extent * 0.6;
  }

  protected cameraHome() {
    const box = new THREE.Box3().setFromArray(this.pos);
    const c = box.getCenter(new THREE.Vector3());
    return { position: new THREE.Vector3(c.x, c.y, this.extent * 2.1), target: c };
  }

  /** The bench's orbit for a flat chart: a slow circular pan, never edge-on. */
  orbit(phase: number) {
    const a = phase * Math.PI * 2;
    const ox = Math.cos(a) * this.extent * 0.3;
    const oy = Math.sin(a) * this.extent * 0.3;
    this.camera.position.set(this.home.position.x + ox, this.home.position.y + oy, this.home.position.z);
    this.controls.target.set(this.home.target.x + ox, this.home.target.y + oy, this.home.target.z);
  }

  protected paint() {
    if (!this.stars) return;
    const t = this.ctx.tokens;
    const { data } = this.ctx;
    const dark = this.state.mode === "dark";
    const n = data.graph.nodes.length;
    const cols = nodeColours(t, data.graph.nodes.map((d) => d.cluster), data.graph.nodes.map((d) => data.groupIndex.get(d.group) ?? 0),
      this.state.colourMode === "group");
    const sel = colour(t.selected);
    for (const i of [this.state.selected, this.state.hover]) if (i !== null) cols.set([sel.r, sel.g, sel.b], 3 * i);
    const g = this.stars.geometry;
    (g.getAttribute("aColour") as THREE.BufferAttribute).copyArray(cols).needsUpdate = true;
    focusLevels(n, this.state, this.level);
    (g.getAttribute("aLevel") as THREE.BufferAttribute).needsUpdate = true;
    const m = this.stars.material as THREE.ShaderMaterial;
    m.blending = dark ? THREE.AdditiveBlending : THREE.NormalBlending;
    m.uniforms.uSoft.value = dark ? 1 : 0;
    m.uniforms.uTwinkle.value = this.state.reducedMotion ? 0 : 1;

    const lineCol = colour(t.link);
    const tm = this.tree.material as THREE.LineBasicMaterial;
    tm.color.copy(lineCol);
    tm.opacity = Math.min(1, t.linkAlpha * (this.state.focus.size ? 0.4 : 0.8));
    const gm = this.grid.material as THREE.LineBasicMaterial;
    gm.color.copy(lineCol);
    gm.opacity = t.linkAlpha * 0.35;

    const fp = focusPairs(data.pairs, centreOf(this.state));
    const hp = new Float32Array(fp.length * 3);
    fp.forEach((i, k) => hp.set(this.pos.subarray(3 * i, 3 * i + 3), 3 * k));
    this.hot.geometry.dispose();
    this.hot.geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(hp, 3));
    const hm = this.hot.material as THREE.LineBasicMaterial;
    hm.color.copy(colour(t.accent));
    hm.opacity = 0.9;
  }

  protected qualityChanged() {
    if (this.stars) (this.stars.material as THREE.ShaderMaterial).uniforms.uPixel.value = this.renderer.getPixelRatio();
  }

  protected tick(_dt: number, t: number) {
    (this.stars.material as THREE.ShaderMaterial).uniforms.uTime.value = this.state.reducedMotion ? 0 : t;
  }
}
