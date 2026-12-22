// What every style shares: one renderer and canvas, an orbit camera, an EffectComposer with optional bloom,
// picking and projection from the node positions, camera moves, stats and disposal.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import type { Pass } from "three/addons/postprocessing/Pass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { colour } from "./tokens";
import type { Quality, StyleAdapter, StyleContext, StyleStats, Tokens, ViewState } from "./types";

export const QUALITY = {
  low: { dpr: 1, bloom: 0, amount: 0.25 },
  medium: { dpr: 1.25, bloom: 0.7, amount: 0.5 },
  high: { dpr: 1.5, bloom: 1, amount: 1 },
  ultra: { dpr: 2, bloom: 1.25, amount: 2 },
  extreme: { dpr: 2, bloom: 1.25, amount: 2 }, // until its style moves to stage.ts
} as const;

const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);

export abstract class ThreeStyle implements StyleAdapter {
  abstract readonly animated: boolean;

  protected renderer!: THREE.WebGLRenderer;
  protected scene = new THREE.Scene();
  protected camera = new THREE.PerspectiveCamera(50, 1, 0.5, 50000);
  protected controls!: OrbitControls;
  protected composer!: EffectComposer;
  protected bloom: UnrealBloomPass | null = null;
  protected ctx!: StyleContext;
  protected state!: ViewState;
  protected quality: Quality = "high";
  /** Node positions, in nodeSpace's local frame: what picking, labels and fly-to use. */
  protected pos: Float32Array = new Float32Array(0);
  protected nodeSpace: THREE.Object3D = new THREE.Group();
  /** Everything a build makes goes under root. */
  protected root = new THREE.Group();
  /** Bloom strength at quality "high" (0 = this style never blooms); dark mode only. */
  protected bloomStrength = 0;
  protected focusDistance = 60;

  private fly: { from: THREE.Vector3; to: THREE.Vector3; fromT: THREE.Vector3; toT: THREE.Vector3; t0: number; ms: number } | null = null;
  protected home = { position: new THREE.Vector3(0, 0, 300), target: new THREE.Vector3() };
  private damping = false;
  private gone = false;
  protected size = { w: 1, h: 1, dpr: 1 };
  private v = new THREE.Vector3();
  private at = { x: 0, y: 0 };

