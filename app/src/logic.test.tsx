// Tests for the shared frontend logic (docs/plans/phase-5.md, "Tests").
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { escapeHtml } from "./escape";
import { PageMarkdown } from "./markdown";
import { search } from "./search";
import type { Graph, Page, Vault } from "./vault";
import { backlinks, citedLines, decodeCitation, localDate, pageBody, pageTitle, resolveLink, slugify, stats, todayPicks, visibleGraph } from "./wiki";
import type { GraphNode } from "./vault";

const APP = join(__dirname, "..");
const REPO = join(APP, "..");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

function loadVault(name: string): Vault {
  const root = join(APP, "fixtures", name);
  const graph = JSON.parse(readFileSync(join(root, "graph", "graph.json"), "utf-8")) as Graph;
  const pages = readdirSync(join(root, "wiki"))
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => ({ slug: f.slice(0, -3), text: readFileSync(join(root, "wiki", f), "utf-8").replace(/\r\n/g, "\n") }));
  const rawFiles = walk(join(root, "raw"))
    .map((p) => relative(root, p).replace(/\\/g, "/"))
    .filter((p) => !p.split("/").some((part) => part.startsWith(".")));
  return { graph, pages, rawFiles };
}

describe("links", () => {
  it("resolves like lint_wiki.resolve on the shared cases", () => {
    const cases = JSON.parse(readFileSync(join(REPO, "tools", "tests", "fixtures", "resolve-cases.json"), "utf-8"));
    for (const c of cases) {
      const got = resolveLink(c.target, new Set(c.slugs));
      expect(got ? [got.slug, got.exact] : null, c.target).toEqual(c.expect);
    }
    expect(slugify("Sleep Habits!")).toBe("sleep-habits");
  });

  it("decodes footnote citations and finds the cited lines", () => {
    expect(decodeCitation("../raw/a%20b.pdf#page=4")).toEqual({ path: "raw/a b.pdf", page: 4 });
    expect(decodeCitation("../raw/audio/memo.m4a#t=83")).toEqual({ path: "raw/audio/memo.m4a", seconds: 83 });
    expect(decodeCitation("../raw/notes/n.md")).toEqual({ path: "raw/notes/n.md" });
    expect(decodeCitation("../raw/a.pdf#page=2#x")).toEqual({ path: "raw/a.pdf" }); // split at the first # only
    for (const bad of ["../raw/../../x.md", "../wiki/a.md", "https://a.org/raw/x", "../raw/%zz",
                       "../raw/..%5C..%5Cx.md", "../raw/C:/x.md", "../raw/a.md%00"]) {
      expect(decodeCitation(bad), bad).toBeNull();
    }
    const pdf = "## Page 1\n\none\n\n## Page 2 (OCR)\n\ntwo\n";
    expect(citedLines(pdf, { path: "x", page: 2 })).toEqual([4, 7]);
    expect(citedLines(pdf, { path: "x", page: 9 })).toBeNull();
    const memo = "[00:00:00] a\n[00:00:05] b\n[00:01:23] c";
    expect(citedLines(memo, { path: "x", seconds: 7 })).toEqual([1, 1]);
    expect(citedLines(memo, { path: "x", seconds: 83 })).toEqual([2, 2]);
  });
});

describe("pages, search and stats", () => {
  const vault = loadVault("vault");

  it("strips frontmatter and reads titles", () => {
    const page = vault.pages.find((p) => p.slug === "wicks")!;
    expect(pageBody(page.text).startsWith("---")).toBe(false);
    expect(pageTitle(page)).toBe("Wicks");
    expect(pageTitle({ slug: "x", text: "no heading" })).toBe("x");
  });

  it("ranks title matches above body matches", () => {
    const hits = search(vault.pages, "pumpkins");
    expect(hits[0].slug).toBe("pumpkins");
    expect(hits.every((h, i) => i === 0 || hits[i - 1].score >= h.score)).toBe(true);
    expect(search(vault.pages, "   ")).toEqual([]);
    expect(search(vault.pages, "zzzz")).toEqual([]);
  });

  it("counts the dashboard from the fake vault", () => {
    const s = stats(vault);
    expect(s.byType).toEqual({ project: 2, topic: 7, decision: 1, person: 1, "source-summary": 4 });
    expect(s.rawFiles).toBe(3); // the memo's recording is absent on purpose
    expect(s.unsummarised).toBe(0);
    expect(s.recent).toHaveLength(10);
    expect(s.clusters).toHaveLength(2);
  });

  it("hides summaries and their links, on a copy", () => {
    const shown = visibleGraph(vault.graph, false);
    expect(shown.nodes.some((n) => n.type === "source-summary")).toBe(false);
    const ids = new Set(shown.nodes.map((n) => n.id));
    expect(shown.links.every((l) => ids.has(l.source) && ids.has(l.target))).toBe(true);
    shown.nodes[0].title = "mutated";
    expect(vault.graph.nodes.some((n) => n.title === "mutated")).toBe(false);
    expect(visibleGraph(vault.graph, true).nodes).toHaveLength(15);
  });
});

