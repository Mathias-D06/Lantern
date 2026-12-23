// The theme's colours for code that paints outside CSS. A dark-only style gets the theme's dark set even while the
// app is light (E5). Those values can't be read from <html> without switching its mode, which would start every CSS
// colour transition in the app, so they're looked up in the stylesheets instead.
import * as THREE from "three";
import { getAppearance, shownMode, token, type Mode } from "../theme";
import type { Data, Tokens } from "./types";

type Lookup = (name: string, fallback: string) => string;

function declared(theme: string, mode: Mode): Lookup {
  const wanted = new Set([":root", `:root[data-theme=${theme}]`, `:root[data-theme=${theme}][data-mode=${mode}]`]);
  const values = new Map<string, string>();
  for (const sheet of document.styleSheets) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // another origin's sheet
    }
    for (const rule of rules) {
      if (!(rule instanceof CSSStyleRule)) continue;
      if (!rule.selectorText.split(",").some((s) => wanted.has(s.trim().replace(/["']/g, "")))) continue;
      for (const name of rule.style) if (name.startsWith("--")) values.set(name, rule.style.getPropertyValue(name).trim());
    }
  }
  return (name, fallback) => {
    let value = values.get(name);
    for (let i = 0; value?.startsWith("var(") && i < 10; i++) value = values.get(value.slice(4, -1).split(",")[0].trim());
    return value || fallback;
  };
}

export function readTokens(darkOnly: boolean): Tokens {
  const get: Lookup = darkOnly && shownMode() === "light" ? declared(getAppearance().theme, "dark") : token;
  const list = (p: string) => Array.from({ length: 8 }, (_, i) => get(`--${p}-${i}`, "gray"));
  const [link, linkAlpha] = splitAlpha(get("--graph-link", "gray"));
  return {
    bg: get("--graph-bg", "black"),
    link,
    linkAlpha,
    selected: get("--graph-selected", "white"),
    fg: get("--fg", "white"),
    muted: get("--muted", "gray"),
    surface: get("--surface-solid", "black"),
    surface2: get("--surface-2", "black"),
    accent: get("--accent", "white"),
    palette: list("palette"),
    groups: list("group"),
  };
}

/** `rgba(r, g, b, a)` or `#rrggbbaa` (what the CSS minifier turns rgba into) → [opaque colour, alpha]. */
export function splitAlpha(css: string): [string, number] {
  const m = /^rgba\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/i.exec(css);
  if (m) return [`rgb(${m[1]}, ${m[2]}, ${m[3]})`, Number(m[4])];
  const h = /^#([0-9a-f]{6})([0-9a-f]{2})$/i.exec(css);
  if (h) return [`#${h[1]}`, parseInt(h[2], 16) / 255];
  const s = /^#([0-9a-f])([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(css); // the minifier's short form
  return s ? [`#${s[1]}${s[2]}${s[3]}`, parseInt(s[4], 16) / 15] : [css, 1];
}

export const colour = (css: string) => new THREE.Color().setStyle(splitAlpha(css)[0], THREE.SRGBColorSpace);

/** Every node's colour for its cluster or group, as linear RGB. */
export function nodeColours(t: Tokens, data: Data, byGroup: boolean) {
  return byGroup ? inColour(t.groups, data.groupOf) : clusterColours(t, data.clusterOf);
}
export const clusterColours = (t: Tokens, clusters: ArrayLike<number>) => inColour(t.palette, clusters);

function inColour(palette: readonly string[], src: ArrayLike<number>) {
  const pal = palette.map(colour);
  const out = new Float32Array(src.length * 3);
  Array.from(src).forEach((v, i) => pal[((v % 8) + 8) % 8].toArray(out, 3 * i));
  return out;
}
