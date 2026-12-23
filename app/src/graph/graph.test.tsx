// The graph's own logic (docs/plans/phase-9.md, "Tests"): data and timeline, settings, governor, registry, and the
// engine with a style that draws nothing. The real styles are drawn in tests/graph-styles.mjs.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Graph, GraphNode } from "../vault";
import { createdOf, groupNames, prepare, shownAt } from "./data";
import type { FakeStyle as Fake } from "./fake-style";
import { FEATURES } from "./features";
import { Governor } from "./governor";

const fakes = vi.hoisted(() => [] as Fake[]);
const log = vi.hoisted(() => [] as string[]);
vi.mock("../vault", () => ({ logLine: (t: string) => log.push(t) }));
vi.mock("./registry", async (original) => {
  const { FakeStyle } = await import("./fake-style");
  const real = await original<typeof import("./registry")>();
  const make = () => {
    const f = new FakeStyle();
    fakes.push(f);
    return f;
  };
  const STYLES = real.STYLES.map((s) => ({ ...s, make }));
  return { ...real, STYLES, styleInfo: (id: string) => STYLES.find((s) => s.id === id) ?? STYLES[0] };
});

import { THEMES } from "../theme";
import { GraphView } from "../GraphView";
import { FakeStyle } from "./fake-style";
import { DEFAULT_STYLE, STYLES } from "./registry";
import type { View } from "./rig";
import { QUALITIES } from "./types";
import { DEFAULT_SETTINGS, getSettings, levelOf, parseSettings, resetSettingsForTests, setSettings, startGraphSession } from "./settings";

const node = (id: string, created: string | undefined, extra: Partial<GraphNode> = {}): GraphNode =>
  ({ id, title: `Page ${id}`, type: "topic", group: "g", cluster: 0, links_in: 0, links_out: 0, sources: [], updated: "2026-12-01", created, ...extra }) as GraphNode;
const graphOf = (nodes: GraphNode[], links: [string, string][] = []): Graph => ({
  version: 1, nodes, links: links.map(([source, target]) => ({ source, target, weight: 1 })),
  clusters: [{ id: 0, name: "one", size: nodes.length }], groups: [{ name: "g", size: nodes.length }],
}) as Graph;
const five = graphOf(
  [node("e", "2026-11-09"), node("a", "2026-11-01", { links_in: 3 }), node("c", "2026-11-05"), node("b", "2026-11-05"), node("d", "2026-11-07")],
  [["e", "a"], ["b", "a"], ["d", "b"], ["c", "a"]],
);

