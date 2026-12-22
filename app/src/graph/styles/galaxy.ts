// Galaxy (shortlist #2): clusters as segments of spiral arms, the largest nearest the core; inside a cluster, older
// notes sit nearer the core; stars sized by links_in and tinted by age; per-cluster nebulae that clear as you zoom
// in (the idea from stellar-graph-3d, MIT; no code copied); galactic dust and a far starfield; a slow rotation unless
// motion is reduced. Dark-only: additive light doesn't survive a pale background.
import * as THREE from "three";
import { cloud, rng, type Cloud } from "../points";
import { ThreeStyle, focusLevels, focusPairs } from "../three-style";
import { colour, nodeColours } from "../tokens";

const ARMS = 4;
const PITCH = 0.32; // log-spiral pitch: how tightly the arms wind

export class GalaxyStyle extends ThreeStyle {
  readonly animated = true;
  protected bloomStrength = 0.9;
  private stars!: Cloud;
  private dust!: Cloud;
  private sky!: Cloud;
  private nebulae!: Cloud;
  private links!: THREE.LineSegments;
  private hot!: THREE.LineSegments;
  private radius = 300;
  private few = 0;
  /** How much of each cluster the timeline shows: its nebula brightens as the notes appear. */
  private nebulaShare = new Float32Array(0);
  private dustCount = -1;
  private tmpV = new THREE.Vector3();

  private spiral(arm: number, s: number, out: number[], r: ReturnType<typeof rng>, spread: number) {
    const R = this.radius;
    const rad = R * (0.2 + 0.8 * s); // arms start outside the bulge, so the core stays dust
    const theta = (arm / ARMS) * Math.PI * 2 + Math.log(rad / (R * 0.08)) / Math.tan(PITCH);
    const w = spread * (4 + rad * 0.07);
    const x = rad * Math.cos(theta) + r.normal() * w;
    const z = rad * Math.sin(theta) + r.normal() * w;
    const y = r.normal() * (3 + 18 * Math.exp(-rad / (R * 0.25)));
    out.push(x, y, z);
  }

