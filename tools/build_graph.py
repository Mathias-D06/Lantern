#!/usr/bin/env python3
"""Build vault/graph/graph.json from the wiki: nodes, links, link counts, groups and clusters.

The Phase 5 viewer reads it. It is committed, rebuilt by Ingest and Edit, and checked by the pre-commit hook.
The same wiki always gives the same bytes. Design: docs/plans/phase-4.md (K1-K8).

Three ideas come from graphify (Graphify-Labs/graphify, Apache-2.0), with no code copied: vault-wide [[link]]
resolution with a fixed tie-break, canonical sorted JSON with deterministic cluster numbering, and clusters
named after their best-linked page.

Usage: python tools/build_graph.py [--vault DIR] [--check]
"""
import argparse
import json
import os
import sys
from collections import Counter, defaultdict
from pathlib import Path

import lint_wiki as lw

REPO = Path(__file__).resolve().parent.parent
VERSION = 1


def read_nodes(vault):
    """{slug: {title, type, group, sources, created, updated, targets}} for every typed page; targets are resolved links."""
    wiki = vault / "wiki"
    files = sorted(p for p in wiki.glob("*.md") if p.is_file())
    slugs = {p.stem for p in files}
    nodes = {}
    for path in files:
        if path.stem in lw.SPECIAL:
            continue
        text = lw.read_page(path)
        raw, body = lw.split_frontmatter(text)
        fm, _ = lw.check_frontmatter(raw)
        targets = [found[0] for found in (lw.resolve(t, slugs) for t in lw.WIKILINK.findall(lw.strip_code(body)))
                   if found]
        nodes[path.stem] = {"title": lw.page_title(body, path.stem), "type": fm["type"], "group": fm["group"],
                            "sources": fm["sources"], "created": fm["created"].isoformat(),
                            "updated": fm["updated"].isoformat(), "targets": targets}
    return nodes


def clusters_of(nodes, weights):
    """{slug: cluster key} by deterministic greedy modularity (Clauset-Newman-Moore style).

    Links count as undirected edges, both directions summed. Each step merges the two connected clusters whose
    merge raises modularity most, ties going to the pair whose smallest member slugs sort first.
    """
    edges = defaultdict(int)  # integer weights: gains are compared exactly, no float ties
    for (a, b), w in weights.items():
        edges[tuple(sorted((a, b)))] += w
    total = sum(edges.values())
    degree = Counter()
    for (a, b), w in edges.items():
        degree[a] += w
        degree[b] += w
    members = {n: {n} for n in nodes}  # a cluster's key is its smallest member slug
    owner = {n: n for n in nodes}
    cdeg = {n: degree[n] for n in nodes}
    while total:
        # shortcut: each step rescans every edge, about O(pages x links); a heap of merge gains if builds get slow.
        between = defaultdict(int)
        for (a, b), w in edges.items():
            ca, cb = sorted((owner[a], owner[b]))
            if ca != cb:
                between[(ca, cb)] += w
        best = None
        for (ca, cb), w in sorted(between.items()):
            gain = 2 * total * w - cdeg[ca] * cdeg[cb]  # the modularity gain times 2*total^2, so the sign and order hold
            if best is None or gain > best[0]:
                best = (gain, ca, cb)
        if best is None or best[0] <= 0:
            break
        _, keep, gone = best
        for n in members[gone]:
            owner[n] = keep
        members[keep] |= members.pop(gone)
        cdeg[keep] += cdeg.pop(gone)
    return owner


def build(vault):
    nodes = read_nodes(vault)
    weights = Counter()
    for slug, node in nodes.items():
        for target in node["targets"]:
            if target in nodes and target != slug:  # special pages aren't nodes; self-links are dropped
                weights[(slug, target)] += 1
    links_in = Counter(t for _, t in weights)
    links_out = Counter(s for s, _ in weights)
    owner = clusters_of(nodes, weights)

    groups = defaultdict(list)
    for slug in nodes:
        groups[owner[slug]].append(slug)
    named = []
    for members in groups.values():
        name = min(members, key=lambda s: (-links_in[s], s))
        named.append((len(members), name, members))
    named.sort(key=lambda c: (-c[0], c[1]))
    cluster_id = {slug: i for i, (_, _, members) in enumerate(named) for slug in members}

    graph = {
        "version": VERSION,
        "nodes": [{"id": slug, "title": n["title"], "type": n["type"], "group": n["group"],
                   "cluster": cluster_id[slug], "links_in": links_in[slug], "links_out": links_out[slug],
                   "sources": n["sources"], "created": n["created"], "updated": n["updated"]} for slug, n in sorted(nodes.items())],
        "links": [{"source": s, "target": t, "weight": w} for (s, t), w in sorted(weights.items())],
        "clusters": [{"id": i, "name": name, "size": size} for i, (size, name, _) in enumerate(named)],
        "groups": [{"name": g, "size": c} for g, c in sorted(Counter(n["group"] for n in nodes.values()).items())],
    }
    return json.dumps(graph, indent=2, sort_keys=True, ensure_ascii=False) + "\n"


def main(argv=None):
    parser = argparse.ArgumentParser(description="Build vault/graph/graph.json from the wiki.")
    parser.add_argument("--vault", type=Path, default=REPO / "vault", help="vault folder (default: the repo's vault/)")
    parser.add_argument("--check", action="store_true", help="exit 1 if graph.json is missing or out of date")
    args = parser.parse_args(argv)
    if not (args.vault / "wiki").is_dir():
        print(f"error: {args.vault / 'wiki'} is not a folder", file=sys.stderr)
        return 1
    findings, _ = lw.lint(args.vault)
    errors = [f for f in findings if f[0] == "error"]
    if errors:  # a graph is only built from a valid wiki
        print(f"error: lint reports {len(errors)} errors; fix them first (python tools/lint_wiki.py)", file=sys.stderr)
        return 1
    text = build(args.vault)
    target = args.vault / "graph" / "graph.json"
    if args.check:
        current = target.read_bytes() if target.is_file() else None
        if current != text.encode("utf-8"):
            print(f"error: {target.as_posix()} is {'missing' if current is None else 'out of date'}; "
                  "run python tools/build_graph.py", file=sys.stderr)
            return 1
        print("Graph: up to date")
        return 0
    target.parent.mkdir(parents=True, exist_ok=True)
    part = target.with_name(target.name + ".part")
    part.write_bytes(text.encode("utf-8"))
    os.replace(part, target)
    graph = json.loads(text)
    print(f"Graph: {len(graph['nodes'])} nodes, {len(graph['links'])} links, {len(graph['clusters'])} clusters")
    return 0


if __name__ == "__main__":
    sys.exit(main())
