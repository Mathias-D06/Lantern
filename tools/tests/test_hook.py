"""Tests for tools/hooks/pre-commit, run in a throwaway git repo. Run: python -m unittest discover tools/tests"""
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_lint_wiki import RAW, clean_vault  # noqa: E402

TOOLS = Path(__file__).resolve().parents[1]


@unittest.skipUnless(shutil.which("git"), "git is not installed")
class HookTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.repo = Path(tmp.name)
        (self.repo / "tools" / "hooks").mkdir(parents=True)
        shutil.copy(TOOLS / "hooks" / "pre-commit", self.repo / "tools" / "hooks" / "pre-commit")
        shutil.copy(TOOLS / "lint_wiki.py", self.repo / "tools" / "lint_wiki.py")
        shutil.copy(TOOLS / "importer_core.py", self.repo / "tools" / "importer_core.py")
        shutil.copy(TOOLS / "build_graph.py", self.repo / "tools" / "build_graph.py")
        self.git("init", "-q")
        self.git("config", "core.hooksPath", "tools/hooks")
        self.git("config", "core.autocrlf", "false")
        self.write(clean_vault())
        self.build()
        self.git("add", "-A")
        self.assertTrue(self.commit("initial"), self.last)

    def build(self):
        """Rebuild vault/graph/graph.json and stage it, as Ingest and Edit do."""
        result = subprocess.run([sys.executable, "tools/build_graph.py"], cwd=self.repo, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.git("add", "vault/graph/graph.json")

    def git(self, *args):
        return subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", *args],
                              cwd=self.repo, capture_output=True, text=True)

    def write(self, files):
        for rel, text in files.items():
            path = self.repo / "vault" / rel
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")

    def commit(self, message):
        result = self.git("commit", "-q", "-m", message)
        self.last = result.stdout + result.stderr
        return result.returncode == 0

    def append(self, rel, text):
        with open(self.repo / "vault" / rel, "a", encoding="utf-8") as f:
            f.write(text)

    def test_modifying_raw_file_is_refused(self):
        self.append(RAW, "edited\n")
        self.git("add", "-A")
        self.assertFalse(self.commit("edit raw"))
        self.assertIn("permanent", self.last)

    def test_wiki_commit_with_lint_error_is_refused(self):
        self.append("wiki/log.md", "- [[ghost]]\n")
        self.git("add", "-A")
        self.assertFalse(self.commit("broken"))
        self.assertIn("[[ghost]]", self.last)

    def test_wiki_commit_with_only_warnings_passes(self):
        self.write({"raw/notes/new.md": "not ingested yet\n"})
        self.append("wiki/overview.md", "More.\n")
        self.git("add", "-A")
        self.assertTrue(self.commit("warnings only"), self.last)
        self.assertIn("uningested", self.last)

    def test_unstaged_or_untracked_wiki_changes_are_refused(self):
        self.append("wiki/overview.md", "Staged.\n")
        self.git("add", "-A")
        self.append("wiki/overview.md", "Not staged.\n")
        self.assertFalse(self.commit("partial"))
        self.git("add", "-A")
        self.write({"wiki/stray.md": "stray\n"})
        self.assertFalse(self.commit("untracked"))
        self.assertIn("unstaged or untracked", self.last)

    def test_wiki_citing_an_uncommitted_raw_file_is_refused(self):
        self.write({
            "raw/notes/fresh.md": "fresh\n",
            "wiki/src-fresh.md": clean_vault()["wiki/src-sleep.md"].replace(RAW, "raw/notes/fresh.md")
                .replace("- [[sleep-habits]]\n- [[naps]]\n", ""),
            "wiki/index.md": clean_vault()["wiki/index.md"] + "- [[src-fresh]] — x\n",
        })
        self.git("add", "vault/wiki")
        self.assertFalse(self.commit("forgot the raw file"))
        self.assertIn("raw/notes/fresh.md", self.last)
        self.git("add", "vault/raw/notes/fresh.md")
        self.assertFalse(self.commit("graph not rebuilt"))
        self.assertIn("graph.json doesn't match the wiki", self.last)
        self.build()
        self.assertTrue(self.commit("with the raw file"), self.last)

    def test_file_over_50_mb_is_refused_anywhere(self):
        big = self.repo / "vault" / "raw" / "scan.pdf"
        with open(big, "wb") as f:
            f.truncate(50 * 1024 * 1024 + 1)
        self.git("add", "vault/raw/scan.pdf")
        self.assertFalse(self.commit("too big"))
        self.assertIn("over 50 MB", self.last)
        self.git("restore", "--staged", "vault/raw/scan.pdf")
        with open(big, "wb") as f:
            f.truncate(50 * 1024 * 1024)
        self.git("add", "vault/raw/scan.pdf")
        self.assertTrue(self.commit("exactly 50 MB"), self.last)
        # The staged blob counts, not the working copy (added after Neon's code review).
        with open(self.repo / "vault" / "raw" / "scan2.pdf", "wb") as f:
            f.truncate(50 * 1024 * 1024 + 1)
        self.git("add", "vault/raw/scan2.pdf")
        (self.repo / "vault" / "raw" / "scan2.pdf").write_bytes(b"small now")
        self.assertFalse(self.commit("staged blob still too big"))
        self.assertIn("scan2.pdf", self.last)

    def test_unstaged_extracted_change_is_refused_on_wiki_commits(self):  # added after Neon's code review
        from test_lint_wiki import media_vault
        self.write(media_vault())
        self.build()
        self.git("add", "-A")
        self.assertTrue(self.commit("media"), self.last)
        self.append("extracted/docs/report.pdf.md", "## Page 2\n\nb\n")
        self.append("wiki/overview.md", "More.\n")
        self.git("add", "vault/wiki")
        self.assertFalse(self.commit("extracted left unstaged"))
        self.assertIn("vault/extracted/ has unstaged changes", self.last)

    def test_wiki_citing_media_with_untracked_extracted_file_is_refused(self):
        from test_lint_wiki import AUDIO, media_vault
        files = media_vault()
        (self.repo / ".gitignore").write_text("vault/raw/**/*.m4a\n", encoding="utf-8")
        self.write(files)
        self.build()
        self.git("add", ".gitignore", "vault/raw", "vault/wiki", "vault/extracted/docs", "vault/extracted/img")
        self.assertFalse(self.commit("forgot the transcript"))
        self.assertIn("vault/extracted/audio/memo.m4a.md", self.last)
        self.assertNotIn(f"vault/{AUDIO}", self.last)  # the ignored original is never expected in git
        self.git("add", "vault/extracted/audio")
        self.assertTrue(self.commit("with the transcript"), self.last)

    # Phase 4: the graph must match the wiki (docs/plans/phase-4.md).
    def test_stale_untracked_or_unstaged_graph_is_refused(self):
        self.write({"wiki/naps.md": clean_vault()["wiki/naps.md"].replace("Naps after lunch.", "# Naps\n\nNaps after lunch.")})
        self.git("add", "vault/wiki")
        self.assertFalse(self.commit("title changed, graph stale"))
        self.assertIn("graph.json doesn't match the wiki", self.last)
        subprocess.run([sys.executable, "tools/build_graph.py"], cwd=self.repo, capture_output=True)
        self.assertFalse(self.commit("graph rebuilt but not staged"))
        self.assertIn("untracked or has unstaged changes", self.last)
        self.git("add", "vault/graph/graph.json")
        self.assertTrue(self.commit("graph staged"), self.last)
        self.git("rm", "-q", "--cached", "vault/graph/graph.json")
        self.assertFalse(self.commit("graph untracked"))
        self.assertIn("untracked or has unstaged changes", self.last)

    def test_graph_only_edit_is_refused(self):
        self.append("graph/graph.json", " ")
        self.git("add", "vault/graph/graph.json")
        self.assertFalse(self.commit("hand-edited graph"))
        self.assertIn("graph.json doesn't match the wiki", self.last)

    def test_commit_outside_wiki_skips_lint(self):
        self.append("wiki/log.md", "- [[ghost]]\n")  # broken but not staged
        (self.repo / "notes.txt").write_text("x\n", encoding="utf-8")
        self.git("add", "notes.txt")
        self.assertTrue(self.commit("docs only"), self.last)


if __name__ == "__main__":
    unittest.main()
