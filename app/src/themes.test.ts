// Theme checks (docs/plans/phase-7.md, "UI testing"): no colour literal outside src/themes/, and every theme and
// mode meets WCAG AA for its text and controls, computed from the token files themselves.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { THEMES } from "./theme";

const SRC = join(__dirname);
const THEME_DIR = join(SRC, "themes");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

describe("no hard-coded colours outside src/themes/", () => {
  it("finds no hex, rgb() or hsl() literal in components, styles or logic", () => {
    const literal = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix|color)\(/i;
    const offenders: string[] = [];
    for (const path of files(SRC)) {
      if (path.startsWith(THEME_DIR + sep) || !/\.(css|tsx?)$/.test(path) || /\.test\.tsx?$/.test(path)) continue;
      if (path === join(SRC, "graph", "tokens.ts")) continue; // it parses the theme's rgb() values for three.js
      readFileSync(path, "utf-8").split("\n").forEach((line, i) => {
        // SVG path data and `#` in prose aren't colours: only flag a literal that looks like one.
        // A `//` inside a URL (`https://`) isn't a comment, so only one at the line start or after a space is cut.
        // `new THREE.Color(…)` in src/graph/ is a constructor; what it's given is still checked.
        const code = line.replace(/(^|\s)\/\/.*$|\/\*.*?\*\//g, "$1").replace(/\bTHREE\.Color\(/g, "");
        if (literal.test(code)) offenders.push(`${relative(SRC, path)}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(offenders).toEqual([]);
  });
});

type RGBA = [number, number, number, number];

function parseColour(value: string): RGBA | null {
  const v = value.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v);
  if (hex) {
    const h = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join("") : hex[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1];
  }
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(v);
  if (rgb) {
    const [r, g, b, a = "1"] = rgb[1].split(",").map((s) => s.trim());
    return [Number(r), Number(g), Number(b), Number(a)];
  }
  return null;
}

/** `top` painted over an opaque `under`. */
const over = (top: RGBA, under: RGBA): RGBA => {
  const a = top[3];
  return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)).concat(1) as RGBA;
};

function luminance([r, g, b]: RGBA): number {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

const ratio = (a: RGBA, b: RGBA) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** Every custom property set by a `:root…` block, by selector. */
function blocks(css: string): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of clean.matchAll(/(:root(?:\[[^\]]+\])*)\s*\{([^}]*)\}/g)) {
    const props = out.get(m[1]) ?? new Map<string, string>();
    for (const d of m[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) props.set(d[1], d[2].trim());
    out.set(m[1], props);
  }
  return out;
}

function tokensFor(theme: string, mode: string): Map<string, string> {
  const base = blocks(readFileSync(join(THEME_DIR, "tokens.css"), "utf-8")).get(":root")!;
  const own = new Map<string, string>();
  for (const path of files(THEME_DIR).filter((p) => p.endsWith(".css"))) {
    const b = blocks(readFileSync(path, "utf-8")).get(`:root[data-theme="${theme}"][data-mode="${mode}"]`);
    b?.forEach((v, k) => own.set(k, v));
  }
  return new Map([...base, ...own]);
}

function colour(tokens: Map<string, string>, name: string): RGBA {
  let value = tokens.get(name);
  for (let i = 0; value?.startsWith("var(") && i < 10; i++) value = tokens.get(value.slice(4, -1).trim());
  const c = value ? parseColour(value) : null;
  if (!c) throw new Error(`${name} is not a colour: ${value}`);
  return c;
}

describe("WCAG AA contrast in every theme and mode", () => {
  it("reads each theme's own values (the check below isn't vacuous)", () => {
    expect(tokensFor("glass", "dark").get("--fg")).toBe("#F1F5F3");
    expect(tokensFor("glass", "light").get("--fg")).toBe("#0F2226");
    expect(tokensFor("neumorph", "light").get("--bg")).toBe("#E4E9F0");
    expect(tokensFor("bauhaus", "light").get("--bg")).toBe("#F2EDE4");
    expect(tokensFor("material", "dark").get("--bg")).toBe("#17120D");
    expect(tokensFor("aurora", "dark").get("--bg")).toBe("#070B14");
    const classic = tokensFor("classic", "dark");
    // Dividers are deliberately quiet: this pair is low, so the ratio maths sees real numbers.
    expect(ratio(colour(classic, "--border"), colour(classic, "--surface-solid"))).toBeLessThan(3);
    expect(ratio(colour(classic, "--fg"), colour(classic, "--surface-solid"))).toBeGreaterThan(10);
  });

  it("keeps Neumorphism text at 7:1+ and never uses Bauhaus yellow for text", () => {
    for (const mode of ["dark", "light"]) {
      const n = tokensFor("neumorph", mode);
      expect(ratio(colour(n, "--fg"), colour(n, "--surface"))).toBeGreaterThanOrEqual(7);
      expect(ratio(colour(n, "--muted"), colour(n, "--surface"))).toBeGreaterThanOrEqual(7);
      const b = tokensFor("bauhaus", mode);
      for (const token of ["--fg", "--muted", "--link", "--danger", "--on-accent", "--on-mark"]) {
        expect(b.get(token)?.toUpperCase()).not.toBe("#F0B90B");
      }
    }
  });

  for (const theme of THEMES) {
    for (const mode of theme.modes) {
      it(`${theme.id} ${mode}`, () => {
        const t = tokensFor(theme.id, mode);
        const c = (n: string) => colour(t, n);
        const backdrops = (t.get("--contrast-backdrops") ?? "none") === "none"
          ? [over(c("--bg"), [0, 0, 0, 1])]
          : t.get("--contrast-backdrops")!.split(/\s+/).map((v) => over(parseColour(v)!, [0, 0, 0, 1]));
        const failures: string[] = [];
        const check = (fg: string, bg: string, min: number) => {
          for (const back of backdrops) {
            const ground = over(c(bg), back);
            const r = ratio(over(c(fg), ground), ground);
            if (r < min) failures.push(`${fg} on ${bg}: ${r.toFixed(2)} < ${min}`);
          }
        };
        // Nested fills (inputs, code, cards, hover rows) sit on a panel, so they're checked over --surface.
        for (const fill of ["--surface-2", "--surface-hover", "--m3-container-high"].filter((n) => t.has(n))) {
          for (const back of backdrops) {
            const ground = over(c(fill), over(c("--surface"), back));
            for (const fg of ["--fg", "--muted", "--danger"]) {
              const r = ratio(over(c(fg), ground), ground);
              if (r < 4.5) failures.push(`${fg} on ${fill}: ${r.toFixed(2)} < 4.5`);
            }
          }
        }
        for (const bg of ["--surface", "--surface-solid", "--surface-read"]) {
          check("--fg", bg, 4.5);
          check("--muted", bg, 4.5);
          check("--link", bg, 4.5);
          check("--danger", bg, 4.5);
          check("--border-control", bg, 3); // control edges (WCAG 1.4.11)
          check("--focus", bg, 3);
          check("--accent", bg, 3);
        }
        check("--on-accent", "--accent", 4.5);
        check("--on-accent", "--accent-hover", 4.5);
        check("--tooltip-fg", "--tooltip-bg", 4.5);
        // Page tiles (Glassmorphism): a tint over a card over the backdrop, at rest and on hover.
        for (const tile of ["--tile-bg", "--tile-bg-hover"].filter((n) => t.has(n))) {
          for (const back of backdrops) {
            const ground = over(c(tile), over(c("--surface"), back));
            for (const [fg, min] of [["--fg", 4.5], ["--muted", 4.5], ["--focus", 3]] as const) {
              const r = ratio(over(c(fg), ground), ground);
              if (r < min) failures.push(`${fg} on ${tile}: ${r.toFixed(2)} < ${min}`);
            }
          }
          for (const back of backdrops) {
            const hovered = over(c("--tile-bg-hover"), over(c("--surface"), back));
            const edge = ratio(over(c("--border-control"), hovered), hovered);
            if (edge < 3) failures.push(`--border-control on --tile-bg-hover: ${edge.toFixed(2)} < 3`);
          }
        }
        for (const back of backdrops) {
          const mark = over(c("--mark"), over(c("--surface-2"), over(c("--surface-read"), back)));
          const markRatio = ratio(over(c("--on-mark"), mark), mark);
          if (markRatio < 4.5) failures.push(`--on-mark on --mark: ${markRatio.toFixed(2)}`);
        }
        expect(failures).toEqual([]);
      });
    }
  }
});