  async mount(container: HTMLElement, ctx: StyleContext) {
    this.ctx = ctx;
    this.state = ctx.state;
    this.quality = ctx.quality;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.info.autoReset = false; // a composer frame is several renders; stats count them all
    this.renderer.domElement.setAttribute("aria-hidden", "true");
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.zoomToCursor = true;
    this.controls.addEventListener("start", () => {
      this.fly = null;
    });
    this.scene.add(this.root);
    this.root.add(this.nodeSpace);
    this.composer = new EffectComposer(this.renderer);
    await this.build();
    container.appendChild(this.renderer.domElement); // only now: a style switched away from while building never shows
    this.resize(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight), devicePixelRatio);
    this.setTokens(ctx.tokens);
    this.goHome(0);
    this.setQuality(ctx.quality);
  }

  /** Make the scene for ctx.data into root / nodeSpace and fill pos. */
  protected abstract build(): Promise<void>;
  /** Re-colour from ctx.tokens and state. */
  protected abstract paint(): void;
  /** Draw only the first `nodes` nodes and `links` links (the timeline): both lists run oldest first. */
  protected abstract cut(nodes: number, links: number): void;
  /** Per-frame animation; t in seconds. Skip motion when state.reducedMotion. */
  protected tick(_dt: number, _t: number) {}
  /** Where the camera starts; default frames the node positions. */
  protected cameraHome(): { position: THREE.Vector3; target: THREE.Vector3 } {
    const c = new THREE.Box3().setFromArray(this.pos).getCenter(new THREE.Vector3());
    let r = 25; // a graph of one to three notes still gets some room round it
    for (let i = 0; i < this.pos.length; i += 3) r = Math.max(r, c.distanceTo(this.v.fromArray(this.pos, i)));
    return { position: c.clone().add(new THREE.Vector3(0, 0.16, 1).setLength(this.fit(r, r))), target: c };
  }
  /** How far back the camera must be to see a box of these half sizes. */
  protected fit(halfWidth: number, halfHeight: number) {
    const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    return Math.max(halfHeight / t, halfWidth / (t * this.camera.aspect)) * 1.08;
  }
  /** The nearest place along `dir` from `target` that sees every point (x, y, z triples) with its padding, at the window's shape. */
  protected frame(dir: THREE.Vector3, target: THREE.Vector3, points: ArrayLike<number>, pad: (i: number) => number, room = 25) {
    const back = dir.clone().normalize();
    const right = new THREE.Vector3(0, 1, 0).cross(back).normalize();
    const up = back.clone().cross(right);
    const tv = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / 1.14; // a margin round the edge
    const th = tv * Math.max(0.1, this.camera.aspect);
    const [padV, padH] = [Math.hypot(1, tv) / tv, Math.hypot(1, th) / th];
    let dist = room * Math.max(padV, padH); // one to three notes still get some room round them
    const v = new THREE.Vector3();
    for (let i = 0; 3 * i < points.length; i++) {
      v.fromArray(points, 3 * i).sub(target);
      const z = v.dot(back);
      dist = Math.max(dist, z + Math.abs(v.dot(right)) / th + pad(i) * padH, z + Math.abs(v.dot(up)) / tv + pad(i) * padV);
    }
    return { position: target.clone().addScaledVector(back, dist), target };
  }
  /** For notes that circle the centre: sees the whole ring of this radius, wherever they are on it. */
  protected frameRing(dir: THREE.Vector3, radius: number, pad: number) {
    const ring = Array.from({ length: 32 }, (_, k) => [radius * Math.cos((k * Math.PI) / 16), 0, radius * Math.sin((k * Math.PI) / 16)]).flat();
    return this.frame(dir, new THREE.Vector3(), ring, () => pad);
  }
  /** Passes between the scene render and bloom (the black hole's lens). */
  protected extraPasses(): Pass[] {
    return [];
  }
  /** Quality-dependent amounts (particle counts); called after setQuality. */
  protected qualityChanged() {}

  protected amount() {
    return QUALITY[this.quality].amount;
  }

  setState(state: ViewState) {
    const modeChanged = this.state?.mode !== state.mode;
    this.state = state;
    this.controls.enableDamping = !state.reducedMotion;
    this.recut();
    this.paint();
    if (modeChanged) this.rebuildPasses(); // bloom is dark-only: over a light background it whites the frame out
  }

  setTokens(tokens: Tokens) {
    this.ctx.tokens = tokens;
    this.scene.background = colour(tokens.bg);
    this.recut();
    this.paint();
    this.rebuildPasses();
  }

  private recut() {
    this.cut(this.state.shownNodes, this.state.shownLinks);
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.resize(this.size.w, this.size.h, this.size.dpr);
    this.qualityChanged();
    this.recut();
    this.paint();
    this.rebuildPasses();
  }

  private rebuildPasses() {
    if (!this.composer) return;
    const kept = new Set<Pass>([...this.extraPasses(), ...(this.bloom ? [this.bloom] : [])]); // reused, not disposed
    for (const p of [...this.composer.passes]) {
      this.composer.removePass(p);
      if (!kept.has(p)) p.dispose?.();
    }
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    for (const p of this.extraPasses()) this.composer.addPass(p);
    const strength = this.bloomStrength * QUALITY[this.quality].bloom;
    if (strength > 0 && this.state.mode === "dark") {
      this.bloom ??= new UnrealBloomPass(new THREE.Vector2(this.size.w, this.size.h), strength, 0.55, 0.12);
      this.bloom.strength = strength;
      this.composer.addPass(this.bloom);
    } else if (this.bloom) {
      this.bloom.dispose();
      this.bloom = null;
    }
    this.composer.addPass(new OutputPass());
  }

  update(dt: number, t: number) {
    if (this.fly) {
      const k = Math.min(1, (performance.now() - this.fly.t0) / Math.max(1, this.fly.ms));
      const e = ease(k);
      this.camera.position.lerpVectors(this.fly.from, this.fly.to, e);
      this.controls.target.lerpVectors(this.fly.fromT, this.fly.toT, e);
      if (k >= 1) this.fly = null;
    }
    this.damping = this.controls.update();
    this.tick(dt, t);
    this.renderer.info.reset();
    this.composer.render(dt);
  }

  resize(w: number, h: number, dpr: number) {
    this.size = { w, h, dpr };
    const ratio = Math.min(dpr, QUALITY[this.quality].dpr);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.root.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
      if (m?.uniforms?.uPixel) m.uniforms.uPixel.value = ratio;
    });
  }

  /** How big node i is drawn, in world units, so its name sits below it; points of light need none. */
  protected nodeRadius(_i: number) {
    return 0;
  }

  /** Where a lens pass moves a canvas point, so labels and clicks land on what's drawn; most styles have none. */
  protected bend(p: { x: number; y: number }) {
    return p;
  }

  /** Nearest shown node within 14 px of the point, where it's drawn. */
  pick(x: number, y: number): number | null {
    let best: number | null = null;
    let bestD = 14 * 14;
    const n = Math.min(this.pos.length / 3, this.state.shownNodes);
    const halfW = this.size.w * 0.5;
    const halfH = this.size.h * 0.5;
    const v = this.v;
    this.nodeSpace.updateWorldMatrix(true, false);
    const mw = this.nodeSpace.matrixWorld;
    for (let i = 0; i < n; i++) {
      v.set(this.pos[3 * i], this.pos[3 * i + 1], this.pos[3 * i + 2]).applyMatrix4(mw).project(this.camera);
      if (v.z > 1 || v.z < -1) continue;
      this.at.x = (v.x + 1) * halfW;
      this.at.y = (1 - v.y) * halfH;
      const p = this.bend(this.at);
      const dx = p.x - x;
      const dy = p.y - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  project(i: number) {
    const v = this.v.set(this.pos[3 * i], this.pos[3 * i + 1], this.pos[3 * i + 2]);
    v.applyMatrix4(this.nodeSpace.matrixWorld);
    const away = v.distanceTo(this.camera.position) * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    v.project(this.camera);
    if (v.z > 1 || v.z < -1) return null;
    const p = this.bend({ x: ((v.x + 1) / 2) * this.size.w, y: ((1 - v.y) / 2) * this.size.h });
    return { ...p, r: ((this.nodeRadius(i) / away) * this.size.h) / 2 };
  }

  protected worldPos(i: number) {
    return new THREE.Vector3(this.pos[3 * i], this.pos[3 * i + 1], this.pos[3 * i + 2]).applyMatrix4(
      this.nodeSpace.matrixWorld,
    );
  }

  flyTo(i: number, ms: number) {
    const target = this.worldPos(i);
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this.moveTo(target.clone().addScaledVector(dir, this.focusDistance), target, ms);
  }

  goHome(ms: number) {
    this.home = this.cameraHome();
    const d = this.home.position.distanceTo(this.home.target);
    this.camera.far = Math.max(2000, d * 20);
    this.camera.updateProjectionMatrix();
    this.controls.minDistance = 4;
    this.controls.maxDistance = d * 5;
    this.moveTo(this.home.position, this.home.target, ms);
  }

  zoomBy(factor: number, ms: number) {
    const { target, minDistance, maxDistance } = this.controls;
    const off = (this.fly?.to ?? this.camera.position).clone().sub(this.fly?.toT ?? target);
    off.setLength(THREE.MathUtils.clamp(off.length() * factor, minDistance, maxDistance));
    const to = (this.fly?.toT ?? target).clone();
    this.moveTo(to.clone().add(off), to, ms);
  }

  turn(dx: number, dy: number) {
    const target = this.controls.target.clone();
    const off = this.camera.position.clone().sub(target);
    if (!this.controls.enableRotate) {
      // A flat chart pans: a fraction of what's in view.
      const span = 2 * off.length() * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
      const shift = new THREE.Vector3(dx * span * this.camera.aspect, -dy * span, 0);
      return this.moveTo(this.camera.position.clone().add(shift), target.add(shift), 0);
    }
    const s = new THREE.Spherical().setFromVector3(off);
    s.theta += dx * Math.PI;
    s.phi = THREE.MathUtils.clamp(s.phi + dy * Math.PI, 0.05, Math.PI - 0.05);
    this.moveTo(target.clone().add(off.setFromSpherical(s)), target, 0);
  }

  private moveTo(position: THREE.Vector3, target: THREE.Vector3, ms: number) {
    this.fly = null;
    if (ms <= 0) {
      this.camera.position.copy(position);
      this.controls.target.copy(target);
      return void this.controls.update();
    }
    this.fly = {
      from: this.camera.position.clone(), to: position.clone(),
      fromT: this.controls.target.clone(), toT: target.clone(), t0: performance.now(), ms,
    };
  }

  moving() {
    return this.fly !== null || this.damping;
  }

  getStats(): StyleStats {
    const info = this.renderer.info;
    return {
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      points: info.render.points,
      lines: info.render.lines,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      programs: info.programs?.length ?? 0,
    };
  }

  canvas() {
    return this.renderer.domElement;
  }

  protected clear(obj: THREE.Object3D) {
    obj.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mat of mats) {
        for (const v of Object.values((mat as THREE.ShaderMaterial).uniforms ?? {})) {
          (v.value as THREE.Texture | undefined)?.isTexture && (v.value as THREE.Texture).dispose();
        }
        for (const v of Object.values(mat as unknown as Record<string, unknown>)) {
          if (v && typeof v === "object" && (v as THREE.Texture).isTexture) (v as THREE.Texture).dispose();
        }
        mat.dispose();
      }
    });
    obj.clear();
  }

  dispose() {
    if (!this.controls || this.gone) return; // the renderer never started, or this ran while it was being built
    this.gone = true;
    this.controls.dispose();
    this.clear(this.scene);
    for (const p of this.composer?.passes ?? []) p.dispose?.();
    this.composer?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}

