"""Tests for tools/build_graph.py on a synthetic wiki written by the test (docs/plans/phase-4.md)."""
import contextlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_graph as bg  # noqa: E402
from test_lint_wiki import index, page  # noqa: E402

A = [f"a{i}" for i in range(1, 6)]
B = [f"b{i}" for i in range(1, 6)]


def cite(raw):
    return f"[^1]: [{raw}](../{raw})"


def wiki():
    """Two 5-page cliques joined by one link, each with its summary, plus a summary that fed nothing."""
    files = {"raw/notes/a.md": "a\n", "raw/notes/b.md": "b\n", "raw/notes/empty.md": "nothing\n",
             "wiki/log.md": "# Log\n", "wiki/overview.md": "# Overview\n"}
    for group, members, raw in (("alpha", A, "raw/notes/a.md"), ("beta", B, "raw/notes/b.md")):
        for slug in members:
            links = [f"[[{o}]]" for o in members if o != slug]
            if slug == "a1":
                links += ["[[a2]]", "[[a1]]"]  # a repeated link (weight 2) and a self-link (dropped)
            if slug == "a2":
                links.append("[[index]]")  # links to special pages are dropped
            if slug == "a3":
                links = [l.replace("[[a4]]", "[[A4]]") for l in links]  # slug form still counts
            if slug == "a5":
                links.append("[[b1]]")  # the one bridge
            files[f"wiki/{slug}.md"] = page("topic", [raw], f"# Page {slug.upper()}\n\nText.[^1] {' '.join(links)}\n\n{cite(raw)}",
                                            group=group)
        fed = "".join(f"- [[{s}]]\n" for s in members)
        files[f"wiki/src-{raw[10]}.md"] = page("source-summary", [raw], f"Summary.[^1]\n\n## Fed into\n\n{fed}\n{cite(raw)}",
                                               group=group)
    files["wiki/src-empty.md"] = page("source-summary", ["raw/notes/empty.md"],
                                      f"Nothing kept.[^1]\n\n## Fed into\n\n{cite('raw/notes/empty.md')}", group="beta")
    files["wiki/index.md"] = index(*A, *B, "src-a", "src-b", "src-empty", groups="alpha, beta")
    return files


class BuildGraphTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.vault = self.tmp / "vault"

    def write(self, files, vault=None, order=sorted):
        for rel in order(files):
            path = (vault or self.vault) / rel
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(files[rel], encoding="utf-8", newline="")

    def run_build(self, *flags, vault=None):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = bg.main(["--vault", str(vault or self.vault), *flags])
        return code, out.getvalue(), err.getvalue()

    def graph(self):
        return json.loads((self.vault / "graph" / "graph.json").read_text(encoding="utf-8"))

    def test_nodes_links_and_counts(self):
        files = wiki()
        files["wiki/a1.md"] = files["wiki/a1.md"].replace("created: 2026-11-27", "created: 2026-11-20")
        self.write(files)
        code, out, err = self.run_build()
        self.assertEqual(code, 0, err)
        g = self.graph()
        ids = [n["id"] for n in g["nodes"]]
        self.assertEqual(ids, sorted(A + B + ["src-a", "src-b", "src-empty"]))  # special pages aren't nodes
        node = {n["id"]: n for n in g["nodes"]}
        self.assertEqual(node["a1"]["title"], "Page A1")
        self.assertEqual((node["a1"]["type"], node["src-a"]["type"]), ("topic", "source-summary"))
        self.assertEqual(node["a1"]["sources"], ["raw/notes/a.md"])
        self.assertEqual((node["a1"]["created"], node["a1"]["updated"]), ("2026-11-20", "2026-11-27"))
        links = {(l["source"], l["target"]): l["weight"] for l in g["links"]}
        self.assertEqual(links[("a1", "a2")], 2)
        self.assertNotIn(("a1", "a1"), links)
        self.assertIn(("a3", "a4"), links)  # [[A4]] resolved by slug form
        self.assertFalse([k for k in links if "index" in k])
        self.assertEqual((node["b1"]["links_in"], node["a5"]["links_out"]), (6, 5))
        self.assertEqual(node["src-empty"]["links_in"] + node["src-empty"]["links_out"], 0)
        self.assertEqual(g["groups"], [{"name": "alpha", "size": 6}, {"name": "beta", "size": 7}])
        self.assertEqual(g["version"], 1)
        self.assertIn("13 nodes", out)

    def test_clusters_found_numbered_and_named(self):
        self.write(wiki())
        self.run_build()
        g = self.graph()
        self.assertEqual(g["clusters"], [{"id": 0, "name": "a1", "size": 6}, {"id": 1, "name": "b1", "size": 6},
                                         {"id": 2, "name": "src-empty", "size": 1}])
        cluster = {n["id"]: n["cluster"] for n in g["nodes"]}
        self.assertEqual({cluster[s] for s in A + ["src-a"]}, {0})  # the bridge doesn't merge the cliques
        self.assertEqual({cluster[s] for s in B + ["src-b"]}, {1})
        self.assertEqual(cluster["src-empty"], 2)

    def test_same_wiki_same_bytes(self):
        self.write(wiki())
        self.run_build()
        first = (self.vault / "graph" / "graph.json").read_bytes()
        self.run_build()
        self.assertEqual((self.vault / "graph" / "graph.json").read_bytes(), first)
        other = self.tmp / "other"
        self.write(wiki(), vault=other, order=lambda f: sorted(f, reverse=True))
        self.run_build(vault=other)
        self.assertEqual((other / "graph" / "graph.json").read_bytes(), first)
        self.assertTrue(first.endswith(b"}\n") and b"\r\n" not in first)

    def test_check(self):
        self.write(wiki())
        code, _, err = self.run_build("--check")
        self.assertEqual(code, 1)
        self.assertIn("missing", err)
        self.run_build()
        code, out, _ = self.run_build("--check")
        self.assertEqual((code, out.strip()), (0, "Graph: up to date"))
        self.write({"wiki/a1.md": wiki()["wiki/a1.md"].replace("Text.", "Changed text.").replace("[[a2]] [[a1]]", "[[a1]]")})
        code, _, err = self.run_build("--check")
        self.assertEqual(code, 1)
        self.assertIn("out of date", err)

    def test_refuses_while_lint_has_errors(self):
        files = wiki()
        files["wiki/a1.md"] += "\n[[ghost]]\n"
        self.write(files)
        code, _, err = self.run_build()
        self.assertEqual(code, 1)
        self.assertIn("lint reports", err)
        self.assertFalse((self.vault / "graph").exists())

    def test_empty_wiki(self):
        self.write({"wiki/index.md": index(groups="(none yet)")})
        code, _, err = self.run_build()
        self.assertEqual(code, 0, err)
        self.assertEqual(self.graph(), {"clusters": [], "groups": [], "links": [], "nodes": [], "version": 1})


if __name__ == "__main__":
    unittest.main()
