// Colours come from the app's own token file (Classic), read the way GraphView.tsx reads them, so Phase 9 can
// point a style at any theme without touching it.
import "../../../../app/src/themes/tokens.css";
import * as THREE from "three";
import type { Mode, Tokens } from "./types";

export function applyMode(mode: Mode) {
  const root = document.documentElement;
  root.dataset.theme = "classic";
  root.dataset.mode = mode;
  root.dataset.transparency = "full";
}

const token = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

export function readTokens(): Tokens {
  const list = (p: string) => Array.from({ length: 8 }, (_, i) => token(`--${p}-${i}`, "#888888"));
  const rawLink = token("--graph-link", "rgba(148,163,184,0.35)");
  const [link, linkAlpha] = splitAlpha(rawLink);
  return {
    bg: token("--graph-bg", "#0F172A"),
    link,
    linkAlpha,
    selected: token("--graph-selected", "#F8FAFC"),
    fg: token("--fg", "#E2E8F0"),
    muted: token("--muted", "#94A3B8"),
    surface: token("--surface-solid", "#1E293B"),
    surface2: token("--surface-2", "#0F172A"),
    accent: token("--accent", "#60A5FA"),
    palette: list("palette"),
    groups: list("group"),
  };
}

/** `rgba(r, g, b, a)` or `#rrggbbaa` (what the CSS minifier turns rgba into) → [opaque colour, alpha]. */
export function splitAlpha(css: string): [string, number] {
  const m = /^rgba\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/i.exec(css);
  if (m) return [`rgb(${m[1]}, ${m[2]}, ${m[3]})`, Number(m[4])];
  const h = /^#([0-9a-f]{6})([0-9a-f]{2})$/i.exec(css);
  return h ? [`#${h[1]}`, parseInt(h[2], 16) / 255] : [css, 1];
}

export const colour = (css: string) => new THREE.Color().setStyle(splitAlpha(css)[0], THREE.SRGBColorSpace);

/** The node colour for its cluster or group, as linear RGB. */
export function nodeColours(t: Tokens, clusters: Int32Array | number[], groups: number[], byGroup: boolean) {
  const pal = (byGroup ? t.groups : t.palette).map(colour);
  const src = byGroup ? groups : clusters;
  const out = new Float32Array(src.length * 3);
  for (let i = 0; i < src.length; i++) {
    const c = pal[((src[i] % 8) + 8) % 8];
    out[3 * i] = c.r;
    out[3 * i + 1] = c.g;
    out[3 * i + 2] = c.b;
  }
  return out;
}
