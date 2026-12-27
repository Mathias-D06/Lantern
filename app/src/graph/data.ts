// From the vault's graph to what the styles draw. Pure: no DOM, no three.js.
import type { Graph, GraphLink, GraphNode } from "../vault";
import type { Data, Whole } from "./types";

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

interface Some {
  nodes: GraphNode[];
  links: GraphLink[];
}

/** Pages oldest first, and links as pairs of them, ordered by their newer end. */
function inOrder(some: Some) {
  const dates = new Map(some.nodes.map((n) => [n.id, createdOf(n)]));
  const nodes = [...some.nodes].sort((a, b) => order(dates.get(a.id)!, dates.get(b.id)!) || order(a.id, b.id));
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  const ends = some.links
    .map((l) => [index.get(l.source), index.get(l.target)])
    .filter((p): p is [number, number] => p[0] !== undefined && p[1] !== undefined)
    .sort((p, q) => Math.max(...p) - Math.max(...q) || p[0] - q[0] || p[1] - q[1]);
  return { dates, nodes, index, ends };
}

export function wholeOf(graph: Some & Pick<Graph, "clusters">): Whole {
  const { nodes, ends } = inOrder(graph);
  const named = new Map(graph.clusters.map((c) => [c.id, c]));
  const place = new Map<number, number>();
  for (const n of nodes) if (!place.has(n.cluster)) place.set(n.cluster, place.size);
  const clusterOf = Int32Array.from(nodes, (n) => place.get(n.cluster)!);
  const sizes = new Array<number>(place.size).fill(0);
  for (const c of clusterOf) sizes[c]++;
  return {
    ids: nodes.map((n) => n.id),
    clusterOf,
    clusters: [...place.keys()].map((id, k) => ({ id, name: named.get(id)?.name ?? `Cluster ${id}`, size: sizes[k] })),
    pairs: Uint32Array.from(ends.flat()),
    linksIn: Float32Array.from(nodes, (n) => n.links_in),
  };
}

export function prepare(visible: Some, clusters: Graph["clusters"], groups: string[], whole = wholeOf({ ...visible, clusters })): Data {
  const { dates, nodes, index, ends } = inOrder(visible);
  const slots = new Map(whole.ids.map((id, i) => [id, i]));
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
    whole,
    slot: Int32Array.from(nodes, (n) => slots.get(n.id)!),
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
