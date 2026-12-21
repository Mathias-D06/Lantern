#!/usr/bin/env python3
"""Write fake graph.json files for the Phase 8 graph-style prototypes (docs/plans/phase-8.md, step 1).

Everything is synthetic: titles from word lists, made-up groups, sources and dates. The schema is
build_graph.py's plus `created` (docs/decisions.md F3), and the bytes are the same on every run.

- graph-small.json   150 nodes, committed
- graph-medium.json  1,500 nodes, committed
- graph-large.json   10,000 nodes, git-ignored (rebuild with this script)

Nodes grow in date order inside planted communities: each new page links to older ones, mostly in its own
community and in proportion to how linked they already are, so a few hubs and many leaves appear, with a few
bridges between communities. Small and medium are clustered by build_graph.clusters_of; it is O(N^2), so large
uses the planted communities, numbered and named by build_graph's rules.

Usage: python tools/tests/make_graph_fixtures.py [--only small|medium|large]
"""
import argparse
import json
import random
import sys
from collections import Counter
from datetime import date, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path.insert(0, str(REPO / "tools"))
import build_graph as bg  # noqa: E402

OUT = REPO / "app" / "fixtures" / "graphs"
SIZES = {"small": 150, "medium": 1500, "large": 10000}
SEED = 20261221
END = date(2026, 12, 20)
DAYS = 3 * 365

TYPES = [("topic", 34), ("project", 14), ("person", 14), ("decision", 10), ("source-summary", 28)]
GROUPS = ["workshop", "garden", "reading", "music", "travel", "kitchen", "health", "family", "work", "harbour"]
ADJ = ("amber brass copper cedar quiet hollow northern salt winter summer paper glass iron silver velvet "
       "linen lantern harbour orchard meadow ember tidal mossy cobalt saffron rustic lunar willow juniper "
       "granite crimson pale distant early late narrow wide golden misty").split()
NOUN = ("wick chimney kettle garden ledger pumpkin river compass journal sketch harvest bridge ferry orchard "
        "beacon recipe letter melody workshop trellis notebook cellar quilt sail tide almanac loom mortar "
        "glaze hinge sparrow heron fern thicket kiln anvil archive voyage festival lantern").split()
FIRST = "Ada Bram Cleo Dara Esme Finn Gil Hana Ivo Juno Kai Lena Milo Nia Oren Pia Remy Sol Tova Uma".split()
LAST = "Ash Birch Coal Dunn Elm Frost Gale Hale Ivory Jett Kerr Lark Moss Nash Oakes Pike Reed Stone Thorn Vale".split()


def slugify(title):
    return "-".join("".join(c if c.isalnum() else " " for c in title.lower()).split())


