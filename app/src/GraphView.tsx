import { useEffect, useMemo, useRef, useState } from "react";
import ForceGraph3D, { type ForceGraph3DInstance } from "3d-force-graph";
import { escapeHtml } from "./escape";
import type { Graph, GraphNode } from "./vault";
import { visibleGraph } from "./wiki";

// Okabe–Ito colour-blind safe palette (app/DESIGN.md).
const PALETTE = [
  "#E69F00",
  "#56B4E9",
  "#009E73",
  "#F0E442",
  "#0072B2",
  "#D55E00",
  "#CC79A7",
  "#999999",
];

function paletteIndex(index: number): number {
  return ((index % PALETTE.length) + PALETTE.length) % PALETTE.length;
}

function paletteColor(index: number): string {
  return PALETTE[paletteIndex(index)];
}

function hashUnit(str: string, seed: number): number {
  let h = (2166136261 ^ seed) >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h / 0xffffffff;
}

function seededCoords(id: string): { x: number; y: number; z: number } {
  return {
    x: (hashUnit(id, 1) - 0.5) * 200,
    y: (hashUnit(id, 2) - 0.5) * 200,
    z: (hashUnit(id, 3) - 0.5) * 200,
  };
}

export interface GraphViewProps {
  graph: Graph;
  testMode: boolean;
  selectedSlug: string | null;
  onSelectPage: (slug: string) => void;
}

export function GraphView({ graph, testMode, selectedSlug, onSelectPage }: GraphViewProps) {
  const [showSummaries, setShowSummaries] = useState(false);
  const [colourByGroup, setColourByGroup] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const fgRef = useRef<ForceGraph3DInstance | null>(null);
  const wakeRef = useRef<(restart: boolean) => void>(() => {});
  const onSelectRef = useRef(onSelectPage);
  onSelectRef.current = onSelectPage;

  const clusterNames = useMemo(
    () => new Map(graph.clusters.map((c) => [c.id, c.name])),
    [graph.clusters],
  );

  const groupIndex = useMemo(() => {
    const names = new Set<string>(graph.groups.map((g) => g.name));
    for (const n of graph.nodes) names.add(n.group);
    const sorted = [...names].sort((a, b) => a.localeCompare(b));
    return new Map(sorted.map((name, i) => [name, i]));
  }, [graph]);

  const sortedNodes = useMemo(() => {
    return visibleGraph(graph, showSummaries).nodes.sort(
      (a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id),
    );
  }, [graph, showSummaries]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const readBg = () =>
      getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() || "#0F172A";

    const fg = new ForceGraph3D(el);
    fg
      .backgroundColor(readBg())
      .nodeId("id")
      .nodeLabel((node) => escapeHtml((node as GraphNode).title ?? ""))
      .linkLabel(() => "") // the default reads link.name into an HTML tooltip (code review C5)
      .nodeVal((node) => Math.max(1, ((node as GraphNode).links_in ?? 0) + 1))
      .onNodeClick((node) => {
        const id = (node as GraphNode).id;
        if (id) onSelectRef.current(id);
      })
      .cooldownTicks(100)
      .onEngineStop(() => {
        settled = true;
        sleepSoon();
      })
      .showNavInfo(false);

    // The render loop runs every frame even when nothing moves (42 % of a core idle, Phase 7):
    // pause it once the layout has settled and the user has stopped interacting, wake it on input.
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sleepSoon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (settled) fg.pauseAnimation();
      }, 2000);
    };
    const wake = () => {
      fg.resumeAnimation();
      sleepSoon();
    };
    wakeRef.current = (restart) => {
      if (restart) settled = false; // a new layout runs until onEngineStop again
      wake();
    };
    const inputs = ["pointerdown", "pointermove", "wheel", "keydown"] as const;
    for (const name of inputs) el.addEventListener(name, wake, { passive: true });

    const syncSize = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        fg.width(el.clientWidth).height(el.clientHeight);
        wake();
      }
    };
    syncSize();

    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(syncSize);
      observer.observe(el);
    }

    const mql =
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-color-scheme: light)")
        : null;
    const onSchemeChange = () => {
      fg.backgroundColor(readBg());
      wake();
    };
    mql?.addEventListener?.("change", onSchemeChange);

    fgRef.current = fg;
    return () => {
      mql?.removeEventListener?.("change", onSchemeChange);
      observer?.disconnect();
      clearTimeout(timer);
      for (const name of inputs) el.removeEventListener(name, wake);
      fg._destructor();
      fgRef.current = null;
    };
  }, []);

  useEffect(() => {
    const fg = fgRef.current;
    if (!fg) return;
    const data = visibleGraph(graph, showSummaries);
    const nodes = testMode
      ? data.nodes.map((n) => ({ ...n, ...seededCoords(n.id) }))
      : data.nodes;
    wakeRef.current(true); // new data restarts the layout
    fg.cooldownTicks(100).graphData({ nodes, links: data.links });
  }, [graph, showSummaries, testMode]);

  useEffect(() => {
    const fg = fgRef.current;
    if (!fg) return;
    fg.nodeColor((node) => {
      const n = node as GraphNode;
      const idx = colourByGroup ? (groupIndex.get(n.group) ?? 0) : n.cluster;
      return paletteColor(idx);
    });
    wakeRef.current(false); // repaint once with the new colours
  }, [colourByGroup, groupIndex]);

  return (
    <div className="graph-view">
      <section className="pages-sidebar" aria-label="Pages">
        <div className="pages-sidebar-header">
          <h2 className="pages-sidebar-title">Pages</h2>
          <div className="graph-controls">
            <button
              type="button"
              aria-label="Show summaries"
              aria-pressed={showSummaries}
              className={showSummaries ? "btn btn-active" : "btn"}
              onClick={() => setShowSummaries((v) => !v)}
            >
              Show summaries
            </button>
            <button
              type="button"
              aria-label="Colour by group"
              aria-pressed={colourByGroup}
              className={colourByGroup ? "btn btn-active" : "btn"}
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
                    className={`colour-dot palette-${paletteIndex(idx)}`}
                    aria-hidden="true"
                  />
                  {cue}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <div className="graph-canvas-wrap">
        <div className="graph-canvas" ref={containerRef} />
      </div>
    </div>
  );
}
