// View tests for App, Dashboard, GraphView, PagePanel and SearchBox (docs/plans/phase-5.md, "Tests").
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Graph, GraphLink, GraphNode, Source, Vault, VaultInfo } from "./vault";

// --- Fixture loader (mirrors logic.test.tsx and Rust read_vault / read_source) ---

const APP = join(__dirname, "..");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name: string) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

function loadFixtureVault(name: string): Vault {
  const root = join(APP, "fixtures", name);
  const graph = JSON.parse(readFileSync(join(root, "graph", "graph.json"), "utf-8")) as Graph;
  const pages = readdirSync(join(root, "wiki"))
    .filter((f: string) => f.endsWith(".md"))
    .sort()
    .map((f: string) => ({
      slug: f.slice(0, -3),
      text: readFileSync(join(root, "wiki", f), "utf-8").replace(/\r\n/g, "\n"),
    }));
  const rawFiles = walk(join(root, "raw"))
    .map((p: string) => relative(root, p).replace(/\\/g, "/"))
    .filter((p: string) => !p.split("/").some((part: string) => part.startsWith(".")));
  return { graph, pages, rawFiles };
}

function readFixtureSource(name: string, relPath: string): Source {
  const root = join(APP, "fixtures", name);
  const rawFull = join(root, ...relPath.split("/"));
  const hasOriginal = existsSync(rawFull);
  if (/\.(md|txt|csv)$/i.test(relPath)) {
    if (hasOriginal) {
      return {
        kind: "text",
        text: readFileSync(rawFull, "utf-8").replace(/\r\n/g, "\n"),
        has_original: true,
      };
    }
    return { kind: "none", text: "", has_original: false };
  }
  const sub = relPath.replace(/^raw\//, "");
  const extractedFull = join(root, "extracted", ...`${sub}.md`.split("/"));
  if (existsSync(extractedFull)) {
    return {
      kind: "extracted",
      text: readFileSync(extractedFull, "utf-8").replace(/\r\n/g, "\n"),
      has_original: hasOriginal,
    };
  }
  return { kind: "none", text: "", has_original: hasOriginal };
}

// --- Mocks for ./vault and 3d-force-graph ---

interface MockGraphInstance {
  el: HTMLElement;
  nodeLabelFn?: (node: GraphNode) => string;
  linkLabelFn?: () => string;
  nodeColorFn?: (node: GraphNode) => string;
  nodeValFn?: (node: GraphNode) => number;
  onNodeClickFn?: (node: GraphNode) => void;
  graphDataCalls: Array<{ nodes: Array<GraphNode & { x?: number; y?: number; z?: number }>; links: GraphLink[] }>;
  cooldownTicksCalls: number[];
  destructorCalled: boolean;
  onEngineStopFn?: () => void;
  paused: number;
  resumed: number;
}

const mockGraphInstances: MockGraphInstance[] = [];

vi.mock("3d-force-graph", () => {
  class MockForceGraph3D {
    private record: MockGraphInstance;
    constructor(el: HTMLElement) {
      this.record = { el, graphDataCalls: [], cooldownTicksCalls: [], destructorCalled: false, paused: 0, resumed: 0 };
      mockGraphInstances.push(this.record);
    }
    backgroundColor() { return this; }
    nodeId() { return this; }
    nodeLabel(fn: (node: GraphNode) => string) { this.record.nodeLabelFn = fn; return this; }
    linkLabel(fn: () => string) { this.record.linkLabelFn = fn; return this; }
    nodeColor(fn: (node: GraphNode) => string) { this.record.nodeColorFn = fn; return this; }
    nodeVal(fn: (node: GraphNode) => number) { this.record.nodeValFn = fn; return this; }
    onNodeClick(fn: (node: GraphNode) => void) { this.record.onNodeClickFn = fn; return this; }
    cooldownTicks(n: number) { this.record.cooldownTicksCalls.push(n); return this; }
    showNavInfo() { return this; }
    linkColor() { return this; }
    onEngineStop(fn: () => void) { this.record.onEngineStopFn = fn; return this; }
    pauseAnimation() { this.record.paused++; return this; }
    resumeAnimation() { this.record.resumed++; return this; }
    width() { return this; }
    height() { return this; }
    graphData(data: { nodes: Array<GraphNode & { x?: number; y?: number; z?: number }>; links: GraphLink[] }) {
      this.record.graphDataCalls.push(data);
      return this;
    }
    _destructor() { this.record.destructorCalled = true; }
  }
  return { default: MockForceGraph3D };
});

const vaultMocks = vi.hoisted(() => ({
  vaultPath: vi.fn<() => Promise<VaultInfo>>(),
  chooseVault: vi.fn<() => Promise<VaultInfo>>(),
  readVault: vi.fn<() => Promise<Vault>>(),
  readSource: vi.fn<(path: string) => Promise<Source>>(),
  openOriginal: vi.fn<(path: string) => Promise<void>>(),
  openUrl: vi.fn<(url: string) => Promise<void>>(),
}));

vi.mock("./vault", () => vaultMocks);

import App from "./App";
import { GraphView } from "./GraphView";

function useFixtureVault(name: string, testMode = false) {
  vaultMocks.vaultPath.mockResolvedValue({ path: `fixtures/${name}`, test_mode: testMode });
  vaultMocks.readVault.mockImplementation(async () => loadFixtureVault(name));
  vaultMocks.readSource.mockImplementation(async (p: string) => readFixtureSource(name, p));
  vaultMocks.openOriginal.mockResolvedValue(undefined);
  vaultMocks.openUrl.mockResolvedValue(undefined);
}

beforeEach(() => {
  mockGraphInstances.length = 0;
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("App and Dashboard", () => {
  it("shows the fake vault's dashboard counts, raw files, clusters, groups and recent pages", async () => {
    useFixtureVault("vault");
    render(<App />);

    const byType = await screen.findByRole("region", { name: "Pages by type" });
    expect(within(byType).getByText("project").closest("li")?.textContent).toContain("2");
    expect(within(byType).getByText("topic").closest("li")?.textContent).toContain("7");
    expect(within(byType).getByText("decision").closest("li")?.textContent).toContain("1");
    expect(within(byType).getByText("person").closest("li")?.textContent).toContain("1");
    expect(within(byType).getByText("source-summary").closest("li")?.textContent).toContain("4");

    const rawCard = screen.getByRole("region", { name: "Raw files" });
    expect(within(rawCard).getByText("Raw files", { selector: "span" }).closest("li")?.textContent).toContain("3");
    expect(within(rawCard).getByText("Without summary").closest("li")?.textContent).toContain("0");

    const clustersCard = screen.getByRole("region", { name: "Clusters" });
    expect(within(clustersCard).getByText("brass-lantern").closest("li")?.textContent).toContain("8");
    expect(within(clustersCard).getByText("garden-plan").closest("li")?.textContent).toContain("7");

    const groupsCard = screen.getByRole("region", { name: "Groups" });
    expect(within(groupsCard).getByText("garden").closest("li")?.textContent).toContain("7");
    expect(within(groupsCard).getByText("workshop").closest("li")?.textContent).toContain("8");

    const recentCard = screen.getByRole("region", { name: "Recently updated" });
    expect(within(recentCard).getAllByRole("button")).toHaveLength(10);
  });

  it("shows the 'No vault chosen' state with a 'Choose vault' button", async () => {
    vaultMocks.vaultPath.mockResolvedValue({ path: null, test_mode: false });
    vaultMocks.chooseVault.mockResolvedValue({ path: "fixtures/vault", test_mode: false });
    vaultMocks.readVault.mockResolvedValue(loadFixtureVault("vault"));

    render(<App />);
    expect(await screen.findByText("No vault chosen")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Choose vault" }));
    expect(vaultMocks.chooseVault).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("region", { name: "Pages by type" })).toBeTruthy();
  });

  it("shows 'Couldn't read the vault' on error and recovers on Reload", async () => {
    vaultMocks.vaultPath.mockResolvedValue({ path: "fixtures/vault", test_mode: false });
    vaultMocks.readVault.mockRejectedValueOnce(new Error("broken graph.json"));
    vaultMocks.readVault.mockResolvedValueOnce(loadFixtureVault("vault"));

    render(<App />);
    expect(await screen.findByText("Couldn't read the vault")).toBeTruthy();
    expect(screen.getByText("broken graph.json")).toBeTruthy();

    const alertBox = screen.getByRole("region", { name: "Vault error" });
    fireEvent.click(within(alertBox).getByRole("button", { name: "Reload" }));
    expect(await screen.findByRole("region", { name: "Pages by type" })).toBeTruthy();
  });

  // Phase 6 (docs/plans/phase-6.md, W5): Reload can't fix a wrong folder, so the error card offers Choose vault.
  it("offers Choose vault on the error card", async () => {
    vaultMocks.vaultPath.mockResolvedValue({ path: "C:/wrong", test_mode: false });
    vaultMocks.readVault.mockRejectedValueOnce(new Error("C:/wrong has no wiki/ or graph/graph.json"));
    vaultMocks.readVault.mockResolvedValueOnce(loadFixtureVault("vault"));
    vaultMocks.chooseVault.mockResolvedValue({ path: "fixtures/vault", test_mode: false });
    render(<App />);
    const alertBox = await screen.findByRole("region", { name: "Vault error" });
    fireEvent.click(within(alertBox).getByRole("button", { name: "Choose vault" }));
    expect(vaultMocks.chooseVault).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("region", { name: "Pages by type" })).toBeTruthy();
  });

  it("focuses the error heading, and says when there's nothing to resurface (code review C4, C5)", async () => {
    vaultMocks.vaultPath.mockResolvedValue({ path: "C:/wrong", test_mode: false });
    vaultMocks.readVault.mockRejectedValueOnce(new Error("broken"));
    const empty = loadFixtureVault("vault");
    vaultMocks.readVault.mockResolvedValueOnce({
      ...empty,
      graph: { ...empty.graph, nodes: empty.graph.nodes.filter((n) => n.type === "source-summary") },
    });
    render(<App />);
    const heading = await screen.findByRole("heading", { name: "Couldn't read the vault" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    fireEvent.click(within(screen.getByRole("region", { name: "Vault error" })).getByRole("button", { name: "Reload" }));
    const today = await screen.findByRole("region", { name: "Today" });
    expect(within(today).getByText("Nothing to resurface yet.")).toBeTruthy();
  });

  it("puts the Today card first, and each pick opens its page (W2)", async () => {
    useFixtureVault("vault");
    render(<App />);
    const today = await screen.findByRole("region", { name: "Today" });
    const regions = screen.getAllByRole("region").map((r) => r.getAttribute("aria-label"));
    expect(regions[0]).toBe("Today");
    const picks = within(today).getAllByRole("button");
    expect(picks).toHaveLength(3);
    const title = picks[0].getAttribute("aria-label")!;
    fireEvent.click(picks[0]);
    expect(await screen.findByRole("heading", { name: title })).toBeTruthy();
  });

  it("re-reads the vault on Reload and on the window focus event", async () => {
    useFixtureVault("vault");
    render(<App />);

    await screen.findByRole("region", { name: "Pages by type" });
    expect(vaultMocks.readVault).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(vaultMocks.readVault).toHaveBeenCalledTimes(2));

    fireEvent(window, new Event("focus"));
    await waitFor(() => expect(vaultMocks.readVault).toHaveBeenCalledTimes(3));
  });

  it("ignores the focus that closing the folder picker causes (code review C4)", async () => {
    useFixtureVault("vault");
    let finishPicker: (info: VaultInfo) => void = () => {};
    vaultMocks.chooseVault.mockImplementation(() => new Promise((resolve) => (finishPicker = resolve)));
    render(<App />);
    await screen.findByRole("region", { name: "Pages by type" });
    const before = vaultMocks.readVault.mock.calls.length;

    fireEvent.click(screen.getByRole("button", { name: "Change vault" }));
    fireEvent(window, new Event("focus")); // the picker closing focuses the window
    expect(vaultMocks.readVault.mock.calls.length).toBe(before);

    finishPicker({ path: "fixtures/vault", test_mode: false });
    await waitFor(() => expect(vaultMocks.readVault.mock.calls.length).toBe(before + 1)); // only the chosen vault's read
    expect(await screen.findByRole("region", { name: "Pages by type" })).toBeTruthy();
  });
});

describe("GraphView and PagePanel", () => {
  it("pauses the render loop once the layout settles and wakes it on input (Phase 7)", () => {
    vi.useFakeTimers();
    try {
      const { graph } = loadFixtureVault("vault");
      render(<GraphView graph={graph} testMode selectedSlug={null} onSelectPage={() => {}} />);
      const fg = mockGraphInstances[0];
      vi.advanceTimersByTime(5000);
      expect(fg.paused).toBe(0); // the layout is still running
      fg.onEngineStopFn!();
      vi.advanceTimersByTime(1999);
      expect(fg.paused).toBe(0);
      vi.advanceTimersByTime(1);
      expect(fg.paused).toBe(1);
      const resumed = fg.resumed;
      fireEvent.pointerDown(fg.el);
      expect(fg.resumed).toBe(resumed + 1);
      vi.advanceTimersByTime(2000);
      expect(fg.paused).toBe(2); // asleep again after the input stops
      fireEvent.click(screen.getByRole("button", { name: "Show summaries" }));
      vi.advanceTimersByTime(5000);
      expect(fg.paused).toBe(2); // new data: no pause until the new layout settles
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens a page from the Pages list, follows a wikilink, and toggles summaries and group colour", async () => {
    useFixtureVault("vault", true);
    const { unmount } = render(<App />);

    await screen.findByRole("region", { name: "Pages by type" });
    fireEvent.click(screen.getByRole("button", { name: "Graph" }));

    const pagesList = await screen.findByRole("region", { name: "Pages" });
    // Summaries hidden by default: 11 visible nodes in title order
    const listButtons = within(pagesList).getAllByRole("button").filter(
      (b) => b.getAttribute("aria-label") !== "Show summaries" && b.getAttribute("aria-label") !== "Colour by group",
    );
    expect(listButtons).toHaveLength(11);
    expect(listButtons[0].textContent).toBe("Brass lantern restoration");
    expect(listButtons[listButtons.length - 1].textContent).toBe("Wicks");

    // Open Wicks from the Pages list
    fireEvent.click(within(pagesList).getByRole("button", { name: "Wicks" }));
    const panel = await screen.findByRole("complementary", { name: "Wicks" });
    expect(within(panel).getByText(/Copper wicks arrived on Tuesday/)).toBeTruthy();

    // Follow wikilink to chimney-glass
    fireEvent.click(within(panel).getByRole("button", { name: "Open page chimney-glass" }));
    const linkedPanel = await screen.findByRole("complementary", { name: "Chimney glass" });
    expect(within(linkedPanel).getByText(/replace the cracked chimney glass/i)).toBeTruthy();

    // Check 3d-force-graph configuration: cooldownTicks, deterministic test_mode coords, toggles, destructor
    const fg = mockGraphInstances[0];
    expect(fg).toBeDefined();
    expect(fg.cooldownTicksCalls.length).toBeGreaterThan(0);
    const firstNodes = fg.graphDataCalls[0].nodes;
    expect(firstNodes).toHaveLength(11);
    expect(firstNodes.every((n) => typeof n.x === "number" && typeof n.y === "number" && typeof n.z === "number")).toBe(true);
    expect(fg.nodeValFn!(firstNodes[0])).toBeGreaterThan(0);

    // Clicking a node via 3d-force-graph callback opens its page
    const paraffinNode = firstNodes.find((n) => n.id === "paraffin")!;
    fg.onNodeClickFn!(paraffinNode);
    expect(await screen.findByRole("complementary", { name: "Paraffin" })).toBeTruthy();

    // Toggle Show summaries -> 15 nodes
    fireEvent.click(screen.getByRole("button", { name: "Show summaries" }));
    await waitFor(() => expect(fg.graphDataCalls[fg.graphDataCalls.length - 1].nodes).toHaveLength(15));

    // Toggle Colour by group -> Pages list shows group text ("workshop" / "garden") and nodeColor updates
    fireEvent.click(screen.getByRole("button", { name: "Colour by group" }));
    expect(within(pagesList).getAllByText("workshop").length).toBeGreaterThan(0);
    expect(fg.nodeColorFn).toBeDefined();

    // Close page removes the panel
    fireEvent.click(screen.getByRole("button", { name: "Close page" }));
    expect(screen.queryByRole("complementary")).toBeNull();

    // Unmount calls _destructor()
    unmount();
    expect(fg.destructorCalled).toBe(true);
  });

  it("shows PDF extracted text with page 2 marked, and marks memo Open original unavailable", async () => {
    useFixtureVault("vault");
    render(<App />);

    await screen.findByRole("region", { name: "Pages by type" });
    fireEvent.click(screen.getByRole("button", { name: "Graph" }));

    // Open Chimney glass and click PDF page 2 citation
    const pagesList = await screen.findByRole("region", { name: "Pages" });
    fireEvent.click(within(pagesList).getByRole("button", { name: "Chimney glass" }));
    const chimneyPanel = await screen.findByRole("complementary", { name: "Chimney glass" });

    fireEvent.click(within(chimneyPanel).getByRole("button", { name: "Show source raw/docs/inventory.pdf" }));
    const sourceSection = await within(chimneyPanel).findByRole("region", { name: "Source" });
    await waitFor(() => expect(within(sourceSection).getByText(/Replace the cracked chimney glass/)).toBeTruthy());

    const marks = sourceSection.querySelectorAll("mark");
    const markedText = [...marks].map((m) => m.textContent).join("");
    expect(markedText).toContain("## Page 2 (OCR)");
    expect(markedText).toContain("Replace the cracked chimney glass");
    expect(markedText).not.toContain("## Page 1");
    expect(sourceSection.textContent).not.toContain("extractor:"); // the extracted file's header is hidden (UI run, 2026-12-19)

    const pdfOpenBtn = within(sourceSection).getByRole("button", { name: "Open original" });
    expect(pdfOpenBtn.getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(pdfOpenBtn);
    expect(vaultMocks.openOriginal).toHaveBeenCalledWith("raw/docs/inventory.pdf");

    // Close source
    fireEvent.click(within(sourceSection).getByRole("button", { name: "Close source" }));
    expect(within(chimneyPanel).queryByRole("region", { name: "Source" })).toBeNull();

    // Open Pumpkins and click memo citation (has_original: false)
    fireEvent.click(within(pagesList).getByRole("button", { name: "Pumpkins" }));
    const pumpkinsPanel = await screen.findByRole("complementary", { name: "Pumpkins" });
    fireEvent.click(within(pumpkinsPanel).getByRole("button", { name: "Show source raw/audio/memo.m4a" }));

    const memoSource = await within(pumpkinsPanel).findByRole("region", { name: "Source" });
    await waitFor(() => expect(within(memoSource).getByText(/11 pumpkins this autumn/)).toBeTruthy());

    const memoMarks = memoSource.querySelectorAll("mark");
    expect([...memoMarks].map((m) => m.textContent).join("")).toContain("[00:00:10] Our garden produced 11 pumpkins this autumn.");

    const memoOpenBtn = within(memoSource).getByRole("button", { name: "Open original" });
    expect(memoOpenBtn.getAttribute("aria-disabled")).toBe("true");
    expect(memoOpenBtn.getAttribute("title")).toBeTruthy();
    vaultMocks.openOriginal.mockClear();
    fireEvent.click(memoOpenBtn);
    expect(vaultMocks.openOriginal).not.toHaveBeenCalled();
  });

  it("shows 'No text for this file' when source kind is 'none'", async () => {
    useFixtureVault("vault");
    vaultMocks.readSource.mockResolvedValueOnce({ kind: "none", text: "", has_original: true });
    render(<App />);

    await screen.findByRole("region", { name: "Pages by type" });
    fireEvent.click(screen.getByRole("button", { name: "Graph" }));
    const pagesList = await screen.findByRole("region", { name: "Pages" });
    fireEvent.click(within(pagesList).getByRole("button", { name: "Wicks" }));

    const panel = await screen.findByRole("complementary", { name: "Wicks" });
    fireEvent.click(within(panel).getByRole("button", { name: "Show source raw/docs/inventory.pdf" }));
    expect(await within(panel).findByText("No text for this file")).toBeTruthy();
  });
});

describe("Phase 7 views", () => {
  it("shows Linked from on a page and opens a linking page from it", async () => {
    useFixtureVault("vault");
    render(<App />);
    await screen.findByRole("region", { name: "Pages by type" });
    fireEvent.click(within(screen.getByRole("region", { name: "Recently updated" })).getByRole("button", { name: "Garden plan" }));
    const panel = await screen.findByRole("complementary", { name: "Garden plan" });
    const linked = within(panel).getByRole("region", { name: "Linked from" });
    fireEvent.click(within(linked).getByRole("button", { name: "Linked from Brass lantern restoration" }));
    expect(await screen.findByRole("complementary", { name: "Brass lantern restoration" })).toBeTruthy();
  });

  it("opens Appearance from the top bar and switches the theme live", async () => {
    useFixtureVault("vault");
    render(<App />);
    await screen.findByRole("region", { name: "Pages by type" });
    fireEvent.click(screen.getByRole("button", { name: "Appearance" }));
    fireEvent.click(await screen.findByRole("radio", { name: "Glassmorphism" }));
    expect(document.documentElement.dataset.theme).toBe("glass");
    fireEvent.click(screen.getByRole("button", { name: "Close appearance" }));
    expect(screen.queryByRole("radio", { name: "Glassmorphism" })).toBeNull();
  });

  it("doesn't mark a view tab as current while no vault is loaded", async () => {
    vaultMocks.vaultPath.mockResolvedValue({ path: null, test_mode: false });
    render(<App />);
    await screen.findByText("No vault chosen");
    expect(screen.getByRole("button", { name: "Dashboard" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("repaints the graph on a theme change and highlights the open page's node", async () => {
    useFixtureVault("vault", true);
    render(<App />);
    await screen.findByRole("region", { name: "Pages by type" });
    fireEvent.click(screen.getByRole("button", { name: "Graph" }));
    await screen.findByRole("region", { name: "Pages" });
    const fg = mockGraphInstances[0];
    const before = fg.nodeColorFn;
    act(() => window.dispatchEvent(new Event("lantern-themechange")));
    await waitFor(() => expect(fg.nodeColorFn).not.toBe(before));
    expect(screen.getByRole("list", { name: "Cluster colours" })).toBeTruthy();
    const node = fg.graphDataCalls[0].nodes.find((n) => n.id === "wicks")!;
    const idle = fg.nodeColorFn!(node);
    const idleSize = fg.nodeValFn!(node);
    fireEvent.click(within(screen.getByRole("region", { name: "Pages" })).getByRole("button", { name: "Wicks" }));
    await waitFor(() => expect(fg.nodeColorFn!(node)).not.toBe(idle));
    expect(fg.nodeValFn!(node)).toBe(idleSize * 4); // drawn larger too
  });

  it("stops listening for theme changes and input once the graph is gone (code review, Phase 7)", async () => {
    useFixtureVault("vault", true);
    render(<App />);
    await screen.findByRole("region", { name: "Pages by type" });
    fireEvent.click(screen.getByRole("button", { name: "Graph" }));
    await screen.findByRole("region", { name: "Pages" });
    const fg = mockGraphInstances[0];
    const canvas = fg.el;
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" })); // unmounts the graph view
    await screen.findByRole("region", { name: "Pages by type" });
    expect(fg.destructorCalled).toBe(true);
    const [colour, resumed] = [fg.nodeColorFn, fg.resumed];
    act(() => window.dispatchEvent(new Event("lantern-themechange")));
    fireEvent.pointerDown(canvas);
    expect(fg.nodeColorFn).toBe(colour);
    expect(fg.resumed).toBe(resumed);
  });
});

describe("SearchBox", () => {
  it("ranks 'Pumpkins' first for 'pumpkins', opens it on Enter, and clears on Escape", async () => {
    useFixtureVault("vault");
    render(<App />);
    await screen.findByRole("region", { name: "Pages by type" });

    const input = screen.getByLabelText("Search") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "pumpkins" } });

    const listbox = screen.getByRole("listbox");
    const buttons = within(listbox).getAllByRole("button");
    expect(buttons[0].getAttribute("aria-label")).toBe("Pumpkins");

    fireEvent.keyDown(input, { key: "Enter" });
    const panel = await screen.findByRole("complementary", { name: "Pumpkins" });
    expect(within(panel).getByText(/11 pumpkins this autumn/)).toBeTruthy();

    fireEvent.keyDown(input, { key: "Escape" });
    expect(input.value).toBe("");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("opens special pages such as Index from search and follows wikilinks from them", async () => {
    useFixtureVault("vault");
    render(<App />);
    await screen.findByRole("region", { name: "Pages by type" });

    const input = screen.getByLabelText("Search");
    fireEvent.change(input, { target: { value: "index" } });
    fireEvent.click(within(screen.getByRole("listbox")).getByRole("button", { name: "Index" }));

    const indexPanel = await screen.findByRole("complementary", { name: "Index" });
    expect(within(indexPanel).getByText("special")).toBeTruthy();
    fireEvent.click(within(indexPanel).getByRole("button", { name: "Open page wicks" }));
    expect(await screen.findByRole("complementary", { name: "Wicks" })).toBeTruthy();
  });
});

describe("Hostile vault safety", () => {
  it("renders hostile <script> title as literal text and escapes graph nodeLabel", async () => {
    useFixtureVault("hostile-vault");
    const { container } = render(<App />);

    await screen.findByRole("region", { name: "Pages by type" });
    fireEvent.click(screen.getByRole("button", { name: "Graph" }));

    const hostileTitle = "<script>alert(1)</script> & <img src=x onerror=alert(2)>";
    const pagesList = await screen.findByRole("region", { name: "Pages" });
    fireEvent.click(within(pagesList).getByRole("button", { name: hostileTitle }));

    const panel = await screen.findByRole("complementary", { name: hostileTitle });
    expect(within(panel).getByRole("heading", { level: 2, name: hostileTitle }).textContent).toBe(hostileTitle);
    for (const tag of ["script", "img", "iframe", "svg:not(.icon):not(.state-icon)"]) {
      expect(container.querySelector(tag), tag).toBeNull(); // the app's own icons carry those classes
    }

    // Safe external link calls openUrl; unsafe links stay plain text
    fireEvent.click(within(panel).getByText("safe link"));
    expect(vaultMocks.openUrl).toHaveBeenCalledWith("https://example.org");
    expect(within(panel).getByText("click me").closest("a")).toBeNull();

    const fg = mockGraphInstances[0];
    expect(fg?.nodeLabelFn).toBeDefined();
    const hostileNode = loadFixtureVault("hostile-vault").graph.nodes.find((n) => n.id === "hostile-title")!;
    expect(fg.nodeLabelFn!(hostileNode)).toBe(
      "&lt;script&gt;alert(1)&lt;/script&gt; &amp; &lt;img src=x onerror=alert(2)&gt;",
    );
    expect(fg.linkLabelFn?.()).toBe(""); // no HTML link tooltips (code review C5)
  });

  it("produces repeatable starting node coordinates in test_mode", async () => {
    useFixtureVault("vault", true);
    const first = render(<App />);
    await screen.findByRole("region", { name: "Pages by type" });
    fireEvent.click(screen.getByRole("button", { name: "Graph" }));
    await screen.findByRole("region", { name: "Pages" });
    const coords1 = mockGraphInstances[0].graphDataCalls[0].nodes.map(({ id, x, y, z }) => ({ id, x, y, z }));
    first.unmount();

    const second = render(<App />);
    await screen.findByRole("region", { name: "Pages by type" });
    fireEvent.click(screen.getByRole("button", { name: "Graph" }));
    await screen.findByRole("region", { name: "Pages" });
    const coords2 = mockGraphInstances[1].graphDataCalls[0].nodes.map(({ id, x, y, z }) => ({ id, x, y, z }));
    second.unmount();

    expect(coords2).toEqual(coords1);
  });
});
