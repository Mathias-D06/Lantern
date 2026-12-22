// The graph's own logic (docs/plans/phase-9.md, "Tests"): data and timeline, settings, governor, registry, and the
// engine with a style that draws nothing. The real styles are drawn in tests/graph-styles.mjs.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Graph, GraphNode } from "../vault";
import { createdOf, groupNames, prepare, shownAt } from "./data";
import type { FakeStyle as Fake } from "./fake-style";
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
  fakes.length = log.length = 0;
  FakeStyle.broken = false;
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

  it("doesn't read a 30 Hz screen as a slow computer", () => {
    const g = new Governor();
    g.setRefresh([33, 34, 33, 33]);
    expect(run(g, 33.4, 10)).toBe(false);
    expect(run(g, 60, 10)).toBe(true);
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
