// From the vault's graph to what the styles draw. Pure: no DOM, no three.js.
import type { Graph, GraphLink, GraphNode } from "../vault";
import type { Data } from "./types";

const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** The page's created date; graphs built before Phase 9 have none, so updated stands in (E8). */
export function createdOf(n: GraphNode): string {
  if (n.created && ISO.test(n.created)) return n.created;
  return n.updated && ISO.test(n.updated) ? n.updated : "";
}

/** Group names in one order everywhere: the styles, the legend and the Pages list share these indexes. */
export function groupNames(graph: Pick<Graph, "nodes" | "groups">): string[] {
  const names = new Set(graph.groups.map((g) => g.name));
  for (const n of graph.nodes) names.add(n.group);
  return [...names].sort((a, b) => a.localeCompare(b));
}

export function prepare(
  visible: { nodes: GraphNode[]; links: GraphLink[] },
  clusters: Graph["clusters"],
  groups: string[],
): Data {
  const dates = new Map(visible.nodes.map((n) => [n.id, createdOf(n)]));
  const nodes = [...visible.nodes].sort((a, b) => order(dates.get(a.id)!, dates.get(b.id)!) || order(a.id, b.id));
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  const ends = visible.links
    .map((l) => [index.get(l.source), index.get(l.target)])
    .filter((p): p is [number, number] => p[0] !== undefined && p[1] !== undefined)
    .sort((p, q) => Math.max(...p) - Math.max(...q) || p[0] - q[0] || p[1] - q[1]);
  const neighbours = nodes.map(() => new Set<number>());
  for (const [a, b] of ends) {
    neighbours[a].add(b);
    neighbours[b].add(a);
  }
  const times = nodes.map((n) => Date.parse(dates.get(n.id)!));
  const known = times.filter((t) => !Number.isNaN(t));
  const t0 = known[0] ?? 0; // sorted, and undated pages come first
  const span = Math.max(1, (known[known.length - 1] ?? 0) - t0);
  const groupIndex = new Map(groups.map((g, i) => [g, i]));
  return {
    nodes,
    clusters,
    index,
    pairs: Uint32Array.from(ends.flat()),
    neighbours: neighbours.map((s) => [...s]),
    groupOf: nodes.map((n) => groupIndex.get(n.group) ?? 0),
    clusterOf: nodes.map((n) => n.cluster),
    age: Float32Array.from(times, (t) => (Number.isNaN(t) ? 0 : (t - t0) / span)),
    days: [...new Set(nodes.map((n) => dates.get(n.id)!))],
  };
}

/** The timeline's day in this data: the vault can change under it, so a day that's gone becomes the last one before it. */
export function dayIn(data: Data, day: string | null): string | null {
  if (day === null || data.days.length < 2) return null;
  return data.days.filter((d) => d <= day).at(-1) ?? data.days[0];
}

/** How many nodes and links exist by the end of `day`; null means all of them. */
export function shownAt(data: Data, day: string | null): { nodes: number; links: number } {
  const all = { nodes: data.nodes.length, links: data.pairs.length / 2 };
  if (day === null) return all;
  const firstNewer = data.nodes.findIndex((n) => createdOf(n) > day);
  if (firstNewer === -1) return all;
  let links = 0;
  while (links < all.links && Math.max(data.pairs[2 * links], data.pairs[2 * links + 1]) < firstNewer) links++;
  return { nodes: firstNewer, links };
}
