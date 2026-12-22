// The benchmark (docs/plans/phase-8.md step 4, P3). Per style × size × quality: load (timed, not scored), 2 s
// warm-up, then 10 s of a scripted orbit with a hover change every 500 ms, scored on frame times. F8 reads in frame
// time: desktop P50 ≤ 16.7 ms and P99 ≤ 22 ms at medium; laptop P50 ≤ 33.3 ms at medium on a reduced preset.
import type { Api } from "./main";
import type { Quality } from "./common/types";

interface Run {
  style: string;
  size: string;
  quality: Quality;
  loadMs: number;
  layoutMs: number | null;
  frames: number;
  p50: number;
  p99: number;
  fpsMedian: number;
  cpuP50: number;
  cpuP99: number;
  drawCalls: number;
  triangles: number;
  points: number;
  programs: number;
  textures: number;
  geometries: number;
  contexts: number;
  heapMB: number | null;
}

const WARM = 2000;
const SCORE = 10000;

const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] : NaN;
};

const nextFrame = () => new Promise<number>((r) => requestAnimationFrame(r));

async function refreshRate() {
  const ts: number[] = [];
  for (let i = 0; i < 61; i++) ts.push(await nextFrame());
  const d = ts.slice(1).map((t, i) => t - ts[i]);
  return Math.round(1000 / pct(d, 50));
}

function gpuName() {
  const gl = document.createElement("canvas").getContext("webgl2");
  const ext = gl?.getExtension("WEBGL_debug_renderer_info");
  const name = gl && ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "unknown";
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return name;
}

function lcg(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 0x100000000);
}

const QUALITIES: Quality[] = ["low", "medium", "high", "ultra"];

export function setupBench(api: Api) {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const dlg = $<HTMLDialogElement>("benchdlg");
  const pick = $<HTMLFieldSetElement>("bench-pick");
  const table = $<HTMLTableElement>("bench-table");
  const est = $<HTMLElement>("bench-est");
  let results: object | null = null;
  for (const q of QUALITIES) {
    const l = document.createElement("label");
    const box = Object.assign(document.createElement("input"), { type: "checkbox", value: q, checked: q === "low" || q === "high" });
    box.setAttribute("aria-label", `Bench ${q}`);
    box.onchange = estimate;
    l.append(box, ` ${q}`);
    pick.append(l);
  }
  const chosen = () => [...pick.querySelectorAll("input")].filter((b) => b.checked).map((b) => b.value as Quality);
  function estimate() {
    const n = api.styles.length * api.sizes.length * chosen().length;
    est.textContent = `${n} runs, about ${Math.ceil((n * (WARM + SCORE + 1500)) / 60000)} minutes plus layouts.`;
  }
  estimate();
  $<HTMLButtonElement>("bench").onclick = () => dlg.showModal();
  $<HTMLButtonElement>("bench-close").onclick = () => dlg.close();
  $<HTMLButtonElement>("bench-save").onclick = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(results, null, 2)], { type: "application/json" }));
    const a = Object.assign(document.createElement("a"), {
      href: url,
      download: `bench-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`,
    });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  $<HTMLButtonElement>("bench-start").onclick = async () => {
    const start = $<HTMLButtonElement>("bench-start");
    const qs = chosen();
    if (!qs.length) return;
    start.disabled = true;
    table.replaceChildren();
    const head = table.insertRow();
    for (const h of ["style", "size", "quality", "load ms", "P50 ms", "P99 ms", "fps", "CPU P50", "draws", "verdict"]) {
      head.append(Object.assign(document.createElement("th"), { textContent: h }));
    }
    // Close the modal while scoring so the backdrop scrim and table never composite over the WebGL canvas.
    dlg.close();
    try {
      const runs = await runAll(api, qs, (r) => {
        const row = table.insertRow();
        const desktopTarget = r.size === "large" ? 33.3 : 16.7;
        const desktopOk = r.p50 <= desktopTarget && (r.size === "large" || r.p99 <= 22);
        const laptopOk = r.size !== "large" && r.p50 <= 33.3;
        const verdict = desktopOk ? "pass (desktop)" : laptopOk ? "pass (laptop)" : "over target";
        for (const v of [r.style, r.size, r.quality, r.loadMs.toFixed(0), r.p50.toFixed(1), r.p99.toFixed(1),
          r.fpsMedian.toFixed(0), r.cpuP50.toFixed(2), String(r.drawCalls), verdict]) {
          row.insertCell().textContent = v;
        }
        row.cells[9].className = desktopOk || laptopOk ? "pass" : "fail";
      });
      results = runs;
      $<HTMLButtonElement>("bench-save").disabled = false;
    } catch (e) {
      est.textContent = e instanceof Error ? e.message : String(e);
    } finally {
      start.disabled = false;
      api.setStatus("");
      if (!dlg.open) dlg.showModal();
    }
  };
}