describe("today picks (docs/plans/phase-6.md, W6)", () => {
  const vault = loadVault("vault");
  const node = (id: string, updated: string, type: GraphNode["type"] = "topic") =>
    ({ id, title: id, type, group: "g", cluster: 0, links_in: 0, links_out: 0, sources: [], updated }) as GraphNode;
  const graphOf = (nodes: GraphNode[]) => ({ ...vault.graph, nodes });
  const ids = (picks: GraphNode[]) => picks.map((n) => n.id);

  it("gives three content pages, the same all day, different on other days", () => {
    const first = ids(todayPicks(vault.graph, "2026-12-20"));
    expect(first).toHaveLength(3);
    expect(ids(todayPicks(vault.graph, "2026-12-20"))).toEqual(first);
    const content = new Set(vault.graph.nodes.filter((n) => n.type !== "source-summary").map((n) => n.id));
    expect(first.every((id) => content.has(id))).toBe(true);
    const days = Array.from({ length: 10 }, (_, i) => ids(todayPicks(vault.graph, `2027-01-${String(i + 1).padStart(2, "0")}`)).join());
    expect(new Set(days).size).toBeGreaterThan(1);
  });

  it("favours the oldest pages, rotates ties and small wikis, and never throws", () => {
    const old = ["a", "b", "c", "d"].map((id) => node(id, "2025-01-01"));
    const recent = ["e", "f", "g", "h", "i", "j", "k", "l"].map((id) => node(id, "2026-12-01"));
    // 12 pages: the pool is the 6 oldest (all 4 old ones, plus 2 recent ones that rotate by the day's hash).
    const oldSeen = new Set<string>();
    for (let d = 1; d <= 28; d++) {
      const picks = ids(todayPicks(graphOf([...recent, ...old]), `2027-02-${String(d).padStart(2, "0")}`));
      expect(picks.some((id) => "abcd".includes(id)), picks.join()).toBe(true); // 3 of 6, with 4 old: at least one
      picks.filter((id) => "abcd".includes(id)).forEach((id) => oldSeen.add(id));
    }
    expect(oldSeen.size).toBe(4);
    const tied = ["p", "q", "r", "s", "t", "u", "v", "w"].map((id) => node(id, "2026-12-01"));
    const seen = new Set<string>();
    for (let d = 1; d <= 28; d++) todayPicks(graphOf(tied), `2027-03-${String(d).padStart(2, "0")}`).forEach((n) => seen.add(n.id));
    expect(seen.size).toBe(8); // same-day pages all take turns, not just the first slugs
    const five = ["m", "n", "o", "x", "y"].map((id, i) => node(id, `2026-0${i + 1}-01`));
    const sets = new Set(Array.from({ length: 14 }, (_, d) => ids(todayPicks(graphOf(five), `2027-04-${String(d + 1).padStart(2, "0")}`)).sort().join()));
    expect(sets.size).toBeGreaterThan(1); // a five-page wiki doesn't show the same three every day
    expect(ids(todayPicks(graphOf([node("solo", "2026-01-01"), node("s", "2026-01-01", "source-summary")]), "2027-01-01"))).toEqual(["solo"]);
    expect(todayPicks(graphOf([]), "2027-01-01")).toEqual([]);
    const missing = { ...node("bad", ""), updated: undefined } as unknown as GraphNode;
    expect(() => todayPicks(graphOf([missing, node("ok", "2026-01-01")]), "2027-01-01")).not.toThrow();
  });

  // Added after Neon's code review (C5): fixed picks, so a change to the rule shows up as a failing test.
  it("pins the fake vault's picks for one date, and ranks a missing updated as oldest", () => {
    expect(ids(todayPicks(vault.graph, "2026-12-20"))).toEqual(["restoration-log", "jane-doe", "seed-swap"]);
    const nodes = [...["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => node(id, "2026-06-01")),
                   ...["w", "x", "y", "z"].map((id) => node(id, "2026-12-01"))];
    const missing = { ...node("undated", ""), updated: undefined } as unknown as GraphNode;
    let seen = 0;
    for (let d = 1; d <= 28; d++) {
      if (ids(todayPicks(graphOf([...nodes, missing]), `2027-05-${String(d).padStart(2, "0")}`)).includes("undated")) seen++;
    }
    expect(seen).toBeGreaterThan(0); // in the pool every day as the oldest, so it comes up
  });

  it("uses the local date, not UTC", () => {
    expect(localDate(new Date(2026, 11, 31, 23, 59))).toBe("2026-12-31");
    expect(localDate(new Date(2027, 0, 1, 0, 1))).toBe("2027-01-01");
  });
});

describe("safety", () => {
  it("escapes labels", () => {
    expect(escapeHtml(`<img src=x onerror="a('b')"> & co`)).toBe(
      "&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt; &amp; co",
    );
  });

  it("renders hostile page content as text, and only safe links as links", () => {
    const hostile: Page = loadVault("hostile-vault").pages.find((p) => p.slug === "hostile-title")!;
    const onWikilink = vi.fn();
    const onCitation = vi.fn();
    const onExternal = vi.fn();
    const { container } = render(
      <PageMarkdown
        body={pageBody(hostile.text)}
        slugs={new Set(["hostile-title", "plain-page"])}
        onWikilink={onWikilink}
        onCitation={onCitation}
        onExternal={onExternal}
      />,
    );
    for (const tag of ["script", "img", "iframe", "svg", "b"]) {
      expect(container.querySelector(tag), tag).toBeNull();
    }
    expect(container.textContent).toContain("<script>alert(1)</script>");
    expect(container.textContent).toContain("[image: a remote picture]");
    // External links are buttons (code review C6): no <a href> outside in-page footnote anchors at all.
    const anchors = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(anchors.filter((h) => h && !h.startsWith("#"))).toEqual([]);
    expect(screen.getAllByRole("button", { name: /^Open link / }).map((b) => b.textContent)).toEqual(["safe link"]);
    expect(screen.getByText("click me").closest("a, button")).toBeNull();
    fireEvent.click(screen.getByText("safe link"));
    expect(onExternal).toHaveBeenCalledWith("https://example.org");
    fireEvent.click(screen.getByRole("button", { name: "Open page plain-page" }));
    expect(onWikilink).toHaveBeenCalledWith("plain-page");
    fireEvent.click(screen.getByRole("button", { name: "Show source raw/notes/ok.md" }));
    expect(onCitation).toHaveBeenCalledWith({ path: "raw/notes/ok.md" });
    expect(screen.queryByRole("button", { name: /outside\.md/ })).toBeNull(); // ../raw/../../ isn't a citation
  });

  it("makes only http(s):// and mailto: into links (code review C6, C9)", () => {
    const body = "[a](mailto:a@b.org) [b](file:///C:/x) [c](http:x) [d](https://a.org) [[x]] [e [[x]]](https://a.org)";
    const onExternal = vi.fn();
    render(<PageMarkdown body={body} slugs={new Set(["x"])} onWikilink={vi.fn()} onCitation={vi.fn()} onExternal={onExternal} />);
    const external = screen.getAllByRole("button", { name: /^Open link / }).map((b) => b.getAttribute("aria-label"));
    expect(external).toEqual(["Open link mailto:a@b.org", "Open link https://a.org", "Open link https://a.org"]);
    expect(screen.getByText("b").closest("button")).toBeNull();
    expect(screen.getByText("c").closest("button")).toBeNull();
    expect(screen.getAllByRole("button", { name: "Open page x" })).toHaveLength(1); // none nested in a link
  });

  it("counts raw files without a summary", () => {
    expect(stats(loadVault("hostile-vault")).unsummarised).toBe(4);
  });

  it("never uses dangerouslySetInnerHTML", () => {
    const sources = walk(join(APP, "src")).filter((p) => /\.(ts|tsx)$/.test(p) && !p.endsWith("logic.test.tsx"));
    for (const path of sources) {
      expect(readFileSync(path, "utf-8").includes("dangerouslySetInnerHTML"), path).toBe(false);
    }
  });
});

describe("Phase 7 reading helpers", () => {
  const vault = loadVault("vault");

  it("lists the pages that link to a page, by title, without itself", () => {
    const from = backlinks(vault.graph, "garden-plan").map((n) => n.id);
    expect(from).toContain("brass-lantern"); // a one-way link: garden-plan doesn't link back
    expect(from).not.toContain("garden-plan");
    expect(backlinks(vault.graph, "restoration-log").map((n) => n.id)).toEqual(["src-inventory", "src-workshop"]); // only their Fed into
    const titles = backlinks(vault.graph, "wicks").map((n) => n.title);
    expect(titles).toEqual([...titles].sort());
  });

  it("gives each search hit the first matching body line as plain text", () => {
    const hit = search(vault.pages, "seventeen").find((h) => h.slug === "paraffin")!;
    expect(hit.snippet).toBe("There are seventeen crates of paraffin.");
    expect(search(vault.pages, "wicks").every((h) => !h.snippet.includes("[^"))).toBe(true);
  });

  it("shows a bare wikilink as its page title, and an aliased one as written", () => {
    const titles = new Map([["wicks", "Wicks"], ["paraffin", "Paraffin"]]);
    render(
      <PageMarkdown body="See [[wicks]] and [[paraffin|fuel]]." slugs={new Set(["wicks", "paraffin"])} titles={titles}
        onWikilink={() => {}} onCitation={() => {}} onExternal={() => {}} />,
    );
    expect(screen.getByRole("button", { name: "Open page wicks" }).textContent).toBe("Wicks");
    expect(screen.getByRole("button", { name: "Open page paraffin" }).textContent).toBe("fuel");
  });
});
