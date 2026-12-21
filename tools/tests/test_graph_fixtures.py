"""The Phase 8 fixture graphs (docs/plans/phase-8.md, step 1): deterministic, and shaped like build_graph's output."""
import json
import sys
import unittest
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
import make_graph_fixtures as mgf  # noqa: E402

# build_graph.build()'s node keys, plus `created` (docs/decisions.md F3).
NODE_KEYS = {"id", "title", "type", "group", "cluster", "links_in", "links_out", "sources", "updated", "created"}


def check_shape(case, g, n):
    case.assertEqual(set(g), {"version", "nodes", "links", "clusters", "groups"})
    case.assertEqual(len(g["nodes"]), n)
    ids = {x["id"] for x in g["nodes"]}
    case.assertEqual(len(ids), n)
    for node in g["nodes"]:
        case.assertEqual(set(node), NODE_KEYS)
        case.assertIn(node["type"], {"topic", "project", "person", "decision", "source-summary"})
        case.assertLessEqual(node["created"], node["updated"])
    for link in g["links"]:
        case.assertIn(link["source"], ids)
        case.assertIn(link["target"], ids)
        case.assertNotEqual(link["source"], link["target"])
    case.assertEqual(Counter(x["target"] for x in g["links"]), Counter({x["id"]: x["links_in"] for x in g["nodes"]
                                                                        if x["links_in"]}))
    sizes = Counter(x["cluster"] for x in g["nodes"])
    case.assertEqual({c["id"]: c["size"] for c in g["clusters"]}, dict(sizes))
    case.assertEqual([c["size"] for c in g["clusters"]], sorted(sizes.values(), reverse=True))
    case.assertEqual({x["name"]: x["size"] for x in g["groups"]}, dict(Counter(x["group"] for x in g["nodes"])))


class GraphFixtures(unittest.TestCase):
    def test_committed_files_are_current_and_deterministic(self):
        for size in ("small", "medium"):
            text = mgf.build(size)
            self.assertEqual((mgf.OUT / f"graph-{size}.json").read_text(encoding="utf-8"), text,
                             f"graph-{size}.json is stale: run python tools/tests/make_graph_fixtures.py")
            check_shape(self, json.loads(text), mgf.SIZES[size])

    def test_large_has_the_same_shape(self):
        g = json.loads(mgf.build("large"))
        check_shape(self, g, 10000)
        self.assertGreaterEqual(len(g["clusters"]), 20)
        self.assertGreater(max(x["links_in"] for x in g["nodes"]), 50)  # hubs exist

    def test_keys_match_build_graph(self):
        import build_graph as bg
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:  # a one-page vault, to read build_graph's real keys
            wiki = Path(tmp) / "wiki"
            wiki.mkdir()
            (wiki / "a.md").write_text("---\ntype: topic\ncreated: 2026-01-01\nupdated: 2026-01-01\n"
                                       "sources: [\"raw/a.md\"]\ngroup: g\n---\n\n# A\n", encoding="utf-8")
            real = json.loads(bg.build(Path(tmp)))
        self.assertEqual(set(real["nodes"][0]) | {"created"}, NODE_KEYS)


if __name__ == "__main__":
    unittest.main()
