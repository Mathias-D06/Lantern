import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { GraphEngine } from "./graph/engine";
import { dayIn, groupNames, prepare, shownAt, wholeOf } from "./graph/data";
import { FEATURES } from "./graph/features";
import { FALLBACK_STYLE, styleInfo } from "./graph/registry";
import { getSettings, levelOf, setSettings, subscribeSettings } from "./graph/settings";
import type { Note, Quality } from "./graph/types";
import { GraphList } from "./GraphList";
import { GraphStylePanel, qualityName } from "./GraphStylePanel";
import { GraphTimeline } from "./GraphTimeline";
import type { Graph } from "./vault";
import { visibleGraph } from "./wiki";

// Node colours are the theme's --palette-N (clusters) and --group-N (groups) tokens, Okabe–Ito in Classic.
const PALETTE_SIZE = 8;
const paletteIndex = (index: number) => ((index % PALETTE_SIZE) + PALETTE_SIZE) % PALETTE_SIZE;

// Median frame gap above which Auto drops a preset (E6). A chosen preset gets more room: its own limit in FEATURES.
const AUTO_LIMIT_MS = 24;

export interface GraphViewProps {
  graph: Graph;
  testMode: boolean;
  selectedSlug: string | null;
  onSelectPage: (slug: string) => void;
  /** Focus mode hides everything but the map (and an open page); App hides the top bar. */
  focusMode?: boolean;
  onFocusMode?: (on: boolean) => void;
}

type Notice = { kind: "flat" } | { kind: "plain" } | { kind: "slower"; from: Quality; to: Quality };

/** "Orion · salt-ferry", or "salt-ferry · invented": the cluster's own name stands out. */
function LegendText({ name, note }: { name: string; note?: Note }) {
  if (!note) return <span>{name}</span>;
  if (note.invented) return <span><b>{name}</b> · invented</span>;
  return <span><span className="legend-note">{note.name}</span> · <b>{name}</b></span>;
}