beforeEach(() => {
  FakeStyle.hold = null;
  fakes.length = log.length = 0;
  FakeStyle.broken = false;
  FakeStyle.camera = null;
  FakeStyle.onStage = false;
  localStorage.clear();
  resetSettingsForTests();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("data and timeline", () => {
  const data = prepare(five, five.clusters, groupNames(five));

  it("sorts pages by created date, then name", () => {
    expect(data.nodes.map((n) => n.id)).toEqual(["a", "b", "c", "d", "e"]);
    expect(data.days).toEqual(["2026-11-01", "2026-11-05", "2026-11-07", "2026-11-09"]);
    expect([data.age[0], data.age[4]]).toEqual([0, 1]);
  });

  it("shows only what existed by a day, and never a link to a page that didn't", () => {
    expect(data.days.map((d) => shownAt(data, d))).toEqual([
      { nodes: 1, links: 0 }, { nodes: 3, links: 2 }, { nodes: 4, links: 3 }, { nodes: 5, links: 4 },
    ]);
    expect(shownAt(data, null)).toEqual({ nodes: 5, links: 4 });
    expect(shownAt(data, "2026-10-01").nodes).toBe(0);
    for (const d of data.days) {
      const s = shownAt(data, d);
      for (let k = 0; k < 2 * s.links; k++) expect(data.pairs[k]).toBeLessThan(s.nodes);
    }
  });

  it("uses updated when a page has no usable created date", () => {
    expect(createdOf(node("x", undefined))).toBe("2026-12-01");
    expect(createdOf(node("x", "yesterday"))).toBe("2026-12-01");
    expect(createdOf(node("x", undefined, { updated: "" }))).toBe("");
  });

  it("copes with one page, and with none", () => {
    const one = graphOf([node("a", "2026-11-01")]);
    expect(prepare(one, one.clusters, ["g"]).age[0]).toBe(0);
    expect(prepare({ nodes: [], links: [] }, [], []).days).toEqual([]);
  });
});

describe("styles", () => {
  it("each has its own id and name, and suggests a real theme", () => {
    expect(new Set(STYLES.map((s) => s.id)).size).toBe(STYLES.length);
    for (const s of STYLES) expect(THEMES.some((t) => t.id === s.theme), s.id).toBe(true);
    expect(STYLES.some((s) => s.id === DEFAULT_STYLE)).toBe(true);
  });
});

describe("settings", () => {
  it("fall back field by field when the stored value is broken", () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("{nope")).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('"text"')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('{"style":"gone","quality":"low","pinned":"yes"}')).toEqual({ ...DEFAULT_SETTINGS, quality: "low" });
  });

  it("are saved, and read back in a new run", () => {
    setSettings({ style: "galaxy", quality: "ultra" });
    resetSettingsForTests();
    expect(getSettings()).toMatchObject({ style: "galaxy", quality: "ultra" });
  });

  it("don't save launch flags or a run-only change, even when something else is saved later", () => {
    startGraphSession({ test_mode: false, graph_style: "topographic", quality: "low" });
    expect(getSettings()).toMatchObject({ style: "topographic", quality: "low" });
    setSettings({ quality: "medium" }, { save: false });
    setSettings({ pagesOpen: false });
    resetSettingsForTests();
    expect(getSettings()).toEqual({ ...DEFAULT_SETTINGS, pagesOpen: false });
  });

  it("ignore unknown flags, and keep test runs apart", () => {
    startGraphSession({ test_mode: true, graph_style: "nope", quality: "max" });
    expect(getSettings()).toEqual(DEFAULT_SETTINGS);
    setSettings({ style: "galaxy" });
    expect(localStorage.getItem("lantern.graph")).toBeNull();
    expect(localStorage.getItem("lantern.test.graph")).toContain("galaxy");
  });

  it("use Auto's level only while Auto is chosen", () => {
    expect(levelOf({ ...DEFAULT_SETTINGS, autoLevel: "medium" })).toBe("medium");
    expect(levelOf({ ...DEFAULT_SETTINGS, autoLevel: "medium", quality: "ultra" })).toBe("ultra");
  });
});

