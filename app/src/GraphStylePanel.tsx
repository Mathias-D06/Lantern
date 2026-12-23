// The style picker (docs/plans/phase-9.md): applied live and saved at once. Not a modal, so the graph stays in view.
import { useEffect, useRef, useSyncExternalStore } from "react";
import { getSettings, levelOf, setSettings, subscribeSettings } from "./graph/settings";
import { STYLES, styleInfo } from "./graph/registry";
import { QUALITIES, type Quality } from "./graph/types";
import { effectiveReduceMotion, getAppearance, setAppearance, shownMode, subscribe, THEMES } from "./theme";

const QUALITY_NAMES: Record<Quality, string> = { low: "Low", medium: "Medium", high: "High", ultra: "Ultra", extreme: "Extreme" };
export const qualityName = (q: Quality) => QUALITY_NAMES[q];

interface Props {
  stats: boolean;
  onStats: (on: boolean) => void;
  onClose: () => void;
}

export function GraphStylePanel({ stats, onStats, onClose }: Props) {
  const s = useSyncExternalStore(subscribeSettings, getSettings);
  const appearance = useSyncExternalStore(subscribe, getAppearance);
  const info = styleInfo(s.style);
  const suggested = THEMES.find((t) => t.id === info.theme)!;
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    ref.current?.querySelector<HTMLInputElement>("input:checked")?.focus();
  }, []);

  return (
    <div
      ref={ref}
      id="graph-style-panel"
      className="graph-panel"
      role="dialog"
      aria-label="Graph style"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation(); // Esc closes this panel first, then focus mode
        onClose();
      }}
    >
      <div className="graph-panel-head">
        <h2>Graph style</h2>
        <button type="button" className="btn" aria-label="Close graph style" onClick={onClose}>
          Done
        </button>
      </div>

      <div className="style-list" role="radiogroup" aria-label="Style">
        {STYLES.map((style) => (
          <label key={style.id} className="choice style-choice">
            <input
              type="radio"
              name="graph-style"
              value={style.id}
              checked={s.style === style.id}
              onChange={() => setSettings({ style: style.id })}
            />
            <span>
              <span className="style-name">
                {style.name}
                {style.darkOnly && <span className="theme-note">Dark only</span>}
              </span>
              <span className="style-note">{style.description}</span>
            </span>
          </label>
        ))}
      </div>
      {info.darkOnly && shownMode() === "light" && (
        <p className="appearance-hint">{info.name} has no light version, so the graph stays dark.</p>
      )}
      <div className="style-suggestion">
        {appearance.theme === suggested.id ? (
          <p className="appearance-hint">You&apos;re using its suggested theme, {suggested.name}.</p>
        ) : (
          <>
            <p className="appearance-hint">Suggested theme: {suggested.name}</p>
            <button type="button" className="btn" onClick={() => setAppearance({ theme: suggested.id })}>
              Use {suggested.name}
            </button>
          </>
        )}
      </div>

      <fieldset>
        <legend>Quality</legend>
        <div className="mode-row" role="radiogroup" aria-label="Quality">
          {(["auto", ...QUALITIES] as const).map((q) => (
            <label key={q} className="choice">
              <input
                type="radio"
                name="graph-quality"
                value={q}
                checked={s.quality === q}
                // Choosing Auto again measures this computer afresh.
                onChange={() => setSettings({ quality: q, pinned: false, ...(q === "auto" ? { autoLevel: "high" as const } : {}) })}
              />
              {q === "auto" ? "Auto" : qualityName(q)}
            </label>
          ))}
        </div>
        {s.quality === "extreme" && <p className="appearance-hint">Film-level detail. Needs a strong graphics card.</p>}
        {s.quality === "auto" && <p className="appearance-hint">Auto is using {qualityName(levelOf(s))} on this computer.</p>}
      </fieldset>

      <div className="check-row">
        <label>
          <input
            type="checkbox"
            checked={effectiveReduceMotion(appearance)}
            onChange={(e) => setAppearance({ reduceMotion: e.target.checked })}
          />
          Reduce motion
        </label>
        <label>
          <input type="checkbox" checked={stats} onChange={(e) => onStats(e.target.checked)} />
          Show frame rate
        </label>
      </div>

      <section className="graph-credits" aria-label="Credits">
        <h3>Credits</h3>
        <p>Constellations: lines after the charts by the IAU and Sky &amp; Telescope (CC BY 3.0); data from d3-celestial, © 2015 Olaf Frohn (BSD).</p>
        <p>Chinese star figures: Karrie Berglund, Sun Shuwei and the Stellarium team (CC BY-SA 4.0), adapted.</p>
      </section>
    </div>
  );
}
