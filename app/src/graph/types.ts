// The style interface (docs/plans/phase-9.md): the engine owns the data, input, labels and view state; a style is a
// renderer adapter that owns drawing and the camera. Adding a style = one module plus one line in registry.ts.
import type { GraphNode } from "../vault";
import type { Mode } from "../theme";
import type { View } from "./rig";
import type { Stage } from "./stage";

/** Every page there is, hidden ones too, oldest first. Places are worked out from this, so that hiding pages moves none
 *  (Y3). A cluster is known by its place in `clusters`, which run in the order of their oldest pages. */
export interface Whole {
  ids: string[];
  clusterOf: Int32Array;
  clusters: { id: number; name: string; size: number }[];
  /** Links as page pairs, ordered by their newer end. */
  pairs: Uint32Array;
  linksIn: Float32Array;
}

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
  whole: Whole;
  /** Each node's place in `whole`. */
  slot: Int32Array;
}

/** What a style calls a cluster. An invented name is always marked, so that nobody takes it for a real one. */
export interface Note {
  name: string;
  invented: boolean;
}

/** A name on the picture that isn't a page's: its middle and two heights it can stand at, in canvas px. */
export interface Place {
  /** Two may have the same name. */
  id: number;
  text: string;
  x: number;
  y: [number, number];
}

export type Quality = "low" | "medium" | "high" | "ultra" | "extreme";
export const QUALITIES: readonly Quality[] = ["low", "medium", "high", "ultra", "extreme"];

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
  /** The renderer that styles share, started when the first one asks for it. */
  stage(): Promise<Stage>;
  /** Where to start in the preset's list of resolution steps. */
  step: number;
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
  /** Moves by itself (drift, pulses, orbits) unless motion is reduced. Read every frame: a style can come to rest. */
  readonly animated: boolean;
  /** Draws on the shared renderer, and is built afresh for another preset or mode instead of being changed. */
  readonly staged?: true;
  /** Its places come from the whole graph: showing or hiding pages moves nothing, so the camera stays too. */
  readonly steady?: boolean;
  /** What it made of the graph, for `data-graph-*` on the stage and one line in lantern.log. Never page content. */
  facts?(): Record<string, string>;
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
  /** Names for parts of the picture that are large enough to have one now, the most important first. */
  captions?(): Place[];
  flyTo(i: number, ms: number): void;
  goHome(ms: number): void;
  /** Closer (factor < 1) or further (> 1). */
  zoomBy(factor: number, ms: number): void;
  /** Turn (or, on a flat map, pan) by a fraction of the view. */
  turn(dx: number, dy: number): void;
  /** True while the camera is still easing (a fly-to, damping) or pages are: the loop mustn't sleep. */
  moving(): boolean;

  // What a style can do beyond being looked at; the engine asks before it calls. Canvas points and speeds are in CSS px.
  /** Takes hold of page i at a canvas point; it follows drag() until release() throws it. */
  grab?(i: number, x: number, y: number): void;
  drag?(x: number, y: number): void;
  release?(vx: number, vy: number): void;
  /** The camera follows a drag over empty space: turns, or slides. */
  dragBy?(dx: number, dy: number, slide: boolean): void;
  /** Closer (factor < 1) or further, keeping what's under the point there. */
  zoomAt?(factor: number, x: number, y: number): void;
  /** The pointer moved over the scene: a breeze, a current. */
  pointer?(x: number, y: number, vx: number, vy: number): void;
  /** A pulse from a canvas point, or from a page. */
  pulse?(at: { x: number; y: number } | number): void;
  /** A shove for page i, in fractions of the view. */
  push?(i: number, dx: number, dy: number): void;
  /** Page i was opened: a wave runs out along its links. */
  wave?(i: number): void;
  /** Any input: ends an opening shot or the film camera. */
  touched?(): void;
  /** Called every frame while the film camera may run. */
  film?(): void;
  settled?(): boolean;
  /** Which of the preset's resolution steps to draw at, and the GPU's time for a frame in ms, when it can be measured. */
  setStep?(k: number): void;
  gpuMs?(): number | null;
  /** The camera, carried over when a style is built afresh. */
  view?(): View;
  setView?(v: View): void;

  getStats(): StyleStats;
  canvas(): HTMLCanvasElement;
  dispose(): void;
}