describe("the feature table", () => {
  it("has a column for every preset, never worth less than the one before", () => {
    expect(Object.keys(FEATURES)).toEqual([...QUALITIES]);
    for (let k = 1; k < QUALITIES.length; k++) {
      const [less, more] = [FEATURES[QUALITIES[k - 1]], FEATURES[QUALITIES[k]]];
      for (const key of Object.keys(less) as (keyof typeof less)[]) {
        if (key === "steps" || key === "substeps") continue;
        expect(Number(more[key]), `${key} at ${QUALITIES[k]}`).toBeGreaterThanOrEqual(Number(less[key]));
      }
    }
    expect(FEATURES.extreme.steps.length).toBeGreaterThan(3); // it gives up sharpness before anything else
  });

  it("is the only thing a style on the new stage knows about presets", async () => {
    const files = import.meta.glob("./styles/*.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    const staged = Object.entries(files).filter(([, text]) => text.includes("StageStyle") || text.includes("FEATURES"));
    expect(staged.length).toBeGreaterThan(0);
    for (const [name, text] of staged) expect(text, name).not.toMatch(/"(low|medium|high|ultra|extreme)"/);
  });

  it("knows Extreme from the launch flag and from storage, but Auto never picks it", () => {
    startGraphSession({ test_mode: true, quality: "extreme" });
    expect(levelOf(getSettings())).toBe("extreme");
    expect(parseSettings('{"quality":"extreme"}').quality).toBe("extreme");
    expect(parseSettings('{"quality":"auto","autoLevel":"extreme"}').autoLevel).toBe("high");
    expect(parseSettings('{"quality":"auto","autoLevel":"low"}').autoLevel).toBe("low");
  });
});

describe("governor", () => {
  const run = (g: Governor, gap: number, seconds: number, limit = 24) => {
    let hit = false;
    for (let t = 0; t < seconds * 1000; t += gap) hit = g.tooSlow(gap, limit) || hit;
    return hit;
  };

  it("steps down after 3.5 s of slow frames, not before", () => {
    expect(run(new Governor(), 40, 3.3)).toBe(false);
    expect(run(new Governor(), 40, 3.7)).toBe(true);
    expect(run(new Governor(), 17, 20)).toBe(false);
  });

  it("ignores pauses, and a few slow frames among fast ones", () => {
    const g = new Governor();
    let hit = false;
    for (let i = 0; i < 1500; i++) hit = g.tooSlow(i % 10 ? 16 : 200, 24) || g.tooSlow(4000, 24) || hit;
    expect(hit).toBe(false);
  });

  it("steps down when frames take longer than a quarter of a second", () => {
    expect(run(new Governor(), 400, 10)).toBe(true);
  });

  it("isn't misled by a busy start while it measures the screen", () => {
    const g = new Governor();
    g.setRefresh([16, 17, 40, 48, 45, 16, 44, 17, 49, 41]);
    expect(run(g, 40, 10)).toBe(true);
  });

  it("doesn't read a 30 Hz screen as a slow computer", () => {
    const g = new Governor();
    g.setRefresh([33, 34, 33, 33]);
    expect(run(g, 33.4, 10)).toBe(false);
    expect(run(g, 60, 10)).toBe(true);
  });

  it("lets Extreme run at 30 frames a second", () => {
    expect(run(new Governor(), 34, 20, FEATURES.extreme.limit)).toBe(false);
    expect(run(new Governor(), 45, 4, FEATURES.extreme.limit)).toBe(true);
  });

  it("sees room again only after 20 s of short GPU times, never without a timer", () => {
    const roomy = (gpu: number | null, seconds: number) => {
      const g = new Governor();
      let hit = false;
      for (let t = 0; t < seconds * 1000; t += 20) hit = g.roomy(20, gpu, 40) || hit;
      return hit;
    };
    expect(roomy(10, 19)).toBe(false);
    expect(roomy(10, 21)).toBe(true);
    expect(roomy(30, 60)).toBe(false);
    expect(roomy(null, 60)).toBe(false);
  });
});

describe("the view on the engine", () => {
  const show = (graph = five, props: Partial<Parameters<typeof GraphView>[0]> = {}) => {
    const onSelectPage = vi.fn();
    const view = (g: Graph, more = {}) => (
      <GraphView graph={g} testMode={false} selectedSlug={null} onSelectPage={onSelectPage} {...props} {...more} />
    );
    const r = render(view(graph));
    return { ...r, onSelectPage, update: (g: Graph, more = {}) => r.rerender(view(g, more)) };
  };
  const stage = () => document.querySelector<HTMLElement>(".graph-canvas")!;
  const built = async () => {
    await waitFor(() => expect(stage().dataset.state).toBe("ready"));
    return fakes.at(-1)!;
  };

  it("doesn't rebuild when the vault is read again unchanged, and does when it changed (E20)", async () => {
    const { update } = show();
    await built();
    update(JSON.parse(JSON.stringify(five)));
    await new Promise((r) => setTimeout(r, 30));
    expect(fakes).toHaveLength(1);
    update(graphOf([...five.nodes, node("f", "2026-11-20")]));
    await waitFor(() => expect(fakes).toHaveLength(2));
    expect(fakes[0].disposed).toBe(true);
  });

  it("names the constellations in the legend, and only for the style that has them", async () => {
    const two = { ...five, nodes: five.nodes.map((n, i) => ({ ...n, cluster: i === 4 ? 1 : 0 })), clusters: [{ id: 0, name: "salt-ferry", size: 4 }, { id: 1, name: "lone", size: 1 }] } as Graph;
    setSettings({ style: "constellation" });
    show(two);
    await built();
    const rows = () => [...screen.getByRole("list", { name: "Cluster colours" }).children].map((l) => l.textContent);
    expect(rows()).toEqual([expect.stringMatching(/^[A-Z][a-z ]+ · salt-ferry$/), "lone"]);
    act(() => setSettings({ style: "galaxy" }));
    expect(rows()).toEqual(["salt-ferry", "lone"]);
  });

  it("names places in the picture where the pages' names leave room", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
    show();
    const f = await built();
    f.project = (i) => (i ? null : { x: 400, y: 300 });
    f.captions = () => [{ id: 0, text: "Orion", x: 400, y: [312, 200] }, { id: 1, text: "Lyra", x: 410, y: [205, 315] }, { id: 2, text: "Leo", x: 2, y: [50, 60] }];
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" })); // wakes it
    await waitFor(() => expect([...document.querySelectorAll<HTMLElement>(".graph-label-place")].filter((l) => !l.hidden).map((l) => [l.textContent, /, 200(\.0)?px/.test(l.style.transform)])).toEqual([["Orion", true]]));
  });

  it("switches style live, leaving one canvas, and saves it", async () => {
    show();
    await built();
    fireEvent.click(screen.getByRole("button", { name: "Graph style" }));
    for (const s of STYLES) fireEvent.click(document.querySelector(`input[value=${s.id}]`)!);
    await waitFor(() => expect(stage().dataset.style).toBe(STYLES.at(-1)!.id));
    expect(stage().querySelectorAll("canvas")).toHaveLength(1);
    expect(fakes.filter((f) => !f.disposed)).toHaveLength(1);
    expect(parseSettings(localStorage.getItem("lantern.graph")).style).toBe(STYLES.at(-1)!.id);
  });

  it("plays the timeline from the first page to all, and lets a hidden page end it", async () => {
    const { update } = show();
    const f = await built();
    fireEvent.click(screen.getByRole("button", { name: "Timeline" }));
    const slider = screen.getByRole("slider", { name: "Day" });
    fireEvent.change(slider, { target: { value: "0" } });
    expect(f.state).toMatchObject({ shownNodes: 1, shownLinks: 0 });
    expect(slider.getAttribute("aria-valuetext")).toBe("1 Nov 2026, 1 of 5 pages");
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    await waitFor(() => expect(f.state.shownNodes).toBe(5));
    await screen.findByRole("button", { name: "Play" }); // it stops at the end
    fireEvent.click(screen.getByRole("button", { name: "Previous day" }));
    expect(f.state.shownNodes).toBe(4);
    update(five, { selectedSlug: "e" });
    await waitFor(() => expect(screen.queryByRole("slider")).toBeNull());
    expect(f.state).toMatchObject({ shownNodes: 5, selected: 4 });
    expect(f.flights).toEqual([4]); // and the camera goes there
  });

  it("moves an open timeline along when the vault loses its first day, and closes it when one day is left", async () => {
    const { update } = show();
    await built();
    fireEvent.click(screen.getByRole("button", { name: "Timeline" }));
    fireEvent.change(screen.getByRole("slider", { name: "Day" }), { target: { value: "0" } });
    const later = (n: number) => graphOf(five.nodes.slice(n));
    update(later(1));
    await waitFor(() => expect(fakes).toHaveLength(2));
    await built();
    expect(fakes[1].state.shownNodes).toBe(1);
    fireEvent.keyDown(stage(), { key: "n" });
    expect(fakes[1].state.hover).toBe(0);
    update(later(4));
    await waitFor(() => expect(fakes).toHaveLength(3));
    expect(screen.queryByRole("slider")).toBeNull();
    expect(fakes[2].state.shownNodes).toBe(1);
  });

  it("throws a style away at once when another is chosen while it's still being built", async () => {
    let release = () => {};
    FakeStyle.hold = new Promise((r) => (release = r));
    show();
    await waitFor(() => expect(fakes).toHaveLength(1));
    act(() => setSettings({ style: "galaxy" }));
    await waitFor(() => expect(fakes).toHaveLength(2));
    expect(fakes[0].disposed).toBe(true);
    release();
    FakeStyle.hold = null;
    await built();
    await waitFor(() => expect(stage().querySelectorAll("canvas")).toHaveLength(1));
    expect(stage().dataset.style).toBe("galaxy");
  });

  it("tries 3D again from the notice", async () => {
    FakeStyle.broken = true;
    show();
    await screen.findByText(/3D graphics couldn't start/);
    await waitFor(() => expect(stage().dataset.state).toBe("failed"));
    FakeStyle.broken = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(stage().dataset).toMatchObject({ state: "ready", style: "neural" }));
    expect(screen.queryByText(/3D graphics couldn't start/)).toBeNull();
  });

  it("doesn't judge frames while another window is in front, or once a quality is kept", async () => {
    const front = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    vi.spyOn(Governor.prototype, "tooSlow").mockReturnValue(true);
    show();
    const f = await built();
    const frames = async () => {
      const from = f.updates;
      fireEvent.wheel(stage());
      await waitFor(() => expect(f.updates).toBeGreaterThan(from + 2));
    };
    await frames();
    expect(f.quality).toBe("high");
    front.mockReturnValue(true);
    act(() => setSettings({ quality: "ultra", pinned: true }));
    await frames();
    expect(f.quality).toBe("ultra");
    act(() => setSettings({ pinned: false }));
    await waitFor(() => expect(f.quality).toBe("low")); // all the way down, now that it's judged
  });

  it("keeps the keyboard when the Pages list is hidden and shown, and says a page's name again after Esc", async () => {
    show();
    await built();
    fireEvent.click(screen.getByRole("button", { name: "Hide pages" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Show pages" }));
    fireEvent.click(screen.getByRole("button", { name: "Show pages" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Hide pages" }));
    const said = () => document.querySelector(".sr-only[aria-live]")!.textContent;
    fireEvent.keyDown(stage(), { key: "n" });
    expect(said()).not.toBe("");
    fireEvent.keyDown(stage(), { key: "Escape" });
    expect(said()).toBe("");
  });

  it("keeps the camera when only summaries are shown or hidden, for a style that keeps its pages in place", async () => {
    const at = { target: [1, 2, 3], dist: 40, theta: 0, phi: 1 } as View;
    FakeStyle.camera = at;
    const mixed = graphOf([...five.nodes, node("s", "2026-11-03", { type: "source-summary" } as Partial<GraphNode>)]);
    show(mixed);
    await built();
    fireEvent.wheel(stage()); // somebody looked closer
    const before = fakes.length;
    fireEvent.click(screen.getByRole("button", { name: "Show summaries" }));
    await waitFor(() => expect(fakes.length).toBeGreaterThan(before));
    await waitFor(() => expect(fakes.at(-1)!.views).toEqual([at]));
    expect(fakes.at(-1)!.data.whole).toBe(fakes[0].data.whole);
  });

  it("lets a preset that has an opening show it, unless somebody moved the camera", async () => {
    const at = { target: [1, 2, 3], dist: 40, theta: 0, phi: 1 } as View;
    FakeStyle.camera = at;
    FakeStyle.onStage = true;
    show();
    await built();
    act(() => setSettings({ quality: "ultra" }));
    await waitFor(() => expect(fakes).toHaveLength(2));
    await waitFor(() => expect(stage().dataset.graphQuality).toBe("ultra"));
    expect(fakes[1].views).toEqual([]);
    fireEvent.wheel(stage());
    act(() => setSettings({ quality: "high" }));
    await waitFor(() => expect(fakes).toHaveLength(3));
    await waitFor(() => expect(fakes[2].views).toEqual([at]));
  });

  it("has Show summaries in the list too", async () => {
    show();
    await built();
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    expect(screen.getByRole("button", { name: "Show summaries" })).toBeTruthy();
  });

  it("tries the flat map, with a notice and a log line, when 3D can't start", async () => {
    FakeStyle.broken = true;
    show();
    await waitFor(() => expect(fakes).toHaveLength(2));
    await screen.findByText(/3D graphics couldn't start/);
    await waitFor(() => expect(stage().dataset.state).toBe("failed")); // here the flat map is broken too: it stops there
    expect(log[0]).toMatch(/neural failed: no WebGL/);
    expect(fakes.every((f) => f.disposed)).toBe(true);
  });

  it("lowers Auto's quality for good and a chosen preset for this run only, and Keep pins it", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const slow = vi.spyOn(Governor.prototype, "tooSlow").mockReturnValue(false).mockReturnValueOnce(true);
    show();
    const f = await built();
    await screen.findByText(/quality went from High to Medium/);
    expect(f.quality).toBe("medium");
    expect(parseSettings(localStorage.getItem("lantern.graph")).autoLevel).toBe("medium");
    fireEvent.click(screen.getByRole("button", { name: "Keep High" }));
    expect(getSettings()).toMatchObject({ quality: "high", pinned: true });
    expect(f.quality).toBe("high");

    act(() => setSettings({ quality: "ultra", pinned: false }));
    slow.mockReturnValueOnce(true);
    await screen.findByText(/quality went from Ultra to High/);
    expect(parseSettings(localStorage.getItem("lantern.graph")).quality).toBe("ultra");
  });

  it("gives up sharpness before the preset at Extreme, and Keep Extreme starts from the lowest", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const slow = vi.spyOn(Governor.prototype, "tooSlow").mockReturnValue(false);
    act(() => setSettings({ quality: "extreme" }));
    const setStep = vi.fn();
    (FakeStyle.prototype as { setStep?: unknown }).setStep = setStep;
    try {
      show();
      const f = await built();
      const steps = FEATURES.extreme.steps;
      setStep.mockClear();
      for (let k = 1; k < steps.length; k++) {
        slow.mockReturnValueOnce(true);
        fireEvent.wheel(stage());
        await waitFor(() => expect(setStep).toHaveBeenLastCalledWith(k));
        expect(f.quality).toBe("extreme");
      }
      expect(stage().dataset.graphScale).toBe("0.6x0.7");
      slow.mockReturnValueOnce(true);
      fireEvent.wheel(stage());
      await screen.findByText(/quality went from Extreme to Ultra/);
      expect(getSettings().quality).toBe("ultra");
      fireEvent.click(screen.getByRole("button", { name: "Keep Extreme" }));
      await waitFor(() => expect(setStep).toHaveBeenLastCalledWith(steps.length - 1));
      expect(getSettings()).toMatchObject({ quality: "extreme", pinned: true });
    } finally {
      delete (FakeStyle.prototype as { setStep?: unknown }).setStep;
    }
  });

  it("holds a page that's dragged and throws it, opens one that's pressed, and Esc lets go without a throw", async () => {
    const { onSelectPage } = show();
    const f = await built();
    stage().setPointerCapture = () => {}; // these pointers are invented, and the browser would say so
    const did: unknown[][] = [];
    Object.assign(f, {
      grab: (...a: number[]) => did.push(["grab", ...a]), drag: (...a: number[]) => did.push(["drag", ...a]),
      release: (...a: number[]) => did.push(["release", ...a]), dragBy: (...a: unknown[]) => did.push(["camera", ...a]),
    });
    const send = (type: string, x: number, t: number, more = {}) => {
      const e = new MouseEvent(type, { bubbles: true, button: 0, buttons: type === "pointerup" ? 0 : 1, clientX: x, clientY: 10, ...more });
      Object.defineProperty(e, "timeStamp", { value: t });
      f.canvas().dispatchEvent(e);
    };
    send("pointerdown", 30, 0);
    send("pointermove", 33, 10);
    send("pointerup", 33, 20);
    expect(did).toEqual([]);
    expect(onSelectPage).toHaveBeenCalledTimes(1);

    send("pointerdown", 30, 100);
    for (let k = 1; k <= 5; k++) send("pointermove", 30 + 10 * k, 100 + 10 * k);
    send("pointerup", 80, 155);
    expect(did[0]).toEqual(["grab", 1, 30, 10]);
    const [what, vx, vy] = did.at(-1)! as [string, number, number];
    expect([what, Math.round(vx), vy]).toEqual(["release", 1000, 0]);
    expect(onSelectPage).toHaveBeenCalledTimes(1); // a throw isn't a click

    did.length = 0;
    send("pointerdown", 30, 200);
    send("pointermove", 60, 210);
    send("pointermove", 90, 220);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(did.at(-1)).toEqual(["release", 0, 0]);

    did.length = 0;
    send("pointerdown", 900, 300); // nothing there
    send("pointermove", 920, 310);
    expect(did).toEqual([["camera", 20, 0, false]]);
    send("pointerup", 920, 320);
  });

  it("pulses at most once in 400 ms, and pushes with Shift and an arrow", async () => {
    show();
    const f = await built();
    const [pulse, push] = [vi.fn(), vi.fn()];
    Object.assign(f, { pulse, push });
    fireEvent.keyDown(stage(), { key: "n" });
    fireEvent.keyDown(stage(), { key: "b" });
    fireEvent.keyDown(stage(), { key: "b" });
    expect(pulse).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(stage(), { key: "ArrowRight", shiftKey: true });
    expect(push).toHaveBeenCalledWith(f.state.hover, 1, 0);
  });

  it("keeps the old style alive under a line that says what's coming", async () => {
    show();
    await built();
    let release = () => {};
    FakeStyle.hold = new Promise((r) => (release = r));
    act(() => setSettings({ style: "galaxy" }));
    await screen.findByText("Preparing Galaxy…");
    expect(fakes[0].disposed).toBe(false);
    release();
    await waitFor(() => expect(stage().dataset.graphReady).toBe("galaxy"));
    expect(fakes[0].disposed).toBe(true);
    expect(screen.queryByText("Preparing Galaxy…")).toBeNull();
  });

  it("works by keyboard: N points, Enter opens, F is focus mode", async () => {
    const onFocusMode = vi.fn();
    const { onSelectPage } = show(five, { onFocusMode });
    const f = await built();
    fireEvent.keyDown(stage(), { key: "Enter" });
    expect(onSelectPage).not.toHaveBeenCalled();
    fireEvent.keyDown(stage(), { key: "n" });
    expect(f.state.hover).toBe(0); // the best linked page first
    fireEvent.keyDown(stage(), { key: "Enter" });
    expect(onSelectPage).toHaveBeenCalledWith("a");
    fireEvent.keyDown(stage(), { key: "f" });
    expect(onFocusMode).toHaveBeenCalledWith(true);
    fireEvent.keyDown(stage(), { key: "f", ctrlKey: true });
    expect(onFocusMode).toHaveBeenCalledTimes(1);
  });

  it("moves the highlight to a page opened elsewhere, away from the one the keyboard was on", async () => {
    const { rerender } = show(five);
    const f = await built();
    fireEvent.keyDown(stage(), { key: "n" });
    expect(f.state.hover).toBe(0);
    rerender(<GraphView graph={five} testMode={false} selectedSlug="c" onSelectPage={() => {}} />);
    expect(f.state.hover).toBeNull();
    expect(f.data.nodes[f.state.selected!].id).toBe("c");
  });

  it("keeps the keyboard on the map after focus mode and the timeline are closed with their buttons", async () => {
    show(five, { onFocusMode: vi.fn(), focusMode: true });
    await built();
    const leave = screen.getByRole("button", { name: "Leave focus mode" });
    leave.focus();
    fireEvent.click(leave);
    expect(document.activeElement).toBe(stage());
    cleanup();
    show(five);
    await waitFor(() => expect(stage().dataset.state).toBe("ready"));
    fireEvent.click(screen.getByRole("button", { name: "Timeline" }));
    const close = screen.getByRole("button", { name: "Close timeline" });
    close.focus();
    fireEvent.click(close);
    expect(document.activeElement).toBe(stage());
  });

  it("lists the same pages as a sortable table, with the graph put away", async () => {
    const { onSelectPage } = show();
    const f = await built();
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    expect(f.disposed).toBe(true);
    const titles = () => screen.getAllByRole("rowheader").map((r) => r.textContent);
    expect(titles()).toEqual(["Page a", "Page b", "Page c", "Page d", "Page e"]);
    fireEvent.click(screen.getByRole("button", { name: "Created" }));
    expect(titles()[0]).toBe("Page e");
    expect(screen.getByRole("columnheader", { name: /Created/ }).getAttribute("aria-sort")).toBe("descending");
    fireEvent.click(screen.getByRole("button", { name: "Page c" }));
    expect(onSelectPage).toHaveBeenCalledWith("c");
  });

  it("says so when there are no pages", async () => {
    show(graphOf([node("s", "2026-11-01", { type: "source-summary" } as Partial<GraphNode>)]));
    expect(await screen.findByText("No pages to draw yet.")).toBeTruthy();
    await waitFor(() => expect(stage().dataset.state).toBe("empty"));
    expect(fakes).toHaveLength(0);
  });
});
