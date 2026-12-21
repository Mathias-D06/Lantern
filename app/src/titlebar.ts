// The native Windows title bar follows the theme's light or dark mode (docs/plans/phase-7.md, "Title bar").
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Mode } from "./theme";

export function syncTitleBar(mode: Mode) {
  try {
    void getCurrentWindow().setTheme(mode).catch(() => {});
  } catch {
    // not running inside Tauri (tests, a plain browser): nothing to sync
  }
}