export function GraphView({ graph, testMode, selectedSlug, onSelectPage, focusMode = false, onFocusMode }: GraphViewProps) {
  const [showSummaries, setShowSummaries] = useState(false);
  const [colourByGroup, setColourByGroup] = useState(false);
  const [listView, setListView] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [dayWanted, setDay] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [building, setBuilding] = useState<string | null>(null);
  const [stats, setStats] = useState(false);
  const [pointed, setPointed] = useState("");
  const settings = useSyncExternalStore(subscribeSettings, getSettings);
  const stageRef = useRef<HTMLDivElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const statsRef = useRef<HTMLParagraphElement>(null);
  const styleButtonRef = useRef<HTMLButtonElement>(null);
  const engineRef = useRef<GraphEngine | null>(null);
  const onSelectRef = useRef(onSelectPage);
  onSelectRef.current = onSelectPage;

  const clusterNames = useMemo(() => new Map(graph.clusters.map((c) => [c.id, c.name])), [graph.clusters]);
  const groups = useMemo(() => groupNames(graph), [graph]);
  const groupIndex = useMemo(() => new Map(groups.map((name, i) => [name, i])), [groups]);

  // The vault is read again on every window focus. The same content must not restart the graph, so what the engine
  // gets changes only when the content does (plan review E20).
  const visible = useMemo(() => visibleGraph(graph, showSummaries), [graph, showSummaries]);
  const content = useMemo(() => JSON.stringify([graph.nodes, graph.links, graph.clusters, groups]), [graph, groups]);
  const whole = useMemo(() => wholeOf(graph), [content]);
  const data = useMemo(() => prepare(visible, graph.clusters, groups, whole), [whole, showSummaries]);
  const day = dayIn(data, dayWanted);

  const sortedNodes = useMemo(
    () => [...visible.nodes].sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id)),
    [visible],
  );

  // --- The engine: made with the map, gone with it ---
  useEffect(() => {
    if (listView) return;
    const engine = new GraphEngine(stageRef.current!, labelsRef.current!, getSettings().style, {
      onOpen: (id) => onSelectRef.current(id),
      onPoint: (id) => setPointed(id ?? ""),
      onFallback: () => setNotice({ kind: "flat" }),
      onPlain: () => setNotice({ kind: "plain" }),
      onBuilding: setBuilding,
      onSlow: (from, to) => {
        // Auto remembers where it settled; a preset the user chose comes back next time.
        if (getSettings().quality === "auto") setSettings({ autoLevel: to });
        else setSettings({ quality: to }, { save: false });
        setNotice({ kind: "slower", from, to });
      },
      onStats: (text) => {
        if (statsRef.current) statsRef.current.textContent = text;
      },
    });
    engineRef.current = engine;
    if (testMode) Object.assign(window, { __lanternGraph: engine, __lantern: { step: engine.step } });
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [listView, testMode]);

  useEffect(() => {
    setNotice(null);
    engineRef.current?.setStyle(settings.style);
  }, [settings.style, listView, testMode]);
  useEffect(() => {
    const limit = settings.pinned ? null : settings.quality === "auto" ? AUTO_LIMIT_MS : FEATURES[settings.quality].limit;
    engineRef.current?.setQuality(levelOf(settings), limit);
  }, [settings, listView, testMode]);
  useEffect(() => engineRef.current?.setColourMode(colourByGroup ? "group" : "cluster"), [colourByGroup, listView, testMode]);
  useEffect(() => engineRef.current?.setStats(stats), [stats, listView, testMode]);
  useEffect(() => engineRef.current?.setFilm(focusMode), [focusMode, listView, testMode]);
  useEffect(() => engineRef.current?.setDay(day), [day, listView, testMode]);
  useEffect(() => engineRef.current?.setData(data), [data, listView, testMode]);
  useEffect(() => engineRef.current?.select(selectedSlug), [selectedSlug, listView, testMode]);

  // Choosing a page the timeline hasn't reached yet ends the cut, so there's something to fly to.
  useEffect(() => {
    const i = selectedSlug === null ? undefined : data.index.get(selectedSlug);
    if (i !== undefined) setDay((d) => (d !== null && i >= shownAt(data, d).nodes ? null : d));
  }, [selectedSlug, data]);

  // --- Focus mode ---
  // The button that was pressed goes away, so the keyboard goes back to the map.
  const leaveFocusMode = useCallback(() => {
    stageRef.current?.focus();
    onFocusMode?.(false);
  }, [onFocusMode]);
  useEffect(() => {
    if (!focusMode) return;
    setPanelOpen(false);
    stageRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation(); // Esc leaves focus mode before it does anything else
      leaveFocusMode();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [focusMode, leaveFocusMode]);

  const closePanel = useCallback(() => {
    setPanelOpen(false);
    styleButtonRef.current?.focus();
  }, []);

  // Hiding the Pages list removes the button that did it, and so does showing it: the keyboard goes to the other one.
  const followPages = useRef(false);
  const pagesButton = useCallback((el: HTMLButtonElement | null) => {
    if (el && followPages.current) el.focus();
    if (el) followPages.current = false;
  }, []);
  const showPages = (pagesOpen: boolean) => {
    followPages.current = true;
    setSettings({ pagesOpen });
  };

  const summariesButton = (
    <button type="button" aria-label="Show summaries" aria-pressed={showSummaries} className="btn toggle" onClick={() => setShowSummaries((v) => !v)}>
      Show summaries
    </button>
  );

  const legend = useMemo(() => {
    if (colourByGroup) return groups.map((name, i) => ({ name, cls: `group-${paletteIndex(i)}` }));
    const notes = styleInfo(settings.style).notes?.(data.whole);
    return graph.clusters.map((c) => ({ name: c.name, cls: `palette-${paletteIndex(c.id)}`, note: notes?.get(c.id) }));
  }, [colourByGroup, groups, graph.clusters, settings.style, data.whole]);

  const canPlay = data.days.length > 1;
  const pointedNode = data.nodes[data.index.get(pointed) ?? -1];
  const showList = settings.pagesOpen && !listView && !focusMode;

  return (
    <div className={focusMode ? "graph-view graph-view-focus" : "graph-view"}>
      {showList && (
        <section className="pages-sidebar" aria-label="Pages">
          <div className="pages-sidebar-header">
            <div className="pages-sidebar-top">
              <h2 className="pages-sidebar-title">Pages</h2>
              <button ref={pagesButton} type="button" className="btn" aria-label="Hide pages" onClick={() => showPages(false)}>
                Hide
              </button>
            </div>
            <div className="graph-controls">
              {summariesButton}
              <button
                type="button"
                aria-label="Colour by group"
                aria-pressed={colourByGroup}
                className="btn toggle"
                onClick={() => setColourByGroup((v) => !v)}
              >
                Colour by group
              </button>
            </div>
          </div>
          <ul className="pages-list">
            {sortedNodes.map((node) => {
              const idx = colourByGroup ? (groupIndex.get(node.group) ?? 0) : node.cluster;
              const cue = colourByGroup
                ? node.group
                : (clusterNames.get(node.cluster) ?? `Cluster ${node.cluster}`);
              const selected = selectedSlug === node.id;
              return (
                <li
                  key={node.id}
                  className={selected ? "pages-row pages-row-selected" : "pages-row"}
                >
                  <button
                    type="button"
                    className="pages-row-btn"
                    aria-current={selected ? "page" : undefined}
                    onClick={() => onSelectPage(node.id)}
                  >
                    {node.title}
                  </button>
                  <span className="pages-row-meta">
                    <span
                      className={`colour-dot ${colourByGroup ? "group" : "palette"}-${paletteIndex(idx)}`}
                      aria-hidden="true"
                    />
                    {cue}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <div className="graph-main">
        {!focusMode && (
          <div className="graph-toolbar" role="group" aria-label="Graph">
            {!settings.pagesOpen && !listView && (
              <button ref={pagesButton} type="button" className="btn show-pages" aria-label="Show pages" onClick={() => showPages(true)}>
                Pages
              </button>
            )}
            <div className="graph-switch" role="group" aria-label="Show the graph as">
              <button type="button" className={listView ? "btn" : "btn btn-active"} aria-label="Map" aria-pressed={!listView} onClick={() => setListView(false)}>
                Map
              </button>
              <button
                type="button"
                className={listView ? "btn btn-active" : "btn"}
                aria-label="List"
                aria-pressed={listView}
                onClick={() => {
                  setListView(true);
                  setPanelOpen(false);
                }}
              >
                List
              </button>
            </div>
            <div className="topbar-spacer" />
            {listView && summariesButton}
            {!listView && (
              <>
                <button
                  type="button"
                  className="btn"
                  aria-label="Timeline"
                  aria-pressed={day !== null}
                  aria-disabled={!canPlay || undefined}
                  title={canPlay ? undefined : "Every page was created on the same day"}
                  onClick={() => canPlay && setDay(day === null ? data.days[data.days.length - 1] : null)}
                >
                  Timeline
                </button>
                <button
                  ref={styleButtonRef}
                  type="button"
                  className="btn"
                  aria-label="Graph style"
                  aria-expanded={panelOpen}
                  aria-controls="graph-style-panel"
                  onClick={() => setPanelOpen((v) => !v)}
                >
                  Style: {styleInfo(settings.style).name}
                </button>
                {onFocusMode && (
                  <button type="button" className="btn" aria-label="Focus mode" title="Hide everything but the graph (F)" onClick={() => onFocusMode(true)}>
                    Focus
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {listView ? (
          <GraphList nodes={visible.nodes} clusterNames={clusterNames} selectedSlug={selectedSlug} onSelectPage={onSelectPage} />
        ) : (
          <div className="graph-canvas-wrap">
            <div
              className="graph-canvas"
              ref={stageRef}
              tabIndex={0}
              role="application"
              aria-label={`Map of ${data.nodes.length} pages. The List button shows the same pages as a table.`}
              aria-describedby="graph-keys"
              onKeyDown={(e) => {
                if (e.ctrlKey || e.altKey || e.metaKey) return;
                if (e.key.toLowerCase() === "f" && onFocusMode) onFocusMode(!focusMode);
                else if (!engineRef.current?.key(e.key, e.shiftKey)) return;
                e.preventDefault();
              }}
            />
            <div className="graph-labels" ref={labelsRef} aria-hidden="true" />
            <p id="graph-keys" className="graph-keys">
              Arrows turn · + − zoom · 0 resets · N P next page · Enter opens · Shift + arrows push · B pulse{onFocusMode ? " · F focus" : ""}
            </p>
            <p className="sr-only" aria-live="polite">{pointedNode ? pointedNode.title : ""}</p>
            {building && <p className="graph-building" role="status">Preparing {building}…</p>}
            {data.nodes.length === 0 && (
              <div className="graph-empty" role="status">
                <p>No pages to draw yet.</p>
              </div>
            )}
            {!focusMode && (
              <>
                <ul className="graph-legend" aria-label={colourByGroup ? "Group colours" : "Cluster colours"}>
                  {legend.map((item) => (
                    <li key={item.name}>
                      <span className={`colour-dot ${item.cls}`} aria-hidden="true" />
                      <LegendText {...item} />
                    </li>
                  ))}
                  {selectedSlug && (
                    <li>
                      <span className="colour-dot legend-selected" aria-hidden="true" />
                      Open page
                    </li>
                  )}
                </ul>
                <div className="graph-zoom" role="group" aria-label="Zoom">
                  <button type="button" className="btn icon-btn" aria-label="Zoom in" onClick={() => engineRef.current?.zoom(0.7)}>+</button>
                  <button type="button" className="btn icon-btn" aria-label="Zoom out" onClick={() => engineRef.current?.zoom(1 / 0.7)}>−</button>
                  <button type="button" className="btn" aria-label="Reset view" onClick={() => engineRef.current?.home()}>Reset</button>
                </div>
              </>
            )}
            {focusMode && (
              <button type="button" className="btn focus-exit" aria-label="Leave focus mode" onClick={leaveFocusMode}>
                Leave focus (Esc)
              </button>
            )}
            {notice && (
              <div className="graph-notice" role="status">
                {notice.kind === "flat" ? (
                  <p>3D graphics couldn&apos;t start, so this is the {styleInfo(FALLBACK_STYLE).name.toLowerCase()}.</p>
                ) : notice.kind === "plain" ? (
                  <p>Running without WebGPU: it looks the same, but styles take longer to start.</p>
                ) : (
                  <p>The graph was running slowly, so quality went from {qualityName(notice.from)} to {qualityName(notice.to)}.</p>
                )}
                <div className="notice-actions">
                  {notice.kind === "flat" && (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        setNotice(null);
                        engineRef.current?.setStyle(settings.style);
                      }}
                    >
                      Try again
                    </button>
                  )}
                  {notice.kind === "slower" && (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        setSettings({ quality: notice.from, pinned: true });
                        setNotice(null);
                      }}
                    >
                      Keep {qualityName(notice.from)}
                    </button>
                  )}
                  <button type="button" className="btn" aria-label="Dismiss notice" onClick={() => setNotice(null)}>
                    OK
                  </button>
                </div>
              </div>
            )}
            {stats && <p className="graph-stats" ref={statsRef} aria-label="Frame rate" />}
            {panelOpen && <GraphStylePanel stats={stats} onStats={setStats} onClose={closePanel} />}
          </div>
        )}
        {day !== null && !focusMode && !listView && (
          <GraphTimeline data={data} day={day} onDay={setDay} onClose={() => {
            stageRef.current?.focus();
            setDay(null);
          }} />
        )}
      </div>
    </div>
  );
}
