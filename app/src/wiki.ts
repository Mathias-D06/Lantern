// Pure logic over vault data, shared by the views. Rules mirror tools/lint_wiki.py and tools/build_graph.py.
import type { Graph, GraphLink, GraphNode, Page, Vault } from "./vault";

export const SPECIAL = new Set(["index", "log", "overview"]);
export const WIKILINK = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g;

/** As lint_wiki.slugify: lowercase, every run of other characters becomes one "-". */
export function slugify(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/** As lint_wiki.resolve: the exact slug first, then its slug form (docs/decisions.md, K7). */
export function resolveLink(target: string, slugs: Set<string>): { slug: string; exact: boolean } | null {
  const t = target.trim();
  if (slugs.has(t)) return { slug: t, exact: true };
  const form = slugify(t);
  return slugs.has(form) ? { slug: form, exact: false } : null;
}

/** The page body without its frontmatter. */
export function pageBody(text: string): string {
  const lines = text.split("\n");
  if (lines[0]?.trim() !== "---") return text;
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === "---");
  return end === -1 ? text : lines.slice(end + 1).join("\n");
}

export function pageTitle(page: Page): string {
  const m = /^# +(.+?)(?:[ \t]+#+)?[ \t]*$/m.exec(pageBody(page.text));
  return m ? m[1] : page.slug;
}

export interface Citation {
  path: string; // vault-relative, e.g. "raw/docs/a b.pdf"
  page?: number;
  seconds?: number;
}

/** A footnote link into raw/ ("../raw/a%20b.pdf#page=4"), decoded as lint does; null for anything else. */
export function decodeCitation(href: string): Citation | null {
  const hash = href.indexOf("#");
  const rawPath = hash === -1 ? href : href.slice(0, hash);
  const fragment = hash === -1 ? "" : href.slice(hash + 1);
  let path: string;
  try {
    path = decodeURIComponent(rawPath);
  } catch {
    return null;
  }
  // Rust refuses these too; refusing here keeps them from looking like citations (code review C6).
  if (!path.startsWith("../raw/") || path.split("/").includes("..", 1) || /[\\:\0]/.test(path)) return null;
  const citation: Citation = { path: path.slice(3) };
  const page = /^page=(\d+)$/.exec(fragment);
  const time = /^t=(\d+(?:\.\d+)?)$/.exec(fragment);
  if (page) citation.page = Number(page[1]);
  if (time) citation.seconds = Number(time[1]);
  return citation;
}

/** [first, last] line indexes of the cited part of a source: a "## Page N" section, or a transcript line. */
export function citedLines(text: string, citation: Citation): [number, number] | null {
  const lines = text.split("\n");
  if (citation.page !== undefined) {
    const start = lines.findIndex((l) => new RegExp(`^## Page ${citation.page}\\b`).test(l));
    if (start === -1) return null;
    const next = lines.findIndex((l, i) => i > start && /^## Page \d+/.test(l));
    return [start, (next === -1 ? lines.length : next) - 1];
  }
  if (citation.seconds !== undefined) {
    let found = -1;
    lines.forEach((l, i) => {
      const m = /^\[(\d+):(\d\d):(\d\d)\]/.exec(l);
      if (m && Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) <= citation.seconds!) found = i;
    });
    return found === -1 ? null : [found, found];
  }
  return null;
}

export interface Stats {
  byType: Record<string, number>;
  rawFiles: number;
  unsummarised: number;
  recent: GraphNode[];
  clusters: Graph["clusters"];
  groups: Graph["groups"];
}

export function stats(vault: Vault): Stats {
  const byType: Record<string, number> = {};
  for (const n of vault.graph.nodes) byType[n.type] = (byType[n.type] ?? 0) + 1;
  const summarised = new Set(vault.graph.nodes.filter((n) => n.type === "source-summary").flatMap((n) => n.sources));
  const recent = [...vault.graph.nodes]
    // A missing updated sorts last instead of throwing (code review C3).
    .sort((a, b) => order(b.updated ?? "", a.updated ?? "") || order(a.id, b.id))
    .slice(0, 10);
  return {
    byType,
    rawFiles: vault.rawFiles.length,
    unsummarised: vault.rawFiles.filter((p) => !summarised.has(p)).length,
    recent,
    clusters: vault.graph.clusters,
    groups: vault.graph.groups,
  };
}

/** A fresh copy of the graph to hand to 3d-force-graph, which mutates what it's given (plan review P7). */
export function visibleGraph(graph: Graph, showSummaries: boolean): { nodes: GraphNode[]; links: GraphLink[] } {
  const nodes = graph.nodes.filter((n) => showSummaries || n.type !== "source-summary").map((n) => ({ ...n }));
  const ids = new Set(nodes.map((n) => n.id));
  // Only the known fields: an extra "name" would become 3d-force-graph's HTML link label (code review C5).
  const links = graph.links
    .filter((l) => ids.has(l.source) && ids.has(l.target))
    .map(({ source, target, weight }) => ({ source, target, weight }));
  return { nodes, links };
}

/** The local date as YYYY-MM-DD (not toISOString, which is UTC and can be a day off). */
export function localDate(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** FNV-1a, 32-bit: a small synchronous hash, the same on every machine (docs/plans/phase-6.md, W6). */
function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text)) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

const order = (a: string | number, b: string | number) => (a < b ? -1 : a > b ? 1 : 0); // never localeCompare

/** The "Today" card: three of the longest-unvisited content pages, a different set each day (W6, plan review P3-P4). */
export function todayPicks(graph: Graph, date: string): GraphNode[] {
  // Two different hashes: if one hash both chose which tied pages enter the pool and ordered the pool,
  // the tied pages that got in would also tend to come first, beating older pages (code review C1).
  const tie = new Map<string, number>();
  const pick = new Map<string, number>();
  for (const n of graph.nodes) {
    tie.set(n.id, fnv1a(`tie\n${date}\n${n.id}`));
    pick.set(n.id, fnv1a(`pick\n${date}\n${n.id}`));
  }
  const updated = (n: GraphNode) => (typeof n.updated === "string" && /^\d{4}-\d{2}-\d{2}$/.test(n.updated) ? n.updated : "");
  const content = graph.nodes
    .filter((n) => n.type !== "source-summary")
    .sort((a, b) => order(updated(a), updated(b)) || order(tie.get(a.id)!, tie.get(b.id)!) || order(a.id, b.id));
  const pool = content.slice(0, Math.max(Math.ceil(content.length / 2), Math.min(content.length, 6)));
  return pool.sort((a, b) => order(pick.get(a.id)!, pick.get(b.id)!) || order(a.id, b.id)).slice(0, 3);
}

/** Pages that link to `slug`, by title (docs/plans/phase-7.md, "Linked from"). Graph links are directed. */
export function backlinks(graph: Graph, slug: string): GraphNode[] {
  const from = new Set(graph.links.filter((l) => l.target === slug && l.source !== slug).map((l) => l.source));
  return graph.nodes.filter((n) => from.has(n.id)).sort((a, b) => order(a.title, b.title) || order(a.id, b.id));
}
