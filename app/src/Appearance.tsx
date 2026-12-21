// The Appearance dialog (docs/plans/phase-7.md, "Settings dialog"): every change applies live and is saved at once.
import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  effectiveReduceMotion,
  effectiveReduceTransparency,
  getAppearance,
  setAppearance,
  subscribe,
  THEMES,
  type ModeChoice,
} from "./theme";

const MODES: { id: ModeChoice; label: string }[] = [
  { id: "system", label: "System" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];

export function AppearanceDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef<Element | null>(null);
  const a = useSyncExternalStore(subscribe, getAppearance);
  const theme = THEMES.find((t) => t.id === a.theme)!;
  const oneMode = theme.modes.length === 1;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      returnFocus.current = document.activeElement;
      // showModal traps focus and makes the rest of the app inert; older engines fall back to a plain open dialog.
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
    } else if (!open && dialog.open) {
      if (typeof dialog.close === "function") dialog.close();
      else dialog.removeAttribute("open");
    }
    if (!open && returnFocus.current instanceof HTMLElement) {
      returnFocus.current.focus();
      returnFocus.current = null;
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="appearance"
      aria-labelledby="appearance-title"
      onCancel={(e) => {
        e.preventDefault(); // Esc: close through React state, so focus goes back to the button
        onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        }
      }}
    >
      {open && (
        <div className="appearance-inner">
          <div className="appearance-head">
            <h2 id="appearance-title">Appearance</h2>
            <button type="button" className="btn" aria-label="Close appearance" onClick={onClose}>
              Done
            </button>
          </div>

          <fieldset>
            <legend>Theme</legend>
            <div className="theme-grid" role="radiogroup" aria-label="Theme">
              {THEMES.map((t) => (
                <label key={t.id} className={`theme-card swatch-${t.id}`}>
                  <span className="swatches" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                    <span />
                  </span>
                  <span className="theme-card-name">
                    <input
                      type="radio"
                      name="theme"
                      value={t.id}
                      checked={a.theme === t.id}
                      onChange={() => setAppearance({ theme: t.id })}
                    />
                    {t.name}
                  </span>
                  {t.modes.length === 1 && <span className="theme-note">{t.modes[0] === "dark" ? "Dark only" : "Light only"}</span>}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend>Mode</legend>
            <div className="mode-row" role="radiogroup" aria-label="Mode">
              {MODES.map((m) => (
                <label key={m.id} className="choice">
                  <input
                    type="radio"
                    name="mode"
                    value={m.id}
                    checked={a.mode === m.id}
                    onChange={() => setAppearance({ mode: m.id })}
                  />
                  {m.label}
                </label>
              ))}
            </div>
            {oneMode && <p className="appearance-hint">{theme.name} has a dark mode only, so it stays dark.</p>}
          </fieldset>

          <fieldset>
            <legend>Comfort</legend>
            <div className="check-row">
              <label>
                <input
                  type="checkbox"
                  checked={effectiveReduceTransparency(a)}
                  onChange={(e) => setAppearance({ reduceTransparency: e.target.checked })}
                />
                Reduce transparency
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={effectiveReduceMotion(a)}
                  onChange={(e) => setAppearance({ reduceMotion: e.target.checked })}
                />
                Reduce motion
              </label>
            </div>
            <p className="appearance-hint">Both follow Windows until you change them here.</p>
          </fieldset>
        </div>
      )}
    </dialog>
  );
}
