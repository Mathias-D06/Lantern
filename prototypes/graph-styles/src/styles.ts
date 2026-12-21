// The style registry: adding a style = one module plus one line here.
import type { StyleAdapter } from "./common/types";
import { ConstellationStyle } from "./styles/constellation";

export const STYLES: { id: string; name: string; darkOnly: boolean; make: () => StyleAdapter }[] = [
  { id: "constellation", name: "Constellation", darkOnly: false, make: () => new ConstellationStyle() },
];
