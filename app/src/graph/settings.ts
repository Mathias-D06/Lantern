// The graph's saved preferences, kept the way theme.ts keeps the appearance: what's shown is what's saved plus this
// run's launch flags, and a flag is never saved.
import { DEFAULT_STYLE, STYLES } from "./registry";
import { QUALITIES, type Quality } from "./types";

export interface GraphSettings {
  style: string;
  quality: "auto" | Quality;
  /** Where Auto has settled on this machine; it starts at High and only ever steps down (E6). */
  autoLevel: Quality;
  /** The user asked to keep this quality, so slow frames don't lower it. */
  pinned: boolean;
  /** The Pages list beside the graph. */
  pagesOpen: boolean;
}

export const DEFAULT_SETTINGS: GraphSettings = {
  style: DEFAULT_STYLE, quality: "auto", autoLevel: "high", pinned: false, pagesOpen: true,
};

const KEY = "lantern.graph";
const TEST_KEY = "lantern.test.graph"; // test runs never touch the real preference

let key = KEY;
let current = DEFAULT_SETTINGS;
let saved = DEFAULT_SETTINGS;
let loaded = false;
const listeners = new Set<() => void>();

const isStyle = (v: unknown): v is string => STYLES.some((s) => s.id === v);
const isQuality = (v: unknown): v is Quality => QUALITIES.includes(v as Quality);

/** A stored value that is missing, unreadable or from an older shape falls back field by field. */
export function parseSettings(text: string | null): GraphSettings {
  let raw: Record<string, unknown> | null = null;
  try {
    raw = JSON.parse(text ?? "null") as Record<string, unknown> | null;
  } catch {
    // unreadable: defaults
  }
  if (!raw || typeof raw !== "object") return DEFAULT_SETTINGS;
  const d = DEFAULT_SETTINGS;
  return {
    style: isStyle(raw.style) ? raw.style : d.style,
    quality: raw.quality === "auto" || isQuality(raw.quality) ? raw.quality : d.quality,
    autoLevel: isQuality(raw.autoLevel) && QUALITIES.indexOf(raw.autoLevel) <= QUALITIES.indexOf(d.autoLevel) ? raw.autoLevel : d.autoLevel, // never above High by itself
    pinned: raw.pinned === true,
    pagesOpen: raw.pagesOpen !== false,
  };
}

function load() {
  loaded = true;
  try {
    current = saved = parseSettings(localStorage.getItem(key));
  } catch {
    current = saved = DEFAULT_SETTINGS;
  }
}

export function getSettings(): GraphSettings {
  if (!loaded) load();
  return current;
}

export const levelOf = (s: GraphSettings): Quality => (s.quality === "auto" ? s.autoLevel : s.quality);

export function subscribeSettings(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Applies a change at once; `save: false` lasts for this run only. */
export function setSettings(patch: Partial<GraphSettings>, { save = true } = {}) {
  current = { ...getSettings(), ...patch };
  if (save) {
    saved = { ...saved, ...patch };
    try {
      localStorage.setItem(key, JSON.stringify(saved));
    } catch {
      // storage full or blocked: the change still applies for this run
    }
  }
  listeners.forEach((l) => l());
}

/** Test mode keeps its own saved settings; launch flags apply on top without being saved. */
export function startGraphSession(info: { test_mode: boolean; graph_style?: string | null; quality?: string | null }) {
  if (info.test_mode) key = TEST_KEY;
  load();
  const patch: Partial<GraphSettings> = {};
  if (isStyle(info.graph_style)) patch.style = info.graph_style;
  if (info.quality === "auto" || isQuality(info.quality)) patch.quality = info.quality;
  setSettings(patch, { save: false });
}

/** For tests: forget the in-memory state. */
export function resetSettingsForTests() {
  key = KEY;
  current = saved = DEFAULT_SETTINGS;
  loaded = false;
  listeners.clear();
}
