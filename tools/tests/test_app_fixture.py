"""The committed Phase 5 fake vaults match what tools/tests/make_app_fixture.py describes."""
import contextlib
import io
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import build_graph as bg  # noqa: E402
import lint_wiki as lw  # noqa: E402

FIXTURES = Path(__file__).resolve().parents[2] / "app" / "fixtures"


class AppFixtureTest(unittest.TestCase):
    def test_fake_vault_is_clean_and_current(self):
        findings, _ = lw.lint(FIXTURES / "vault")
        self.assertEqual([f for f in findings if f[0] == "error"], [])
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(bg.main(["--vault", str(FIXTURES / "vault"), "--check"]), 0)
        graph = json.loads((FIXTURES / "vault" / "graph" / "graph.json").read_text(encoding="utf-8"))
        self.assertEqual(len(graph["clusters"]), 2)
        self.assertFalse((FIXTURES / "vault" / "raw" / "audio" / "memo.m4a").exists())  # absent on purpose

    def test_hostile_vault_reaches_the_graph(self):
        findings, _ = lw.lint(FIXTURES / "hostile-vault")
        self.assertTrue([f for f in findings if f[0] == "error"])
        graph = json.loads((FIXTURES / "hostile-vault" / "graph" / "graph.json").read_text(encoding="utf-8"))
        self.assertIn("<script>", " ".join(n["title"] for n in graph["nodes"]))
        self.assertTrue((FIXTURES / "hostile-vault" / "raw" / "tools" / "run.exe").exists())


if __name__ == "__main__":
    unittest.main()
