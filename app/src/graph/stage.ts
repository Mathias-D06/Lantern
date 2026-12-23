// One renderer for as long as styles draw in 3D, and what every style on it shares (docs/plans/phase-10.md): the
// film chain, the camera, the pages' physics, picking, the pointer's effects. A style adds a scene and its feel.
import * as THREE from "three/webgpu";
import { convertToTexture, float, int, mix, mrt, output, pass, rtt, smoothstep, uniform, vec2, vec3, vec4 } from "three/tsl";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import { fxaa } from "three/addons/tsl/display/FXAANode.js";
import { ao } from "three/addons/tsl/display/GTAONode.js";
import { motionBlur } from "three/addons/tsl/display/MotionBlur.js";
import { taau } from "three/addons/tsl/display/TAAUNode.js";
import { FEATURES, type Features } from "./features";
import { AT, camNow, camThen, filmic, finish, LEAN, LOOK, PageData, shafts, softFocus, standsStill, WAS, type N } from "./nodes";
import { World, type Bodies, type Feel } from "./physics";
import { Rig, Smooth, type View } from "./rig";
import type { Data, Quality, StyleAdapter, StyleContext, StyleStats, Tokens, ViewState } from "./types";

type V3 = [number, number, number];
const FOV = 40;
const LINK_S = 0.09; // a wave needs this long per link, and more for longer ones
const WAVE_SPEED = 260;
const BIRTH_S = 1.2;

/** The renderer itself. It outlives styles and presets and goes when the map does. */
export class Stage {
  readonly renderer: THREE.WebGPURenderer;
  readonly webgpu: boolean;
  onLost: (why: string) => void = () => {};
  /** The GPU's time for a frame in ms, smoothed; null where it can't be measured. */
  gpuMs: number | null = null;
  private timer: THREE.GPUTimer;
  private gone = false;

  static async start(): Promise<Stage> {
    const renderer = new THREE.WebGPURenderer({ antialias: false });
    await renderer.init(); // rejects when there is neither WebGPU nor WebGL2
    return new Stage(renderer);
  }

  private constructor(renderer: THREE.WebGPURenderer) {
    this.renderer = renderer;
    this.webgpu = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true;
    renderer.frameAutoUpdate = false; // else a second draw between two screen refreshes skips every effect
    renderer.toneMapping = THREE.NoToneMapping; // the film chain does its own
    renderer.info.autoReset = false;
    renderer.domElement.setAttribute("aria-hidden", "true");
    renderer.onDeviceLost = (info: { message?: string }) => {
      if (this.gone) return;
      (renderer as unknown as { _isDeviceLost: boolean })._isDeviceLost = true; // as three.js's own handler does
      this.onLost(info.message ?? "unknown reason");
    };
    this.timer = new THREE.GPUTimer(renderer);
  }

  size(w: number, h: number, ratio: number) {
    const r = this.renderer;
    const [cw, ch] = [Math.floor(w * ratio), Math.floor(h * ratio)];
    if (r.getPixelRatio() === ratio && r.domElement.width === cw && r.domElement.height === ch) return;
    r.setPixelRatio(ratio);
    r.setSize(w, h);
  }

  draw(dt: number, work: () => void) {
    if (this.gone) return;
    this.renderer.updateFrame(dt); // also collects the timers of earlier frames
    this.renderer.info.reset();
    this.timer.begin();
    work();
    void this.timer.end().then((t) => {
      if (t && Number.isFinite(t.delta)) this.gpuMs = this.gpuMs === null ? t.delta : this.gpuMs + (t.delta - this.gpuMs) * 0.08;
    }, () => {});
  }

  dispose() {
    this.gone = true;
    this.renderer.domElement.remove();
    void this.renderer.dispose();
  }
}

