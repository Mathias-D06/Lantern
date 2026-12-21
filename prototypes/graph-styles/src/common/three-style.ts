// What every style shares: one renderer and canvas, an orbit camera, an EffectComposer with optional bloom,
// picking and projection on undistorted node positions, fly-to, the bench's scripted orbit, stats and disposal.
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
} as const;

const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);

export abstract class ThreeStyle implements StyleAdapter {
  abstract readonly id: string;
  abstract readonly name: string;
  abstract readonly darkOnly: boolean;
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
  /** Everything a build makes goes under root, so setData can clear it. */
  protected root = new THREE.Group();
  /** Bloom strength at quality "high" (0 = this style never blooms); dark mode only. */
  protected bloomStrength = 0;
  protected focusDistance = 60;

  private fly: { from: THREE.Vector3; to: THREE.Vector3; fromT: THREE.Vector3; toT: THREE.Vector3; t0: number; ms: number } | null = null;
  protected home = { position: new THREE.Vector3(0, 0, 300), target: new THREE.Vector3() };
  private damping = false;
  private size = { w: 1, h: 1, dpr: 1 };
  private v = new THREE.Vector3();

  async mount(container: HTMLElement, ctx: StyleContext) {
    this.ctx = ctx;
    this.state = ctx.state;
    this.quality = ctx.quality;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.info.autoReset = false; // a composer frame is several renders; stats count them all
    this.renderer.domElement.setAttribute("aria-hidden", "true");
    container.appendChild(this.renderer.domElement);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.zoomToCursor = true;
    this.controls.addEventListener("start", () => {
      this.fly = null;
    });
    this.scene.add(this.root);
    this.root.add(this.nodeSpace);
    this.composer = new EffectComposer(this.renderer);
    await this.build();
    this.setTokens(ctx.tokens);
    this.goHome();
    this.setQuality(ctx.quality);
  }

  async setData(ctx: StyleContext) {
    this.clear(this.root);
    this.nodeSpace.rotation.set(0, 0, 0);
    this.nodeSpace.position.set(0, 0, 0);
    this.root.add(this.nodeSpace);
    this.ctx = ctx;
    this.state = ctx.state;
    await this.build();
    this.setTokens(ctx.tokens);
    this.goHome();
    this.setQuality(this.quality);
  }

  /** Make the scene for ctx.data into root / nodeSpace and fill pos. */
  protected abstract build(): Promise<void>;
  /** Re-colour from ctx.tokens and state. */
  protected abstract paint(): void;
  /** Per-frame animation; t in seconds. Skip motion when state.reducedMotion. */
  protected tick(_dt: number, _t: number) {}
  /** Where the camera starts; default frames the node positions. */
  protected cameraHome(): { position: THREE.Vector3; target: THREE.Vector3 } {
    const box = new THREE.Box3().setFromArray(this.pos.length ? this.pos : [0, 0, 0]);
    const c = box.getCenter(new THREE.Vector3());
    const r = Math.max(10, box.getSize(new THREE.Vector3()).length() / 2);
    return { position: c.clone().add(new THREE.Vector3(0, r * 0.25, r * 1.6)), target: c };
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
    this.paint();
    if (modeChanged) this.rebuildPasses(); // bloom is dark-only: over a light background it whites the frame out
  }

  setTokens(tokens: Tokens) {
    this.ctx.tokens = tokens;
    this.scene.background = colour(tokens.bg);
    this.paint();
    this.rebuildPasses();
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.resize(this.size.w, this.size.h, this.size.dpr);
    this.qualityChanged();
    this.rebuildPasses();
  }

  private isDark() {
    return this.darkOnly || this.state.mode === "dark";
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
    if (strength > 0 && this.isDark()) {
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

  /** Nearest node within 14 px of the point, by its undistorted position. */
  pick(x: number, y: number): number | null {
    let best: number | null = null;
    let bestD = 14 * 14;
    const n = this.pos.length / 3;
    const halfW = this.size.w * 0.5;
    const halfH = this.size.h * 0.5;
    const v = this.v;
    this.nodeSpace.updateWorldMatrix(true, false);
    const mw = this.nodeSpace.matrixWorld;
    for (let i = 0; i < n; i++) {
      v.set(this.pos[3 * i], this.pos[3 * i + 1], this.pos[3 * i + 2]).applyMatrix4(mw).project(this.camera);
      if (v.z > 1 || v.z < -1) continue;
      const dx = (v.x + 1) * halfW - x;
      const dy = (1 - v.y) * halfH - y;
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
    v.applyMatrix4(this.nodeSpace.matrixWorld).project(this.camera);
    if (v.z > 1 || v.z < -1) return null;
    return { x: ((v.x + 1) / 2) * this.size.w, y: ((1 - v.y) / 2) * this.size.h };
  }

  protected worldPos(i: number) {
    return new THREE.Vector3(this.pos[3 * i], this.pos[3 * i + 1], this.pos[3 * i + 2]).applyMatrix4(
      this.nodeSpace.matrixWorld,
    );
  }

  flyTo(i: number, ms: number) {
    const toT = this.worldPos(i);
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    const to = toT.clone().add(dir.multiplyScalar(this.focusDistance));
    if (ms <= 0) {
      this.camera.position.copy(to);
      this.controls.target.copy(toT);
      this.fly = null;
      return;
    }
    this.fly = { from: this.camera.position.clone(), to, fromT: this.controls.target.clone(), toT, t0: performance.now(), ms };
  }

  protected goHome() {
    this.home = this.cameraHome();
    this.camera.position.copy(this.home.position);
    this.controls.target.copy(this.home.target);
    const far = this.home.position.distanceTo(this.home.target) * 20;
    this.camera.far = Math.max(2000, far);
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  orbit(phase: number) {
    const { position, target } = this.home;
    const off = position.clone().sub(target);
    off.applyAxisAngle(new THREE.Vector3(0, 1, 0), phase * Math.PI * 2);
    this.fly = null;
    this.camera.position.copy(target).add(off);
    this.controls.target.copy(target);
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
    this.controls.dispose();
    this.clear(this.scene);
    for (const p of this.composer.passes) p.dispose?.();
    this.composer.dispose();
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

/** The focused node's links, as index pairs (for highlighted link lines). */
export function focusPairs(pairs: Uint32Array, centre: number | null): number[] {
  if (centre === null) return [];
  const out: number[] = [];
  for (let k = 0; k < pairs.length; k += 2) {
    if (pairs[k] === centre || pairs[k + 1] === centre) out.push(pairs[k], pairs[k + 1]);
  }
  return out;
}

/** The node the view centres on: hover first, then the selection. */
export const centreOf = (s: ViewState) => s.hover ?? s.selected;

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
