// What each quality preset buys (docs/plans/phase-10.md, "The feature table"). Styles read these fields and never a
// preset's name, so a new preset is one more column here. Presets change fidelity, never what the map means.
import type { Quality } from "./types";

export interface Features {
  /** The canvas never holds more than this many million pixels. */
  canvas: number;
  /** [share of the canvas size that's drawn before upscaling, share of the canvas size itself], best first. */
  steps: readonly (readonly [number, number])[];
  /** Temporal anti-aliasing and upscaling; without it, one FXAA pass. */
  temporal: boolean;
  /** Physics sub-steps per 1/60 s, on graphs of up to 150 pages and above. */
  substeps: readonly [number, number];
  collisions: boolean;
  field: boolean;
  /** Link shape: 1 flat strips, 2 thick curves, 3 tubes. */
  links: 1 | 2 | 3;
  /** Points of simulated cord to share out, nearest links first. */
  cordPoints: number;
  /** How much dust, embers, stars; 1 is High. */
  decoration: number;
  /** Decoration is moved on the GPU, and feels nothing (0), the pointer (1), or the pointer and the pages (2). */
  simulated: boolean;
  feels: 0 | 1 | 2;
  /** 0 shape and shading, 1 + texture, 2 + light through it, 3 + close-up detail, 4 film detail. */
  material: 0 | 1 | 2 | 3 | 4;
  /** 0 backdrop, 1 backdrop with depth, 2 reflections or fog, 3 volumetrics at half size, 4 all of it with weather. */
  environment: 0 | 1 | 2 | 3 | 4;
  bloom: boolean;
  occlusion: boolean;
  dof: boolean;
  grain: boolean;
  motionBlur: boolean;
  rays: boolean;
  /** Camera: moves with mass and pulls focus; opens with an establishing shot; films by itself in focus mode. */
  mass: boolean;
  establishing: boolean;
  film: boolean;
  /** Median frame gap in ms above which a chosen preset counts as too slow. */
  limit: number;
}

const FULL = [[1, 1]] as const;
const REBUILT = [[0.8, 1]] as const;

const low: Features = {
  canvas: 2, steps: FULL, temporal: false, substeps: [2, 2], collisions: false, field: false,
  links: 1, cordPoints: 0, decoration: 0.1, simulated: false, feels: 0, material: 0, environment: 0,
  bloom: false, occlusion: false, dof: false, grain: false, motionBlur: false, rays: false,
  mass: false, establishing: false, film: false, limit: 33,
};
const medium: Features = {
  ...low, canvas: 3, temporal: true, substeps: [4, 4], collisions: true,
  links: 2, decoration: 0.3, material: 1, environment: 1, bloom: true,
};
const high: Features = {
  ...medium, canvas: 3.7, steps: REBUILT, field: true, links: 3, decoration: 1, simulated: true,
  material: 2, environment: 2, occlusion: true, mass: true,
};
const ultra: Features = {
  ...high, canvas: 5.4, substeps: [8, 8], cordPoints: 6000, decoration: 2, feels: 1,
  material: 3, environment: 3, dof: true, grain: true, establishing: true,
};
const extreme: Features = {
  ...ultra, canvas: Infinity, steps: [[1, 1], [0.8, 1], [0.67, 1], [0.6, 1], [0.6, 0.85], [0.6, 0.7]],
  substeps: [12, 8], cordPoints: 12_000, decoration: 4, feels: 2,
  material: 4, environment: 4, motionBlur: true, rays: true, film: true, limit: 40,
};

export const FEATURES: Record<Quality, Features> = { low, medium, high, ultra, extreme };
