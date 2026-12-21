// Appearance: theme, light/dark mode, reduce transparency, reduce motion (docs/plans/phase-7.md).
// The choice lives on <html> as data attributes; every colour, font, radius, shadow and duration is a CSS token
// in src/themes/, so switching is one attribute change, live, with no restart.

export type Mode = "light" | "dark";
export type ModeChoice = "system" | Mode;
export type ThemeId = string;

export interface ThemeInfo {
  id: ThemeId;
  name: string;
  /** The first mode is used when the wanted one isn't offered. */
  modes: readonly Mode[];
}

export const THEMES: readonly ThemeInfo[] = [
  { id: "classic", name: "Classic", modes: ["dark", "light"] },
  { id: "glass", name: "Glassmorphism", modes: ["dark", "light"] },
  { id: "neumorph", name: "Neumorphism", modes: ["dark", "light"] },
  { id: "bauhaus", name: "Bauhaus", modes: ["dark", "light"] },
  { id: "material", name: "Material 3 Expressive", modes: ["dark", "light"] },
  { id: "aurora", name: "Aurora", modes: ["dark"] },
];

export interface Appearance {
  theme: ThemeId;
  mode: ModeChoice;
  /** null follows the system setting. */
  reduceTransparency: boolean | null;
  reduceMotion: boolean | null;
}

export const DEFAULT_APPEARANCE: Appearance = { theme: "classic", mode: "system", reduceTransparency: null, reduceMotion: null };
export const THEME_EVENT = "lantern-themechange";

const KEY = "lantern.appearance";
const TEST_KEY = "lantern.test.appearance"; // test runs never touch the real preference

let key = KEY;
let current: Appearance = DEFAULT_APPEARANCE; // what's shown: saved, plus this run's launch flags
let saved: Appearance = DEFAULT_APPEARANCE; // what's stored: a flag never gets here unless the user changes it
let listening = false;
const listeners = new Set<() => void>();

const isTheme = (v: unknown): v is ThemeId => THEMES.some((t) => t.id === v);
const isModeChoice = (v: unknown): v is ModeChoice => v === "system" || v === "light" || v === "dark";
const flag = (v: unknown) => (typeof v === "boolean" ? v : null);

/** A stored value that is missing, unreadable or from an older shape falls back field by field. */
export function parseAppearance(text: string | null): Appearance {
  try {
    const raw = JSON.parse(text ?? "null") as Record<string, unknown> | null;
    if (!raw || typeof raw !== "object") return DEFAULT_APPEARANCE;
    return {
      theme: isTheme(raw.theme) ? raw.theme : DEFAULT_APPEARANCE.theme,
      mode: isModeChoice(raw.mode) ? raw.mode : DEFAULT_APPEARANCE.mode,
      reduceTransparency: flag(raw.reduceTransparency),
      reduceMotion: flag(raw.reduceMotion),
    };
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

const media = (q: string) => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(q).matches;

/** The mode actually shown: the system's when asked, and the theme's own when it has only one. */
export function effectiveMode(a: Appearance): Mode {
  const wanted: Mode = a.mode === "system" ? (media("(prefers-color-scheme: light)") ? "light" : "dark") : a.mode;
  const modes = THEMES.find((t) => t.id === a.theme)?.modes ?? ["dark"];
  return modes.includes(wanted) ? wanted : modes[0];
}

export const effectiveReduceMotion = (a: Appearance) => a.reduceMotion ?? media("(prefers-reduced-motion: reduce)");
export const effectiveReduceTransparency = (a: Appearance) =>
  a.reduceTransparency ?? (media("(prefers-reduced-transparency: reduce)") || media("(prefers-contrast: more)"));

function paint() {
  const root = document.documentElement;
  root.dataset.theme = current.theme;
  root.dataset.mode = effectiveMode(current);
  root.dataset.transparency = effectiveReduceTransparency(current) ? "reduce" : "full";
  root.dataset.motion = effectiveReduceMotion(current) ? "reduce" : "full";
  window.dispatchEvent(new Event(THEME_EVENT));
  listeners.forEach((l) => l());
}

export const getAppearance = () => current;
export const shownMode = (): Mode => (document.documentElement.dataset.mode === "light" ? "light" : "dark");

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Applies a change live; `save: false` is for a launch flag, which lasts only for that run. */
export function setAppearance(patch: Partial<Appearance>, { save = true } = {}) {
  current = { ...current, ...patch };
  if (save) {
    saved = { ...saved, ...patch };
    try {
      localStorage.setItem(key, JSON.stringify(saved));
    } catch {
      // storage full or blocked: the change still applies for this run
    }
  }
  paint();
}

function read(): Appearance {
  try {
    return parseAppearance(localStorage.getItem(key));
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

function syncHidden() {
  document.documentElement.dataset.hidden = document.hidden ? "true" : "false";
}

/** Before the first render, so the app never flashes the wrong theme. */
export function initAppearance() {
  current = saved = read();
  paint();
  syncHidden();
  if (!listening) {
    listening = true;
    document.addEventListener("visibilitychange", syncHidden);
    // System changes (dark mode, reduced motion) apply live when the setting follows the system.
    const queries = ["(prefers-color-scheme: light)", "(prefers-reduced-motion: reduce)",
      "(prefers-reduced-transparency: reduce)", "(prefers-contrast: more)"];
    for (const q of queries) {
      if (typeof window.matchMedia === "function") window.matchMedia(q).addEventListener?.("change", paint);
    }
  }
}

/** Test mode keeps its own saved appearance; launch flags apply on top without being saved. */
export function startSession(info: { test_mode: boolean; theme?: string | null; mode?: string | null }) {
  if (info.test_mode && key !== TEST_KEY) {
    key = TEST_KEY;
    current = saved = read();
  }
  const patch: Partial<Appearance> = {};
  if (isTheme(info.theme)) patch.theme = info.theme;
  if (info.mode === "light" || info.mode === "dark") patch.mode = info.mode;
  setAppearance(patch, { save: false });
}

/** The value of a CSS token on <html>, for code that paints outside CSS (the 3D graph). */
export function token(name: string, fallback: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

/** For tests: forget the in-memory state. */
export function resetAppearanceForTests() {
  key = KEY;
  current = saved = DEFAULT_APPEARANCE;
  listeners.clear();
}
