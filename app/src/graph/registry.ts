// The style registry: adding a style = one module plus one entry here. The picker, the launch flag, the tests and the
// engine all read this list; nothing else names a style.
import type { ThemeId } from "../theme";
import { skyOf } from "./figure-layout";
import type { Note, StyleAdapter, Whole } from "./types";
import { BlackHoleStyle } from "./styles/blackhole";
import { ConstellationStyle } from "./styles/constellation";
import { FlatStyle } from "./styles/flat";
import { GalaxyStyle } from "./styles/galaxy";
import { LanternStyle } from "./styles/lantern";
import { NeuralStyle } from "./styles/neural";
import { TopographicStyle } from "./styles/topographic";

export interface StyleInfo {
  id: string;
  name: string;
  description: string;
  /** No light-mode look: it keeps a dark canvas in light mode (E5). */
  darkOnly: boolean;
  /** The app theme it was composed with: a suggestion, never applied by itself (E14). */
  theme: ThemeId;
  make: () => StyleAdapter;
  /** What it calls each cluster, by the cluster's id, for the legend. */
  notes?(whole: Whole): Map<number, Note>;
}

export const STYLES: readonly StyleInfo[] = [
  { id: "neural", name: "Neural", darkOnly: false, theme: "material", make: () => new NeuralStyle(),
    description: "Pages as neurons, with signals running along their links." },
  { id: "galaxy", name: "Galaxy", darkOnly: true, theme: "aurora", make: () => new GalaxyStyle(),
    description: "Clusters along spiral arms, older pages nearer the core." },
  { id: "blackhole", name: "Black hole", darkOnly: true, theme: "classic", make: () => new BlackHoleStyle(),
    description: "The most linked and newest pages orbit closest." },
  { id: "lantern", name: "Lantern festival", darkOnly: false, theme: "glass", make: () => new LanternStyle(),
    description: "Pages as paper lanterns that rise as they age." },
  { id: "constellation", name: "Constellation", darkOnly: false, theme: "bauhaus", make: () => new ConstellationStyle(),
    description: "Each cluster is a constellation. Its lines join pages of one cluster; open a page to see its real links.",
    notes: (whole) => new Map(skyOf(whole).figures.flatMap((f, c) => (f ? [[whole.clusters[c].id, { name: f.name, invented: f.kind === "invented" }] as const] : []))) },
  { id: "topographic", name: "Topographic", darkOnly: false, theme: "neumorph", make: () => new TopographicStyle(),
    description: "Well-linked pages raise islands on a contour map." },
  { id: "flat", name: "Flat map", darkOnly: false, theme: "classic", make: () => new FlatStyle(),
    description: "Plain dots and lines in 2D. Needs no 3D graphics." },
];

export const DEFAULT_STYLE = "neural";
/** Drawn without WebGL, so it's what's left when 3D can't start (E4). */
export const FALLBACK_STYLE = "flat";
export const styleInfo = (id: string) => STYLES.find((s) => s.id === id) ?? STYLES.find((s) => s.id === DEFAULT_STYLE)!;
