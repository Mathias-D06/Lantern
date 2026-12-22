// The style interface (docs/plans/phase-9.md): the engine owns the data, input, labels and view state; a style is a
// renderer adapter that owns drawing and the camera. Adding a style = one module plus one line in registry.ts.
import type { GraphNode } from "../vault";
import type { Mode } from "../theme";

/** The visible graph plus the lookups every style needs. Node i is nodes[i]; nodes run oldest first. */
export interface Data {
  nodes: GraphNode[];
  clusters: { id: number; name: string; size: number }[];
  index: Map<string, number>;
  /** Links as node-index pairs, ordered by their newer end, so "the graph up to a date" is a prefix of both lists. */
  pairs: Uint32Array;
  neighbours: number[][];
  /** Each node's group as an index into the sorted group names. */
  groupOf: number[];
  clusterOf: number[];
  /** created as a 0..1 fraction of the graph's time span (0 = oldest, and when every date is the same). */
  age: Float32Array;
  /** The distinct created dates, oldest first ("" for pages with none). */
  days: string[];
}

export type Quality = "low" | "medium" | "high" | "ultra";
export const QUALITIES: readonly Quality[] = ["low", "medium", "high", "ultra"];

export interface ViewState {
  hover: number | null;
  selected: number | null;
  /** hover's (or else selected's) neighbours, itself included; empty when nothing is pointed at. */
  focus: Set<number>;
  colourMode: "cluster" | "group";
  mode: Mode;
  reducedMotion: boolean;
  /** How much of nodes and pairs (in links) the timeline shows; everything when it's off. */
  shownNodes: number;
  shownLinks: number;
}

export interface Tokens {
  bg: string;
  link: string;
  linkAlpha: number;
  selected: string;
  fg: string;
  muted: string;
  surface: string;
  surface2: string;
  accent: string;
  palette: string[];
  groups: string[];
}

export interface StyleContext {
  data: Data;
  tokens: Tokens;
  state: ViewState;
  quality: Quality;
  /** A seeded force layout, positions as x,y,z per node (z = 0 when dims is 2). Shared: copy it before changing it. */
  layout(dims: 2 | 3): Promise<Float32Array>;
}

export interface StyleStats {
  drawCalls: number;
  triangles: number;
  points: number;
  lines: number;
  geometries: number;
  textures: number;
  programs: number;
}

export interface StyleAdapter {
  /** Moves by itself (drift, pulses, orbits) unless motion is reduced. */
  readonly animated: boolean;
  /** Rejects when it can't draw (no WebGL2). The engine disposes it only once this settles. */
  mount(container: HTMLElement, ctx: StyleContext): Promise<void>;
  setState(state: ViewState): void;
  setTokens(tokens: Tokens): void;
  setQuality(q: Quality): void;
  /** Advance and draw one frame; both in seconds. */
  update(dt: number, t: number): void;
  resize(w: number, h: number, dpr: number): void;
  /** The shown node drawn at a canvas point. */
  pick(x: number, y: number): number | null;
  /** A node's canvas position, or null when behind the camera. */
  project(i: number): { x: number; y: number; r?: number } | null;
  flyTo(i: number, ms: number): void;
  goHome(ms: number): void;
  /** Closer (factor < 1) or further (> 1). */
  zoomBy(factor: number, ms: number): void;
  /** Turn (or, on a flat map, pan) by a fraction of the view. */
  turn(dx: number, dy: number): void;
  /** True while the camera is still easing (a fly-to, damping): the loop mustn't sleep. */
  moving(): boolean;
  getStats(): StyleStats;
  canvas(): HTMLCanvasElement;
  dispose(): void;
}