def make(n, seed):
    rnd = random.Random(seed)
    k = max(4, round(n ** 0.5 / 2))  # 6, 19, 50 communities
    weights_c = [1 / (i + 1) ** 0.7 for i in range(k)]  # uneven community sizes
    homes = [rnd.choice(GROUPS) for _ in range(k)]
    titles, taken = [], set()

    def new_title(type_):
        while True:
            if type_ == "person":
                t = f"{rnd.choice(FIRST)} {rnd.choice(LAST)}"
            elif type_ == "source-summary":
                t = f"Notes on {rnd.choice(ADJ)} {rnd.choice(NOUN)}"
            elif type_ == "decision":
                t = f"Use {rnd.choice(ADJ)} {rnd.choice(NOUN)}"
            else:
                t = f"{rnd.choice(ADJ).title()} {rnd.choice(NOUN)}"
            for i in range(1, 100):
                cand = t if i == 1 else f"{t} {i}"
                if slugify(cand) not in taken:
                    taken.add(slugify(cand))
                    return cand

    nodes = []  # in creation order
    degree = Counter()
    members = [[] for _ in range(k)]
    weights = Counter()
    for i in range(n):
        type_ = rnd.choices([t for t, _ in TYPES], [w for _, w in TYPES])[0]
        c = rnd.choices(range(k), weights_c)[0]
        title = new_title(type_)
        slug = slugify(title)
        group = homes[c] if rnd.random() < 0.8 else rnd.choice(GROUPS)
        created = END - timedelta(days=DAYS - (DAYS * i) // n)
        age = (END - created).days
        updated = created + timedelta(days=min(age, int(rnd.expovariate(1 / 40))))
        sources = [f"raw/notes/{slug}.md"] if type_ == "source-summary" else sorted(
            {f"raw/notes/{rnd.choice(NOUN)}-{rnd.randrange(1, 400)}.md" for _ in range(rnd.randint(1, 3))})
        nodes.append({"id": slug, "title": title, "type": type_, "group": group, "community": c,
                      "created": created.isoformat(), "updated": updated.isoformat(), "sources": sources})
        # Links to older pages: summaries are leaves pointing at a few topics; others link more.
        m = rnd.randint(1, 3) if type_ == "source-summary" else min(6, 1 + int(rnd.expovariate(1 / 2.2)))
        for _ in range(m):
            pool = members[c] if (members[c] and rnd.random() < 0.9) else [x for x in range(i)]
            if not pool:
                break
            target = rnd.choices(pool, [degree[x] + 1 for x in pool])[0]
            if target == i:
                continue
            w = 1 if rnd.random() < 0.85 else rnd.randint(2, 3)
            weights[(slug, nodes[target]["id"])] += w
            degree[target] += 1
            degree[i] += 1
        members[c].append(i)
        if type_ != "source-summary" and rnd.random() < 0.2 and i > 0:  # an older page links back to this one
            src = rnd.choice(members[c][:-1] or [0])
            if nodes[src]["id"] != slug:
                weights[(nodes[src]["id"], slug)] += 1
    return nodes, weights


def graph_json(nodes, weights, planted):
    by_id = {n["id"]: n for n in nodes}
    links_in = Counter(t for _, t in weights)
    links_out = Counter(s for s, _ in weights)
    if planted:
        owner = {}
        for n in nodes:
            owner.setdefault(("c", n["community"]), []).append(n["id"])
        owner = {s: min(ms) for ms in owner.values() for s in ms}
    else:
        owner = bg.clusters_of(by_id, weights)
    groups = {}
    for slug in by_id:
        groups.setdefault(owner[slug], []).append(slug)
    named = []
    for members in groups.values():  # numbered and named as build_graph.build() does
        name = min(members, key=lambda s: (-links_in[s], s))
        named.append((len(members), name, members))
    named.sort(key=lambda c: (-c[0], c[1]))
    cluster_id = {slug: i for i, (_, _, members) in enumerate(named) for slug in members}
    graph = {
        "version": bg.VERSION,
        "nodes": [{"id": s, "title": n["title"], "type": n["type"], "group": n["group"], "cluster": cluster_id[s],
                   "links_in": links_in[s], "links_out": links_out[s], "sources": n["sources"],
                   "created": n["created"], "updated": n["updated"]} for s, n in sorted(by_id.items())],
        "links": [{"source": s, "target": t, "weight": w} for (s, t), w in sorted(weights.items())],
        "clusters": [{"id": i, "name": name, "size": size} for i, (size, name, _) in enumerate(named)],
        "groups": [{"name": g, "size": c} for g, c in sorted(Counter(n["group"] for n in nodes).items())],
    }
    return json.dumps(graph, indent=2, sort_keys=True, ensure_ascii=False) + "\n"


def build(size):
    nodes, weights = make(SIZES[size], SEED + SIZES[size])
    return graph_json(nodes, weights, planted=size == "large")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--only", choices=list(SIZES))
    args = parser.parse_args(argv)
    OUT.mkdir(parents=True, exist_ok=True)
    for size in [args.only] if args.only else SIZES:
        text = build(size)
        path = OUT / f"graph-{size}.json"
        path.write_bytes(text.encode("utf-8"))
        g = json.loads(text)
        print(f"{path.relative_to(REPO).as_posix()}: {len(g['nodes'])} nodes, {len(g['links'])} links, "
              f"{len(g['clusters'])} clusters, {len(text) // 1024} KB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