export async function runAll(api: Api, qualities: Quality[], onRun: (r: Run) => void, only?: { styles?: string[]; sizes?: string[] }) {
  const before = api.current();
  const hz = await refreshRate();
  const meta = {
    when: new Date().toISOString(),
    userAgent: navigator.userAgent,
    gpu: gpuName(),
    refreshHz: hz,
    devicePixelRatio: devicePixelRatio,
    viewport: [innerWidth, innerHeight],
    reducedMotion: before.reducedMotion,
    mode: before.mode,
    warmupMs: WARM,
    scoredMs: SCORE,
  };
  const runs: Run[] = [];
  const sizes = only?.sizes ?? api.sizes;
  const styles = only?.styles ?? api.styles;
  const total = sizes.length * styles.length * qualities.length;
  let index = 0;
  api.stayAwake(true);
  try {
    for (const size of sizes) {
      await api.setSize(size as never);
      for (const style of styles) {
        for (const quality of qualities) {
          index++;
          api.setStatus(`Bench ${index}/${total}: ${style} · ${size} · ${quality}…`);
          const t0 = performance.now();
          if (api.current().style !== style) await api.setStyle(style);
          api.setQuality(quality);
          await nextFrame();
          await nextFrame();
          const loadMs = performance.now() - t0;
          const a = api.adapter()!;
          const n = api.data()!.graph.nodes.length;
          const rnd = lcg(42);
          const frameMs: number[] = [];
          const cpuMs: number[] = [];
          let prev = 0;
          let hoverAt = 0;
          const tStart = performance.now();
          await new Promise<void>((done) => {
            api.onFrame((now, cpu) => {
              const el = now - tStart;
              a.orbit((el / SCORE) % 1);
              if (el - hoverAt > 500) {
                hoverAt = el;
                api.hover(Math.floor(rnd() * n));
              }
              if (el > WARM) {
                if (prev) frameMs.push(now - prev);
                cpuMs.push(cpu);
              }
              prev = now;
              if (el > WARM + SCORE) done();
            });
          });
          api.onFrame(null);
          api.hover(null);
          // More frames than the screen can show means the loop ran twice per frame, so the times are meaningless.
          if (frameMs.filter((d) => d <= 0).length > frameMs.length / 20) throw new Error("Bench stopped: more than one update per screen frame");
          const s = a.getStats();
          const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
          const layoutKey = api.lastLayoutKey();
          const r: Run = {
            style, size, quality, loadMs,
            layoutMs: layoutKey ? (api.layoutTimes[layoutKey] ?? null) : null,
            frames: frameMs.length,
            p50: pct(frameMs, 50),
            p99: pct(frameMs, 99),
            fpsMedian: 1000 / pct(frameMs, 50),
            cpuP50: pct(cpuMs, 50),
            cpuP99: pct(cpuMs, 99),
            drawCalls: s.drawCalls, triangles: s.triangles, points: s.points,
            programs: s.programs, textures: s.textures, geometries: s.geometries,
            contexts: api.contexts(),
            heapMB: mem ? mem.usedJSHeapSize / 1048576 : null,
          };
          runs.push(r);
          onRun(r);
        }
      }
    }
  } finally {
    api.stayAwake(false);
    api.onFrame(null);
  }
  return { meta: { ...meta, layoutMs: { ...api.layoutTimes } }, runs };
}
