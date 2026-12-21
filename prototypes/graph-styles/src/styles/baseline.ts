// Baseline: today's app graph (3d-force-graph's core, three-forcegraph, MIT: a dependency of the approved
// 3d-force-graph install), on the same fixed layout, with its InstancedMesh nodes and batched links. Not a candidate
// style: it's in the bench so the new styles can be compared with what Lantern draws now.
import ThreeForceGraph from "three-forcegraph";
import * as THREE from "three";
import { ThreeStyle } from "../common/three-style";
import { colour } from "../common/tokens";

type N = { id: number; fx: number; fy: number; fz: number; val: number };

export class BaselineStyle extends ThreeStyle {
  readonly id = "baseline";
  readonly name = "Baseline (today's graph)";
  readonly darkOnly = false;
  readonly animated = false;
  private fg!: ThreeForceGraph<N>;

  protected async build() {
    const { data } = this.ctx;
    this.pos = await this.ctx.layout(3);
    const nodes: N[] = data.graph.nodes.map((d, i) => ({
      id: i, fx: this.pos[3 * i], fy: this.pos[3 * i + 1], fz: this.pos[3 * i + 2], val: Math.max(1, d.links_in + 1),
    }));
    const links = [];
    for (let k = 0; k < data.pairs.length; k += 2) links.push({ source: data.pairs[k], target: data.pairs[k + 1] });
    this.fg = new ThreeForceGraph<N>()
      .optimizeNodeRendering(true)
      .optimizeLinkRendering(true)
      .cooldownTicks(0)
      .graphData({ nodes, links });
    // 3d-force-graph adds these two lights itself; its node material is lit.
    const sun = new THREE.DirectionalLight(0xffffff, 0.6 * Math.PI);
    sun.position.set(1, 1, 1);
    this.root.add(new THREE.AmbientLight(0xcccccc, Math.PI), sun);
    this.nodeSpace.add(this.fg as unknown as THREE.Object3D);
    this.focusDistance = 70;
  }

  protected paint() {
    if (!this.fg) return;
    const t = this.ctx.tokens;
    const byGroup = this.state.colourMode === "group";
    const pal = byGroup ? t.groups : t.palette;
    const { data } = this.ctx;
    const nodes = data.graph.nodes;
    this.fg
      .nodeColor((n: N) => {
        if (n.id === this.state.selected || n.id === this.state.hover) return t.selected;
        const idx = byGroup ? (data.groupIndex.get(nodes[n.id].group) ?? 0) : nodes[n.id].cluster;
        return pal[((idx % 8) + 8) % 8];
      })
      .linkColor(() => t.link)
      .linkOpacity(t.linkAlpha);
    this.scene.background = colour(t.bg);
  }

  protected tick() {
    this.fg.tickFrame();
  }
}
