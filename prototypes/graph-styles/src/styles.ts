// The style registry: adding a style = one module plus one line here.
import type { StyleAdapter } from "./common/types";
import { ConstellationStyle } from "./styles/constellation";
import { GalaxyStyle } from "./styles/galaxy";
import { BlackHoleStyle } from "./styles/blackhole";
import { NeuralStyle } from "./styles/neural";
import { BaselineStyle } from "./styles/baseline";

export const STYLES: { id: string; name: string; darkOnly: boolean; make: () => StyleAdapter }[] = [
  { id: "constellation", name: "Constellation", darkOnly: false, make: () => new ConstellationStyle() },
  { id: "galaxy", name: "Galaxy", darkOnly: true, make: () => new GalaxyStyle() },
  { id: "blackhole", name: "Black hole", darkOnly: true, make: () => new BlackHoleStyle() },
  { id: "neural", name: "Neural", darkOnly: false, make: () => new NeuralStyle() },
  { id: "baseline", name: "Baseline (today)", darkOnly: false, make: () => new BaselineStyle() },
];
