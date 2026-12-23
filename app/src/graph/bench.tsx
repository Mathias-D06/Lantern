// The speed page (docs/plans/phase-10.md, "Speed"): `lantern.exe --test-mode --graph-bench` runs invented pages through
// every style and preset and shows what each cost. It never opens a vault. --graph-style and --quality narrow it down.
import { useEffect, useRef, useState } from "react";
import { logLine, type VaultInfo } from "../vault";
import { groupNames, prepare } from "./data";
import { GraphEngine } from "./engine";
import { inventGraph } from "./invent";
import { STYLES } from "./registry";
import { QUALITIES, type Quality } from "./types";

const PAGES = 1500;
const SETTLE_MS = 1600;
const MEASURE_MS = 3000;
const BUILD_MS = 30_000;

interface Row {
  style: string;
  quality: Quality;
  /** Medians in ms; gpu is null for a style without a GPU timer. */
  gpu: number | null;
  gap: number | null;
  canvas: string;
  backend: string;
  note?: string;
}

const median = (v: number[]) => (v.length ? +[...v].sort((a, b) => a - b)[v.length >> 1].toFixed(1) : null);
const frame = () => new Promise<number>((r) => requestAnimationFrame(r));

export default function GraphBench({ info }: { info: VaultInfo }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [now, setNow] = useState("Starting…");
  const [done, setDone] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let stopped = false;
    let fell = false;
    const stage = stageRef.current!;
    const styles = STYLES.filter((s) => !info.graph_style || s.id === info.graph_style);
    const levels = QUALITIES.filter((q) => !info.quality || q === info.quality);
    const none = () => {};
    const engine = new GraphEngine(stage, labelsRef.current!, styles[0]?.id ?? "", {
      onOpen: none, onPoint: none, onSlow: none, onPlain: none, onBuilding: none, onStats: none, onFallback: () => (fell = true),
    });

    const measure = async (style: string, quality: Quality): Promise<Row> => {
      fell = false;
      engine.setQuality(quality, null); // null: no preset or resolution is lowered while it's being measured
      engine.setStyle(style);
      const t0 = performance.now();
      const ready = () => stage.dataset.state === "ready" && stage.dataset.style === style && stage.dataset.quality === quality;
      do await frame(); while (!stopped && !fell && !ready() && performance.now() - t0 < BUILD_MS);
      const c = stage.querySelector("canvas");
      const row = { style, quality, gpu: null, gap: null, canvas: "", backend: stage.dataset.graphBackend ?? "" };
      if (fell || !ready() || !c) return { ...row, note: fell ? "couldn't be drawn" : "took too long to start" };
      const gaps: number[] = [];
      const gpu: number[] = [];
      let last = await frame();
      const start = last;
      while (!stopped && last - start < SETTLE_MS + MEASURE_MS) {
        engine.setFilm(false); // counts as input, so the map keeps its full frame rate
        const t = await frame();
        if (t - start > SETTLE_MS) {
          gaps.push(t - last);
          const ms = engine.gpuMs();
          if (ms !== null) gpu.push(ms);
        }
        last = t;
      }
      return { ...row, gpu: median(gpu), gap: median(gaps), canvas: `${c.width}×${c.height}` };
    };

    const run = async () => {
      const graph = inventGraph(PAGES);
      engine.setQuality(levels[0], null);
      engine.setData(prepare(graph, graph.clusters, groupNames(graph)));
      let k = 0;
      for (const s of styles) {
        for (const q of levels) {
          if (stopped) return;
          setNow(`${++k} of ${styles.length * levels.length}: ${s.name}, ${q}`);
          const row = await measure(s.id, q);
          if (stopped) return;
          logLine(`bench: ${JSON.stringify(row)}`);
          setRows((r) => [...r, row]);
        }
      }
      engine.dispose();
      setDone(true);
    };
    void run();
    return () => {
      stopped = true;
      engine.dispose();
    };
  }, [info]);

  const results = JSON.stringify({ pages: PAGES, screen: `${screen.width}x${screen.height}@${devicePixelRatio}`, rows });
  return (
    <div className="graph-bench">
      <div className="graph-canvas-wrap" hidden={done}>
        <div className="graph-canvas" ref={stageRef} />
        <div className="graph-labels" ref={labelsRef} aria-hidden="true" />
        <p className="graph-bench-now" role="status">
          Measuring {now}. Keep this window in front and maximised.
        </p>
      </div>
      {done && (
        <main className="graph-bench-results">
          <h1>Finished</h1>
          <p>
            Median ms per frame, {PAGES} invented pages. A dash means this style has no GPU timer.{" "}
            <button type="button" className="btn btn-active" onClick={() => void navigator.clipboard.writeText(results).then(() => setCopied(true))}>
              {copied ? "Copied" : "Copy results"}
            </button>
          </p>
          <table>
            <thead>
              <tr>{["Style", "Preset", "GPU", "Frame gap", "Canvas", "Drawn with"].map((h) => <th key={h} scope="col">{h}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.style + r.quality}>
                  <td>{r.style}</td><td>{r.quality}</td><td>{r.gpu ?? "–"}</td><td>{r.note ?? r.gap}</td><td>{r.canvas}</td><td>{r.backend || "canvas"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </main>
      )}
    </div>
  );
}
