// Invented graphs: for `--demo`, the speed page and the tests. The same numbers always give the same pages.
import type { Graph, GraphNode, Vault } from "../vault";
import { rng } from "./random";

const ADJ = "amber brass copper cedar quiet hollow northern salt winter summer paper glass iron silver velvet linen harbour orchard meadow ember tidal mossy cobalt saffron rustic lunar willow juniper granite crimson pale distant early late narrow wide golden misty".split(" ");
const NOUN = "wick chimney kettle garden ledger pumpkin river compass journal sketch harvest bridge ferry orchard beacon recipe letter melody workshop trellis notebook cellar quilt sail tide almanac loom mortar glaze hinge sparrow heron fern thicket kiln anvil archive voyage festival lantern".split(" ");
const TYPES: GraphNode["type"][] = ["topic", "source-summary", "project", "topic", "person", "topic", "decision", "source-summary"];

/** `clusters`: how many, of uneven size, or the size of each. Every cluster has a page among the first ones. */
export function inventGraph(pages: number, clusters: number | readonly number[] = 9): Graph {
  const { u } = rng(20261222);
  const sizes = typeof clusters === "number" ? null : [...clusters];
  const count = sizes ? sizes.length : (clusters as number);
  const total = sizes ? sizes.reduce((a, b) => a + b, 0) : pages;
  const nodes: GraphNode[] = [];
  const links: Graph["links"] = [];
  const members: number[][] = Array.from({ length: count }, () => []);
  const homeOf = (i: number) => {
    const any = u();
    if (!sizes) return i < count ? i : Math.floor(any ** 1.6 * count);
    let k = Math.floor(any * (total - i)); // dealt out like a shuffled pack, so the given sizes come out exactly
    return sizes.findIndex((s, c) => (k -= s - members[c].length) < 0);
  };
  for (let i = 0; i < total; i++) {
    const cluster = homeOf(i);
    const date = new Date(Date.UTC(2024, 0, 1 + Math.floor((i / total) * 900))).toISOString().slice(0, 10);
    const words = `${ADJ[Math.floor(u() * ADJ.length)]} ${NOUN[Math.floor(u() * NOUN.length)]}`;
    nodes.push({
      id: `${words.replace(" ", "-")}-${i}`, title: `${words[0].toUpperCase()}${words.slice(1)} ${i}`, type: TYPES[i % TYPES.length],
      group: `group ${cluster % 5}`, cluster, links_in: 0, links_out: 0, sources: [], created: date, updated: date,
    });
    const own = members[cluster];
    const to = new Set<number>();
    for (let k = 0; own.length && k < 1 + Math.floor(u() * 3); k++) to.add(own[Math.floor(u() ** 2.5 * own.length)]);
    if (i > 9 && u() < 0.12) to.add(Math.floor(u() * i));
    for (const j of to) {
      links.push({ source: nodes[i].id, target: nodes[j].id, weight: 1 });
      nodes[i].links_out++;
      nodes[j].links_in++;
    }
    own.push(i);
  }
  const groups = [...new Set(nodes.map((n) => n.group))].sort();
  return {
    version: 1, nodes, links,
    // Named after its best-linked page, as tools/build_graph.py does.
    clusters: members.map((m, id) => ({ id, name: nodes[m.reduce((a, b) => (nodes[b].links_in > nodes[a].links_in ? b : a), m[0])]?.id ?? "", size: m.length })),
    groups: groups.map((name) => ({ name, size: nodes.filter((n) => n.group === name).length })),
  };
}

/** What `--demo 1500` or `--demo 1500,120` asks for, kept within what the app is tested with. */
export function demoSize(text: string): { pages: number; clusters: number } {
  const [p, c] = text.split(",").map((s) => Number.parseInt(s, 10));
  const pages = Math.min(10_000, Math.max(1, Number.isNaN(p) ? 1500 : p));
  return { pages, clusters: Math.min(400, pages, Math.max(1, c || Math.round(Math.sqrt(pages) / 2))) };
}

/** A vault that exists only in this window: nothing is read from disk or written to it. */
export function demoVault(text: string): Vault {
  const { pages, clusters } = demoSize(text);
  const graph = inventGraph(pages, clusters);
  const linked = new Map<string, string[]>();
  for (const l of graph.links) linked.set(l.source, [...(linked.get(l.source) ?? []), l.target]);
  return {
    graph, rawFiles: [],
    pages: graph.nodes.map((n) => ({
      slug: n.id,
      text: `---\ntype: ${n.type}\n---\n\n# ${n.title}\n\nAn invented page, for looking at the graph.\n\n${(linked.get(n.id) ?? []).map((t) => `- [[${t}]]`).join("\n")}\n`,
    })),
  };
}
