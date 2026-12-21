// The style interface (docs/plans/phase-8.md step 3, P1): each style is a renderer adapter. The shared layer owns
// the data, input, search and view state; the adapter owns drawing and the camera. Phase 9 lifts this into app/.

export interface GNode {
  id: string;
  title: string;
  type: string;
  group: string;
  cluster: number;
  links_in: number;
  links_out: number;
  created: string;
  updated: string;
}

export interface GLink {
  source: string;
  target: string;
  weight: number;
}

export interface Graph {
  nodes: GNode[];
  links: GLink[];
  clusters: { id: number; name: string; size: number }[];
  groups: { name: string; size: number }[];
}

/** The graph plus lookups every style needs. Node i is graph.nodes[i]. */
export interface Data {
  graph: Graph;
  index: Map<string, number>;
  /** Links as node-index pairs. */
  pairs: Uint32Array;
  neighbours: number[][];
  groupIndex: Map<string, number>;
  /** created as a 0..1 fraction of the vault's time span (0 = oldest). */
  age: Float32Array;
}

export type Quality = "low" | "medium" | "high" | "ultra";
export type Mode = "dark" | "light";

export interface ViewState {
  hover: number | null;
  selected: number | null;
  /** hover's (or else selected's) neighbours, itself included; empty when nothing is pointed at. */
  focus: Set<number>;
  colourMode: "cluster" | "group";
  mode: Mode;
  reducedMotion: boolean;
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
  /** A seeded force layout, positions as x,y,z per node (z = 0 when dims is 2). */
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
  readonly id: string;
  readonly name: string;
  /** No light-mode look: shown dark whatever the mode (like Aurora). */
  readonly darkOnly: boolean;
  /** Moves by itself (drift, pulses, orbits) unless motion is reduced. */
  readonly animated: boolean;
  mount(container: HTMLElement, ctx: StyleContext): Promise<void>;
  /** New data: rebuild in place (same renderer). */
  setData(ctx: StyleContext): Promise<void>;
  setState(state: ViewState): void;
  setTokens(tokens: Tokens): void;
  setQuality(q: Quality): void;
  /** Advance and draw one frame. */
  update(dt: number, t: number): void;
  resize(w: number, h: number, dpr: number): void;
  /** The node under a canvas point, on undistorted positions (lensing never breaks picking). */
  pick(x: number, y: number): number | null;
  /** A node's canvas position, or null when behind the camera. */
  project(i: number): { x: number; y: number } | null;
  flyTo(i: number, ms: number): void;
  /** Bench hook: put the camera on a scripted orbit at phase 0..1. */
  orbit(phase: number): void;
  /** True while the camera is still easing (a fly-to, damping): the loop mustn't sleep. */
  moving(): boolean;
  getStats(): StyleStats;
  canvas(): HTMLCanvasElement;
  dispose(): void;
}