/** Highlight factor per node: 1 = normal, >1 = in focus, <1 = dimmed because something else is in focus. */
export function focusLevels(n: number, state: ViewState, out: Float32Array = new Float32Array(n)) {
  const any = state.focus.size > 0;
  for (let i = 0; i < n; i++) out[i] = !any ? 1 : state.focus.has(i) ? 1.6 : 0.25;
  if (state.selected !== null) out[state.selected] = 2.2;
  if (state.hover !== null) out[state.hover] = Math.max(out[state.hover], 2);
  return out;
}

/** The node the view centres on: hover first, then the selection. */
export const centreOf = (s: ViewState) => s.hover ?? s.selected;

/** The shown links of the node in focus, as index pairs (for highlighted link lines). */
export function focusPairs(pairs: Uint32Array, s: ViewState): number[] {
  const centre = centreOf(s);
  const out: number[] = [];
  if (centre === null) return out;
  for (let k = 0; k < 2 * s.shownLinks; k += 2) {
    if (pairs[k] === centre || pairs[k + 1] === centre) out.push(pairs[k], pairs[k + 1]);
  }
  return out;
}

/** A soft round point sprite in a Points shader: colour, alpha falloff, size by attribute. */
export const POINT_FRAG = /* glsl */ `
  varying vec3 vColour;
  varying float vAlpha;
  uniform float uSoft;
  void main() {
    vec2 d = gl_PointCoord - 0.5;
    float r = length(d) * 2.0;
    if (r > 1.0) discard;
    float core = smoothstep(1.0, 0.0, r);
    float a = mix(1.0 - smoothstep(0.75, 1.0, r), max(pow(core, 1.6), 1.0 - smoothstep(0.2, 0.4, r)), uSoft);
    gl_FragColor = vec4(vColour, a * vAlpha);
  }
`;