  protected async build() {
    const { data } = this.ctx;
    const nodes = data.nodes;
    const n = nodes.length;
    this.radius = 60 * Math.sqrt(n) ** 0.75 + 120;
    this.few = 1 - Math.min(1, n / 200);
    const r = rng(7);

    // Cluster k goes on arm k % ARMS, its segment further out the smaller (later) it is.
    const clusters = data.clusters;
    const perArm: number[][] = Array.from({ length: ARMS }, () => []);
    clusters.forEach((c, k) => perArm[k % ARMS].push(c.id));
    const seg = new Map<number, { arm: number; s0: number; s1: number }>();
    for (let a = 0; a < ARMS; a++) {
      const total = perArm[a].reduce((t, id) => t + clusters[id].size, 0) || 1;
      let acc = 0;
      for (const id of perArm[a]) {
        seg.set(id, { arm: a, s0: acc / total, s1: (acc + clusters[id].size) / total });
        acc += clusters[id].size;
      }
    }
    // Inside a cluster, order by created: older inward.
    const byCluster = new Map<number, number[]>();
    nodes.forEach((d, i) => byCluster.set(d.cluster, [...(byCluster.get(d.cluster) ?? []), i]));
    const pos = new Float32Array(n * 3);
    const tmp: number[] = [];
    for (const [cid, members] of byCluster) {
      members.sort((a, b) => data.age[a] - data.age[b]);
      const { arm, s0, s1 } = seg.get(cid)!;
      members.forEach((i, k) => {
        tmp.length = 0;
        this.spiral(arm, s0 + (s1 - s0) * ((k + 0.5) / members.length), tmp, r, 1);
        pos.set(tmp, 3 * i);
      });
    }
    this.pos = pos;
    // Larger note stars when there are only a few, so they stand out cleanly above the dust and sky.
    const starBoost = 1 + 0.75 * this.few;
    this.stars = cloud(pos, Float32Array.from(nodes, (d) => (10 + 9 * Math.sqrt(d.links_in)) * starBoost), { scale: 420, maxSize: 64 });

    // Nebulae: three soft clouds per cluster round its centroid.
    const neb: number[] = [];
    const nebSize: number[] = [];
    const nebCol: number[] = [];
    const nebGroup: number[] = [];
    for (const [cid, members] of byCluster) {
      const c = new THREE.Vector3();
      const gCounts = new Map<number, number>();
      for (const i of members) {
        c.add(new THREE.Vector3().fromArray(pos, 3 * i));
        const gi = data.groupOf[i];
        gCounts.set(gi, (gCounts.get(gi) ?? 0) + 1);
      }
      c.divideScalar(members.length);
      let topGroup = 0;
      let topN = -1;
      for (const [gi, cnt] of gCounts) if (cnt > topN) { topN = cnt; topGroup = gi; }
      for (let k = 0; k < 3; k++) {
        neb.push(c.x + r.normal() * 20, c.y + r.normal() * 4, c.z + r.normal() * 20);
        nebSize.push(140 + 30 * Math.sqrt(members.length));
        nebCol.push(cid);
        nebGroup.push(topGroup);
      }
    }
    this.nebulae = cloud(new Float32Array(neb), new Float32Array(nebSize), { scale: 520, maxSize: 420, soft: 1 });
    this.nebulae.points.userData.cluster = nebCol;
    this.nebulae.points.userData.group = nebGroup;
    this.nebulaShare = new Float32Array(nebCol.length).fill(1);

    this.dust = cloud(new Float32Array(0), new Float32Array(0));
    this.sky = cloud(new Float32Array(0), new Float32Array(0));
    this.dustCount = -1;
    this.makeDust();

    const lp = new Float32Array(data.pairs.length * 3);
    data.pairs.forEach((i, k) => lp.set(pos.subarray(3 * i, 3 * i + 3), 3 * k));
    this.links = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(lp, 3)),
      new THREE.LineBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.hot = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.nodeSpace.add(this.nebulae.points, this.dust.points, this.links, this.hot, this.stars.points);
    this.root.add(this.sky.points);
    this.focusDistance = 90;
  }

  /** Galactic dust and the far starfield; their amount follows the quality preset. */
  private makeDust() {
    // Fewer and dimmer dust particles in a small galaxy so the backdrop never competes with a handful of notes.
    const count = Math.round(16000 * this.amount() * (1 - 0.65 * this.few));
    if (count === this.dustCount) return;
    this.dustCount = count;
    const r = rng(11);
    const d: number[] = [];
    for (let i = 0; i < count; i++) this.spiral(i % ARMS, Math.pow(r.u(), 0.8), d, r, 1.6);
    const arms = d.length / 3;
    for (let i = 0; i < count * 0.08; i++) d.push(r.normal() * 22, r.normal() * 9, r.normal() * 22); // the bulge
    const dg = this.dust.points.geometry;
    dg.setAttribute("position", new THREE.Float32BufferAttribute(d, 3));
    const dn = d.length / 3;
    const armLevel = 0.3 * (1 - 0.65 * this.few);
    const bulgeLevel = 0.12 * (1 - 0.55 * this.few);
    dg.setAttribute("aColour", new THREE.BufferAttribute(new Float32Array(dn * 3), 3));
    dg.setAttribute("aSize", new THREE.BufferAttribute(Float32Array.from({ length: dn }, () => 2 + 3 * r.u()), 1));
    dg.setAttribute("aLevel", new THREE.BufferAttribute(Float32Array.from({ length: dn }, (_, i) => (i < arms ? armLevel : bulgeLevel)), 1));
    dg.setAttribute("aPhase", new THREE.BufferAttribute(Float32Array.from({ length: dn }, () => r.u() * 6.28), 1));
    this.dust.colour = dg.getAttribute("aColour") as THREE.BufferAttribute;
    const s: number[] = [];
    const sc = Math.round(3000 * Math.max(0.5, this.amount()));
    for (let i = 0; i < sc; i++) {
      const v = new THREE.Vector3(r.normal(), r.normal(), r.normal()).normalize().multiplyScalar(this.radius * 6);
      s.push(v.x, v.y, v.z);
    }
    const sg = this.sky.points.geometry;
    const skyScale = 1 - 0.3 * this.few;
    const skyLevel = 0.38 - 0.2 * this.few;
    sg.setAttribute("position", new THREE.Float32BufferAttribute(s, 3));
    sg.setAttribute("aColour", new THREE.BufferAttribute(new Float32Array(sc * 3).fill(0.55), 3));
    sg.setAttribute("aSize", new THREE.BufferAttribute(Float32Array.from({ length: sc }, () => (1.5 + 3 * r.u() ** 3) * skyScale), 1));
    sg.setAttribute("aLevel", new THREE.BufferAttribute(new Float32Array(sc).fill(skyLevel), 1));
    sg.setAttribute("aPhase", new THREE.BufferAttribute(Float32Array.from({ length: sc }, () => r.u() * 6.28), 1));
    this.sky.material.uniforms.uScale.value = this.radius * 6;
  }

  protected qualityChanged() {
    if (!this.dust) return;
    this.makeDust();
    this.paint();
    for (const c of [this.stars, this.dust, this.sky, this.nebulae]) c.material.uniforms.uPixel.value = this.renderer.getPixelRatio();
  }

  protected cameraHome() {
    // The whole disc while it's small; a big one is seen from inside its outer arms.
    const reach = this.reach() * (0.72 + 0.28 * this.few);
    return this.frameRing(new THREE.Vector3(0, 0.9, 1.5), reach, 12);
  }

  private reach() {
    let r = 0;
    for (let i = 0; i < this.pos.length; i += 3) r = Math.max(r, Math.hypot(this.pos[i], this.pos[i + 2]));
    return r;
  }

  protected cut(nodes: number, links: number) {
    this.stars.points.geometry.setDrawRange(0, nodes);
    this.links.geometry.setDrawRange(0, 2 * links);
    const { clusterOf } = this.ctx.data;
    const shown = new Map<number, number>();
    const all = new Map<number, number>();
    clusterOf.forEach((c, i) => {
      all.set(c, (all.get(c) ?? 0) + 1);
      if (i < nodes) shown.set(c, (shown.get(c) ?? 0) + 1);
    });
    (this.nebulae.points.userData.cluster as number[]).forEach((c, k) => (this.nebulaShare[k] = (shown.get(c) ?? 0) / all.get(c)!));
  }

  protected paint() {
    if (!this.stars) return;
    const t = this.ctx.tokens;
    const { data } = this.ctx;
    const nodes = data.nodes;
    const n = nodes.length;
    const base = nodeColours(t, data, this.state.colourMode === "group");
    // Age tint: new stars lean blue-white, old ones warm, but the cluster colour stays dominant.
    const young = new THREE.Color(0.75, 0.85, 1);
    const old = new THREE.Color(1, 0.6, 0.4);
    const c = new THREE.Color();
    const lift = 1 + 0.35 * this.few;
    for (let i = 0; i < n; i++) {
      c.setRGB(base[3 * i], base[3 * i + 1], base[3 * i + 2])
        .lerp(data.age[i] > 0.5 ? young : old, 0.3 * Math.abs(data.age[i] - 0.5) * 2)
        .multiplyScalar(lift);
      base.set([c.r, c.g, c.b], 3 * i);
    }
    const sel = colour(t.selected);
    for (const i of [this.state.selected, this.state.hover]) if (i !== null) base.set([sel.r, sel.g, sel.b], 3 * i);
    this.stars.colour.copyArray(base).needsUpdate = true;
    focusLevels(n, this.state, this.stars.level.array as Float32Array);
    this.stars.level.needsUpdate = true;

    const byGroup = this.state.colourMode === "group";
    const pal = (byGroup ? t.groups : t.palette).map(colour);
    const nc = (byGroup ? this.nebulae.points.userData.group : this.nebulae.points.userData.cluster) as number[];
    nc.forEach((cid, k) => this.nebulae.colour.setXYZ(k, pal[cid % 8].r, pal[cid % 8].g, pal[cid % 8].b));
    this.nebulae.colour.needsUpdate = true;
    const dustCol = colour(t.muted).lerp(new THREE.Color(1, 0.85, 0.7), 0.4).multiplyScalar(1 - 0.35 * this.few);
    const dc = this.dust.colour.array as Float32Array;
    for (let i = 0; i < dc.length; i += 3) dc.set([dustCol.r, dustCol.g, dustCol.b], i);
    this.dust.colour.needsUpdate = true;

    const twinkle = this.state.reducedMotion ? 0 : 1;
    for (const cl of [this.stars, this.dust, this.sky]) cl.material.uniforms.uTwinkle.value = twinkle;
    const lm = this.links.material as THREE.LineBasicMaterial;
    lm.color.copy(colour(t.link));
    lm.opacity = t.linkAlpha * (this.state.focus.size ? 0.04 : 0.1);
    this.links.visible = this.quality === "high" || this.quality === "ultra";
    const fp = focusPairs(data.pairs, this.state);
    const hp = new Float32Array(fp.length * 3);
    fp.forEach((i, k) => hp.set(this.pos.subarray(3 * i, 3 * i + 3), 3 * k));
    this.hot.geometry.dispose();
    this.hot.geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(hp, 3));
    (this.hot.material as THREE.LineBasicMaterial).color.copy(colour(t.accent));
  }

  protected tick(dt: number, t: number) {
    if (!this.state.reducedMotion) this.nodeSpace.rotation.y += dt * 0.015;
    for (const c of [this.stars, this.dust, this.sky]) c.material.uniforms.uTime.value = t;
    // Nebulae clear as the camera comes close to them.
    const lvl = this.nebulae.level.array as Float32Array;
    const p = this.nebulae.points.geometry.getAttribute("position") as THREE.BufferAttribute;
    const v = this.tmpV;
    this.nodeSpace.updateWorldMatrix(true, false);
    for (let k = 0; k < lvl.length; k++) {
      v.fromBufferAttribute(p, k).applyMatrix4(this.nodeSpace.matrixWorld);
      const d = v.distanceTo(this.camera.position);
      lvl[k] = 0.055 * this.nebulaShare[k] * THREE.MathUtils.smoothstep(d, this.radius * 0.25, this.radius * 0.9);
    }
    this.nebulae.level.needsUpdate = true;
  }
}