export abstract class StageStyle implements StyleAdapter {
  readonly staged = true;
  protected stage!: Stage;
  protected f!: Features;
  protected ctx!: StyleContext;
  protected data!: Data;
  protected state!: ViewState;
  protected night = true;
  protected scene = new THREE.Scene();
  protected camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 6000);
  protected rig = new Rig();
  protected world!: World;
  /** How wide a page is drawn, as a share of its height. */
  protected slim = 1;
  /** Each page's radius: what picking, collisions and names go by. */
  protected radius!: Float32Array;
  protected pages!: PageData;
  protected size = { w: 1, h: 1, dpr: 1 };
  protected time = 0;
  /** Shared numbers for shaders: seconds, frame count, and the pointer's breeze as a ray with a speed. */
  protected u = {
    time: uniform(0), frame: uniform(0), dt: uniform(1 / 60),
    breezeAt: uniform(new THREE.Vector3()), breezeTo: uniform(new THREE.Vector3(0, 0, 1)), breeze: uniform(new THREE.Vector3()),
  };
  /** Bloom, for what's brighter than white paper. */
  protected glow = { strength: 0.35, radius: 0.5, threshold: 1.6 };

  /** Where a sun low in the sky stands, for the shafts of light that Extreme draws. */
  protected beam: THREE.Vector3 | null = null;
  private beamAt = { sun: uniform(new THREE.Vector2()), seen: uniform(0) };

  /** Where surfaces meet it gets darker, up to this many units away; 0 for a scene where nothing touches. */
  protected contact = 0;
  /** What's sharp with nothing in focus: from and to this share of the camera's distance. */
  protected sharp: readonly [number, number] = [0.72, 1.5];

  /** How far the camera may back off, in home distances. */
  protected reach = 1.6;

  /** From this distance outwards the background gets sharper. */
  protected bokeh = 30;

  private focus = { near: uniform(10), far: uniform(1000), most: uniform(0.011) };
  private nearTo = new Smooth(10);
  private farTo = new Smooth(1000);
  /** How many pixels high the scene is drawn. */
  protected height = uniform(1080);
  private scenePass!: N;
  private pipeline!: THREE.RenderPipeline;
  private scaled: N[] = []; // passes drawn at a share of the canvas, with that share
  private trash: { dispose(): void }[] = [];
  private step_ = 0;
  /** Given up: whatever build() waited for, it stops there. */
  protected gone = false;
  private mounting = false;
  private drawn = false;
  private level!: Float32Array;
  private waves: { i: number; at: number; power: number }[] = [];
  private shots = 0;
  private wasShown = -1;
  private heldAt = { depth: 1, dx: 0, dy: 0 };
  private wind = new THREE.Vector3();
  private v = new THREE.Vector3();
  private static opened = new Set<string>();

  // --- What a style says ---

  /** Fills scene; calls makeWorld() first. */
  protected abstract build(): Promise<void> | void;
  protected abstract homeView(): View;
  /** Colours from the tokens and the view state. */
  protected abstract paint(): void;
  /** The first `nodes` pages and `links` links exist. */
  protected cut(_nodes: number, _links: number) {}
  /** Before each frame is drawn; the camera and the pages have moved. */
  protected tick(_dt: number) {}
  /** Renders the style needs before the main one (reflections, ripples). */
  protected before(_renderer: THREE.WebGPURenderer) {}
  protected openingView(): View {
    const h = this.homeView();
    return { ...h, dist: h.dist * 1.9, theta: h.theta - 0.5 };
  }
  /** Which opening shot this is, when a style has more than one: each is shown once per run. */
  protected openingOf(): string {
    return "";
  }
  /** It begins. It's over, or skipped, when the camera no longer flies. */
  protected opening() {}
  /** Where the camera goes to look at a page. */
  protected viewOf(i: number): View {
    const v = this.rig.view;
    return { ...v, target: this.at(i), dist: this.radius[i] * 9 + 8 };
  }
  /** Where a new page starts out. */
  protected birthplace(i: number): V3 {
    return this.at(i);
  }
  /** Where a pulse from empty space starts, on the line from the camera. */
  protected pulseAt(from: THREE.Vector3, along: THREE.Vector3): V3 {
    return from.clone().addScaledVector(along, this.rig.dist).toArray() as V3;
  }
  protected pulsed(_at: V3) {}
  /** Adds what hangs in the air to the picture, before it's sharpened over time. */
  protected air(colour: N, _viewZ: N): N {
    return colour;
  }

  /** Water, dust, stars and signals move by themselves at every preset. */
  get animated() {
    return true;
  }

  // --- Making it ---

  async mount(container: HTMLElement, ctx: StyleContext) {
    this.mounting = true;
    try {
      await this.make(container, ctx);
    } finally {
      this.mounting = false;
      if (this.gone) this.free();
    }
  }

  private async make(container: HTMLElement, ctx: StyleContext) {
    this.ctx = ctx;
    this.data = ctx.data;
    this.state = ctx.state;
    this.night = ctx.state.mode === "dark";
    this.f = FEATURES[ctx.quality];
    this.step_ = ctx.step;
    this.stage = await ctx.stage();
    if (this.gone) return;
    this.stage.gpuMs = null; // the last style's
    this.rig.rate = this.f.mass ? 8.5 : 16;
    this.rig.tall = 2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    await this.build();
    if (this.gone) return;
    this.level = new Float32Array(this.data.nodes.length).fill(1);
    this.compose();
    const { w, h, dpr } = this.size;
    this.resize(Math.max(1, container.clientWidth || w), Math.max(1, container.clientHeight || h), devicePixelRatio || dpr);
    this.rig.jump(this.homeView());
    this.setState(ctx.state);
    this.aim(0);
    // Everything is compiled off the main thread while the last style is still on screen.
    this.scenePass.setResolutionScale(this.share());
    await this.scenePass.compileAsync(this.stage.renderer);
    if (this.gone) return;
    if (!this.stage.renderer.domElement.isConnected) container.appendChild(this.stage.renderer.domElement);
  }

  /** Pages as bodies, and their data texture, with room for a few `extra` things that aren't pages. */
  protected makeWorld(b: Bodies, feel: Feel, blocks = 5, extra = 0) {
    this.radius = b.radius;
    this.world = new World(b, feel, this.f);
    this.pages = this.own(new PageData(b.radius.length + extra, blocks));
    for (let i = 0; i < b.radius.length; i++) {
      const o = this.pages.slot(i, LOOK);
      this.pages.data.set([1, 0, b.radius[i], (i * 0.61803) % 1], o);
      this.pages.data[this.pages.slot(i, AT) + 3] = 1;
    }
  }

  /** Remembers something to free with the style. */
  protected own<T extends { dispose(): void } | { texture: { dispose(): void } }>(x: T): T {
    this.trash.push("dispose" in x ? x : x.texture);
    return x;
  }

  private share() {
    return this.f.steps[Math.min(this.step_, this.f.steps.length - 1)][0];
  }

  /** A pass drawn at this share of the scene's own size. */
  protected sized = (n: N, share: number): N => {
    this.scaled.push([n, share]);
    return n;
  };

  /** The film chain, in the plan's order; each preset has the links it's listed with. */
  private compose() {
    const { f, scene, camera } = this;
    const p = (this.scenePass = pass(scene, camera) as N);
    const sized = this.sized;
    p.setMRT(f.temporal ? mrt({ output, velocity: standsStill() }) : null);
    let c: N = p.getTextureNode("output");
    if (f.occlusion && this.contact) {
      const dark = ao(p.getTextureNode("depth"), null as N, camera) as N;
      dark.radius.value = this.contact;
      dark.samples.value = f.motionBlur ? 16 : 10;
      dark.useTemporalFiltering = f.temporal;
      this.scaled.push([{ setResolutionScale: (k: number) => (dark.resolutionScale = k) }, 0.5]);
      this.trash.push(dark);
      const lum = c.rgb.dot(vec3(0.3, 0.6, 0.1));
      c = vec4(c.rgb.mul(mix(dark.getTextureNode().r, 1, smoothstep(0.7, 2, lum))), 1); // light of its own isn't shaded
    }
    c = this.air(c, p.getViewZNode());
    if (f.rays && this.beam) {
      const light = sized(rtt(shafts(p.getTextureNode("output"), p.getTextureNode("depth"), this.beamAt.sun, this.beamAt.seen, this.u.frame), null, null, { depthBuffer: false }), 0.5);
      this.trash.push(light);
      c = vec4(c.rgb.add(light.rgb), 1);
    }
    if (f.dof) {
      const whole = c.isTextureNode ? c : this.own(sized(convertToTexture(c), 1));
      const soft = softFocus(whole, p.getViewZNode(), this.focus, this.u.frame, f.motionBlur ? 30 : 20, this.height);
      soft.buffers.forEach((b) => sized(b, 0.5));
      this.trash.push(...soft.buffers);
      c = soft.node;
    }
    if (f.temporal) {
      const small = c.isTextureNode ? c : sized(convertToTexture(c), 1);
      const aa = taau(small, p.getTextureNode("depth"), p.getTextureNode("velocity"), camera) as N;
      // It tells by depth, as a share of the camera's range, that a page has left a pixel: less than a page's thickness.
      aa.depthThreshold = Math.min(aa.depthThreshold, (0.3 * Math.min(...this.radius)) / camera.far);
      aa.edgeDepthDiff = 2 * aa.depthThreshold;
      this.trash.push(aa, ...(small === p.getTextureNode("output") ? [] : [small]));
      c = aa.getTextureNode();
    }
    if (f.motionBlur) {
      const sharp = c;
      c = rtt(motionBlur(sharp, p.getTextureNode("velocity").xy.mul(vec2(0.22, -0.22)) as N, int(7)) as N) as N;
      this.trash.push(c);
    }
    if (f.bloom) {
      const g = bloom(c, this.glow.strength, this.glow.radius, this.glow.threshold) as N;
      g.smoothWidth.value = 1.2;
      this.trash.push(g);
      c = c.add(g);
    }
    let out: N = filmic(c.rgb);
    if (f.grain) out = finish(out, this.u.frame, float(0.028));
    if (!f.temporal) {
      const flat = rtt(vec4(out.sRGBTransferOETF?.() ?? out, 1)) as N;
      this.trash.push(flat);
      out = (fxaa(flat) as N).rgb;
    }
    this.pipeline = new THREE.RenderPipeline(this.stage.renderer, vec4(out, 1) as N);
    this.trash.push(p, this.pipeline);
  }

  // --- Every frame ---

  update(dt: number) {
    if (this.gone) return;
    const still = this.state.reducedMotion;
    if (still) {
      if (!this.world.settled) this.world.still();
    } else {
      this.time += dt;
      const { holding } = this.world;
      this.world.look(...(holding < 0 ? this.rig.target : this.at(holding)), Math.min(this.rig.dist, 40 * this.radius[0]));
      this.world.step(dt);
    }
    this.u.time.value = this.time;
    this.u.dt.value = dt;
    this.u.frame.value = (this.u.frame.value + 1) % 64;
    this.wind.multiplyScalar(Math.exp(-3.5 * dt));
    this.u.breeze.value.copy(this.wind);
    this.frames++;
    this.rig.step(still ? 10 : dt);
    this.aim(dt);
    this.fill(dt);
    this.tick(still ? 0 : dt);
    camNow.value.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    if (!this.drawn) camThen.value.copy(camNow.value);
    this.drawn = true;
    this.stage.size(this.size.w, this.size.h, this.ratio());
    this.scenePass.setResolutionScale(this.share());
    for (const [n, share] of this.scaled) n.setResolutionScale(this.share() * share);
    this.height.value = this.size.h * this.ratio() * this.share();
    this.stage.draw(dt, () => {
      this.before(this.stage.renderer);
      this.pipeline.render();
    });
    camThen.value.copy(camNow.value);
  }

  /** Puts the camera where the rig is, and its focus where the open page and its neighbours are. */
  private aim(dt: number) {
    const { camera, rig } = this;
    camera.position.set(...rig.position());
    this.camera.lookAt(this.v.set(...rig.target));
    camera.updateMatrixWorld();
    if (this.beam) {
      const s = this.v.copy(camera.position).addScaledVector(this.beam, 1000).applyMatrix4(camera.matrixWorldInverse);
      const ahead = s.z < 0;
      s.applyMatrix4(camera.projectionMatrix);
      this.beamAt.sun.value.set(s.x / 2 + 0.5, 0.5 - s.y / 2);
      this.beamAt.seen.value = ahead ? 0.9 * Math.max(0, 1 - Math.max(0, Math.abs(s.x) - 1, Math.abs(s.y) - 1) * 3) : 0;
    }
    if (!this.f.dof) return;
    const focus = this.state.focus;
    let [near, far] = [rig.dist * this.sharp[0], rig.dist * this.sharp[1]];
    const back = this.v.set(0, 0, 0).setFromMatrixColumn(camera.matrixWorld, 2);
    for (const i of focus.size && focus.size < 60 ? focus : []) {
      const [x, y, z] = this.at(i);
      const d = (camera.position.x - x) * back.x + (camera.position.y - y) * back.y + (camera.position.z - z) * back.z;
      if (d < camera.near || d > rig.dist * 6) continue;
      near = Math.min(near, d - this.radius[i] * 1.5);
      far = Math.max(far, d + this.radius[i] * 1.5);
    }
    if (dt <= 0) {
      this.nearTo.x = near;
      this.farTo.x = far;
      this.nearTo.v = this.farTo.v = 0;
    }
    this.focus.most.value = 0.012 * Math.min(1, Math.max(0, 1.15 * (this.bokeh / rig.dist) - 0.15)); // a lens only melts the background up close
    this.focus.near.value = Math.max(0.1, this.nearTo.to(near, 5, dt));
    this.focus.far.value = Math.max(this.focus.near.value, this.farTo.to(far, 5, dt));
  }

  /** The pages' numbers for the shaders. */
  private fill(dt: number) {
    const { pages, world, state, level } = this;
    const any = state.focus.size > 0;
    const k = state.reducedMotion ? 1 : 1 - Math.exp(-9 * dt); // brightness eases, so nothing flashes
    const n = state.shownNodes;
    this.waves = this.waves.filter((w) => this.time - w.at < 3);
    const lit = new Map<number, number>();
    for (const w of this.waves) {
      const t = this.time - w.at;
      if (t < 0) continue;
      const flare = w.power * Math.min(1, t / 0.22) * Math.exp(-1.6 * Math.max(0, t - 0.22));
      lit.set(w.i, Math.max(flare, lit.get(w.i) ?? 0));
    }
    const d = pages.data;
    for (let i = 0; i < n; i++) {
      const [a, w, l, q] = [pages.slot(i, AT), pages.slot(i, WAS), pages.slot(i, LEAN), pages.slot(i, LOOK)];
      const fresh = !this.drawn || i >= this.wasShown; // nothing has a past on the frame it's born
      for (let c = 0; c < 3; c++) {
        const now = world.pos[3 * i + c];
        d[w + c] = fresh ? now : d[a + c];
        d[a + c] = now;
      }
      for (let c = 0; c < 2; c++) {
        d[l + 2 + c] = fresh ? world.tilt[2 * i + c] : d[l + c];
        d[l + c] = world.tilt[2 * i + c];
      }
      const main = i === state.selected || i === state.hover;
      const goal = main ? 2 : !any ? 1 : state.focus.has(i) ? 1.5 : 0.35;
      level[i] += (goal - level[i]) * k;
      d[q] = level[i];
      d[q + 1] = lit.get(i) ?? 0;
    }
    this.wasShown = n;
    pages.texture.needsUpdate = true;
  }

  /** Page i lights up and fades again. */
  protected flare(i: number, power: number) {
    this.waves.push({ i, at: this.time, power });
  }

  // --- State ---

  setState(state: ViewState) {
    const before = this.state.shownNodes;
    this.state = state;
    if (this.drawn && !state.reducedMotion) {
      for (let i = before; i < state.shownNodes; i++) this.world.rise(i, this.birthplace(i), BIRTH_S);
    }
    if (state.shownNodes !== before) this.world.wake();
    this.world.shown = state.shownNodes;
    this.cut(state.shownNodes, state.shownLinks);
    this.paint();
  }

  setTokens(tokens: Tokens) {
    this.ctx.tokens = tokens;
    this.paint();
  }

  /** Another preset is another build; the engine sees to it. */
  setQuality(_q: Quality) {}

  setStep(k: number) {
    this.step_ = k;
  }
  gpuMs() {
    return this.stage?.gpuMs ?? null;
  }
  settled() {
    return this.world.settled;
  }

  resize(w: number, h: number, dpr: number) {
    this.size = { w, h, dpr };
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  private ratio() {
    const { w, h, dpr } = this.size;
    const k = this.f.steps[Math.min(this.step_, this.f.steps.length - 1)][1];
    return Math.min(dpr, Math.sqrt((this.f.canvas * 1e6) / (w * h))) * k;
  }

  // --- Where things are ---

  /** The pages in view this frame, and how large each is: its radius as a share of the view's height. */
  inView() {
    const { seen, camera, radius } = this;
    if (seen.frame === this.frames) return seen;
    seen.frame = this.frames;
    seen.ids.length = 0;
    const m = camera.matrixWorldInverse.elements;
    const p = this.world.pos;
    const ty = this.rig.tall / 2;
    const tx = ty * camera.aspect;
    const [cx, cy] = [Math.hypot(1, tx), Math.hypot(1, ty)];
    for (let i = 0; i < this.state.shownNodes; i++) {
      const [x, y, z] = [p[3 * i], p[3 * i + 1], p[3 * i + 2]];
      const d = -(m[2] * x + m[6] * y + m[10] * z + m[14]);
      const r = radius[i] * 1.6;
      if (d < -r) continue;
      if (Math.abs(m[0] * x + m[4] * y + m[8] * z + m[12]) > d * tx + r * cx) continue;
      if (Math.abs(m[1] * x + m[5] * y + m[9] * z + m[13]) > d * ty + r * cy) continue;
      seen.px[i] = radius[i] / (Math.max(d, 0.5) * this.rig.tall);
      seen.ids.push(i);
    }
    return seen;
  }
  private frames = 0;
  private seen = { frame: -1, ids: [] as number[], px: [] as number[] };

  /** How much of page i other pages hide from this side: 0 nothing, 1 one of them stands right in front. */
  protected hiddenBy(i: number, theta: number, phi: number, dist: number): number {
    const p = this.world.pos;
    const d = [Math.sin(phi) * Math.sin(theta), Math.cos(phi), Math.sin(phi) * Math.cos(theta)];
    let hidden = 0;
    for (let j = 0; j < this.state.shownNodes; j++) {
      if (j === i) continue;
      const v = [0, 1, 2].map((a) => p[3 * j + a] - p[3 * i + a]);
      const along = v[0] * d[0] + v[1] * d[1] + v[2] * d[2];
      if (along < 0 || along > dist + this.radius[j]) continue;
      const off = Math.sqrt(Math.max(0, v[0] ** 2 + v[1] ** 2 + v[2] ** 2 - along * along));
      const room = this.radius[j] * 1.3 + this.radius[i] * 1.1 * Math.max(0, 1 - along / dist); // the sight lines narrow towards the eye
      hidden += Math.max(0, 1 - off / (room * this.slim));
    }
    return hidden;
  }
  /** The side nearest to `theta` from which page i isn't hidden behind another one. */
  protected clearSide(i: number, theta: number, phi: number, dist: number): number {
    let [best, least] = [theta, Infinity];
    for (const turn of [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1, 1.6, -1.6, 2.2, -2.2, 3.1]) {
      const hidden = 0.04 * Math.abs(turn) + this.hiddenBy(i, theta + turn, phi, dist); // turning costs a little too
      if (hidden < least) [best, least] = [theta + turn, hidden];
    }
    return best;
  }

  /** The closest view from this side that holds every page, using `share` of the picture. */
  protected fit(theta: number, phi: number, share: number, room = 1.3): View {
    const p = this.world.home;
    const n = this.data.nodes.length;
    const [st, ct, sp, cp] = [Math.sin(theta), Math.cos(theta), Math.sin(phi), Math.cos(phi)];
    const back = [sp * st, cp, sp * ct];
    const right = [ct, 0, -st];
    const up = [-cp * st, sp, -cp * ct];
    const ty = (this.rig.tall / 2) * share;
    const tx = ty * this.camera.aspect;
    // Along each axis: the two outermost sight lines meet where the camera has to be.
    const [hi, lo] = [[-Infinity, -Infinity], [-Infinity, -Infinity]];
    for (let i = 0; i < n; i++) {
      const at = (a: number[]) => a[0] * p[3 * i] + a[1] * p[3 * i + 1] + a[2] * p[3 * i + 2];
      const [b, r] = [at(back), this.radius[i] * room];
      [right, up].forEach((axis, k) => {
        const [v, t] = [at(axis), k ? ty : tx];
        hi[k] = Math.max(hi[k], v + r + b * t);
        lo[k] = Math.max(lo[k], -v + r + b * t);
      });
    }
    const [x, y] = [(hi[0] - lo[0]) / 2, (hi[1] - lo[1]) / 2];
    const eye = Math.max((hi[0] + lo[0]) / 2 / tx, (hi[1] + lo[1]) / 2 / ty); // how far back the camera stands
    let mid = 0;
    for (let i = 0; i < n; i++) mid += (back[0] * p[3 * i] + back[1] * p[3 * i + 1] + back[2] * p[3 * i + 2]) / n;
    const target = [0, 1, 2].map((a) => right[a] * x + up[a] * y + back[a] * mid) as V3;
    return { target, dist: Math.max(eye - mid, 4), theta, phi };
  }

  protected at(i: number): V3 {
    const p = this.world.pos;
    return [p[3 * i], p[3 * i + 1], p[3 * i + 2]];
  }

  /** Where page i is drawn, for a style that bends its light. */
  protected seenAt(i: number): V3 {
    return this.at(i);
  }

  project(i: number) {
    if (i < 0 || i >= this.data.nodes.length) return null;
    const v = this.v.set(...this.seenAt(i));
    const depth = -v.applyMatrix4(this.camera.matrixWorldInverse).z;
    if (depth < this.camera.near) return null;
    v.applyMatrix4(this.camera.projectionMatrix);
    return {
      x: ((v.x + 1) / 2) * this.size.w,
      y: ((1 - v.y) / 2) * this.size.h,
      r: (this.radius[i] * this.size.h) / (depth * this.rig.tall),
    };
  }

  /** The front-most page drawn over the point, or else the nearest one within 14 px. */
  pick(x: number, y: number): number | null {
    let [best, least, front] = [null as number | null, 14, Infinity];
    let over: number | null = null;
    for (let i = 0; i < this.state.shownNodes; i++) {
      const p = this.project(i);
      if (!p) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (Math.hypot((p.x - x) / this.slim, p.y - y) < p.r * 0.9 && this.radius[i] / p.r < front) [over, front] = [i, this.radius[i] / p.r];
      if (d < least) [best, least] = [i, d];
    }
    return over ?? best;
  }

  private ray(x: number, y: number) {
    const to = new THREE.Vector3((x / this.size.w) * 2 - 1, 1 - (y / this.size.h) * 2, 0.5).unproject(this.camera);
    return to.sub(this.camera.position).normalize();
  }
  /** World units per canvas pixel at this depth, and the view's right and up. */
  private scaleAt(depth: number) {
    const m = this.camera.matrixWorld;
    return {
      px: (depth * this.rig.tall) / this.size.h,
      right: new THREE.Vector3().setFromMatrixColumn(m, 0), up: new THREE.Vector3().setFromMatrixColumn(m, 1),
    };
  }

  // --- The camera ---

  flyTo(i: number, ms: number) {
    this.rig.fly(this.viewOf(i), ms > 0 ? { follow: () => this.at(i) } : { ms: 0 });
  }

  goHome(ms: number) {
    const home = this.homeView();
    this.rig.near = 5;
    this.rig.far = home.dist * this.reach;
    const key = this.constructor.name + this.openingOf();
    if (ms <= 0 && this.f.establishing && !this.state.reducedMotion && this.state.selected === null && !StageStyle.opened.has(key)) {
      StageStyle.opened.add(key);
      this.opening();
      this.rig.jump(this.openingView());
      this.rig.fly(home, { ms: 3500, kind: "opening", curve: 0.4 });
    } else this.rig.fly(home, ms > 0 ? {} : { ms: 0 });
  }

  view() {
    return this.rig.view;
  }
  setView(v: View) {
    this.rig.jump(v);
    this.aim(0);
  }

  zoomBy(factor: number) {
    this.rig.zoom(factor);
  }
  zoomAt(factor: number, x: number, y: number) {
    const d = this.ray(x, y);
    const ahead = new THREE.Vector3(...this.rig.target).sub(this.camera.position).normalize();
    const p = this.camera.position.clone().addScaledVector(d, this.rig.dist / Math.max(0.2, d.dot(ahead)));
    this.rig.zoom(factor, p.toArray() as V3);
  }
  turn(dx: number, dy: number) {
    if (this.rig.flat) this.rig.pan(dx * this.camera.aspect, -dy);
    else this.rig.turn(dx * Math.PI, dy * Math.PI);
  }
  dragBy(dx: number, dy: number, slide: boolean) {
    const h = this.size.h;
    if (slide || this.rig.flat) this.rig.pan(-dx / h, dy / h);
    else this.rig.turn((-3.2 * dx) / h, (-3.2 * dy) / h);
  }
  touched() {
    if (this.rig.flying === "opening" || this.rig.flying === "film") this.rig.take();
  }

  /** Slow moves from one cluster to the next, each 8 to 14 s, for as long as nobody touches anything. */
  film() {
    if (!this.f.film || this.rig.flying || this.world.holding >= 0) return;
    const places = this.sights();
    const k = this.shots++;
    const s = places[k % places.length];
    const turn = (k % 2 ? 1 : -1) * (0.5 + 0.35 * ((k * 0.618) % 1));
    const v = this.rig.view;
    this.rig.fly({ target: s.at, dist: s.size * 2.4 + 14, theta: v.theta + turn, phi: this.homeView().phi }, { ms: 8000 + 6000 * ((k * 0.382) % 1), kind: "film", curve: 0.5 });
  }

  /** The middle and size of each cluster on show, biggest first. */
  private sights() {
    const by = new Map<number, number[]>();
    for (let i = 0; i < this.state.shownNodes; i++) {
      const c = this.data.clusterOf[i];
      by.set(c, [...(by.get(c) ?? []), i]);
    }
    const all = [...by.values()].sort((a, b) => b.length - a.length).slice(0, 8);
    return (all.length ? all : [[0]]).map((ids) => {
      const at: V3 = [0, 0, 0];
      for (const i of ids) this.at(i).forEach((v, a) => (at[a] += v / ids.length));
      let size = 8;
      for (const i of ids) size = Math.max(size, Math.min(90, Math.hypot(...this.at(i).map((v, a) => v - at[a])) * 0.7 + this.radius[i]));
      return { at, size };
    });
  }

  moving() {
    return (this.rig.moving() && this.rig.flying !== "film") || this.world.holding >= 0 || (!this.animated && !this.world.settled);
  }

  // --- Touching the scene ---

  grab(i: number, x: number, y: number) {
    const p = this.project(i);
    if (!p) return;
    this.heldAt = { depth: (this.radius[i] * this.size.h) / (p.r * this.rig.tall), dx: p.x - x, dy: p.y - y };
    this.world.grab(i);
  }
  drag(x: number, y: number) {
    const { depth, dx, dy } = this.heldAt;
    const d = this.ray(x + dx, y + dy);
    const ahead = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 2).negate();
    const p = this.camera.position.clone().addScaledVector(d, depth / Math.max(0.05, d.dot(ahead)));
    this.world.drag(p.x, p.y, p.z);
  }
  release(vx: number, vy: number) {
    const { px, right, up } = this.scaleAt(this.heldAt.depth);
    const v = right.multiplyScalar(vx * px).addScaledVector(up, -vy * px);
    this.world.release(v.x, v.y, v.z);
  }

  pointer(x: number, y: number, vx: number, vy: number) {
    const { px, right, up } = this.scaleAt(this.rig.dist);
    const v = right.multiplyScalar(vx * px).addScaledVector(up, -vy * px).multiplyScalar(0.35).clampLength(0, 0.5 * this.rig.dist);
    const d = this.ray(x, y);
    const o = this.camera.position;
    this.world.breeze([o.x, o.y, o.z], [d.x, d.y, d.z], [v.x, v.y, v.z], 0.09 * this.rig.dist);
    this.u.breezeAt.value.copy(o);
    this.u.breezeTo.value.copy(d);
    this.wind.lerp(v, 0.35);
  }

  pulse(at: { x: number; y: number } | number) {
    const o = typeof at === "number" ? this.at(at) : this.pulseAt(this.camera.position, this.ray(at.x, at.y));
    this.world.pulse(o, 0.9 * this.rig.dist, 0.45 * this.rig.dist);
    this.pulsed(o);
  }

  push(i: number, dx: number, dy: number) {
    const { px, right, up } = this.scaleAt(this.rig.dist);
    const v = right.multiplyScalar(dx).addScaledVector(up, -dy).multiplyScalar(0.55 * px * this.size.h);
    this.world.push(i, v.x, v.y, v.z);
  }

  /** Runs out along the links: later for each link further, and for longer ones, and weaker. */
  wave(from: number) {
    const seen = new Map<number, number>([[from, 0]]);
    let edge = [from];
    this.waves.push({ i: from, at: this.time, power: 1 });
    for (let deep = 1; deep <= 3 && seen.size < 300; deep++) {
      const next: number[] = [];
      for (const i of edge) for (const j of this.data.neighbours[i]) {
        if (seen.has(j) || j >= this.state.shownNodes) continue;
        const [a, b] = [this.at(i), this.at(j)];
        const t = seen.get(i)! + LINK_S + Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / WAVE_SPEED;
        seen.set(j, t);
        next.push(j);
        this.waves.push({ i: j, at: this.time + t, power: 0.75 ** deep });
      }
      edge = next;
    }
  }

  // --- The end ---

  getStats(): StyleStats {
    const { render, memory } = this.stage.renderer.info as N;
    return {
      drawCalls: render.drawCalls, triangles: render.triangles, points: render.points, lines: render.lines,
      geometries: memory.geometries, textures: memory.textures, programs: memory.programs,
    };
  }
  canvas() {
    return this.stage.renderer.domElement;
  }
  /** A style given up during its build is freed when that ends: what's still being compiled can't go. */
  dispose() {
    this.gone = true;
    if (!this.mounting) this.free();
  }
  private free() {
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      for (const mat of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) mat.dispose();
    });
    for (const t of this.trash) t.dispose?.();
    this.trash.length = 0;
  }
}
