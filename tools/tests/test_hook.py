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
        self.git("init", "-q")
        self.git("config", "core.hooksPath", "tools/hooks")
        self.git("config", "core.autocrlf", "false")
        self.write(clean_vault())
        self.git("add", "-A")
        self.assertTrue(self.commit("initial"), self.last)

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
        self.assertTrue(self.commit("with the raw file"), self.last)

    def test_commit_outside_wiki_skips_lint(self):
        self.append("wiki/log.md", "- [[ghost]]\n")  # broken but not staged
        (self.repo / "notes.txt").write_text("x\n", encoding="utf-8")
        self.git("add", "notes.txt")
        self.assertTrue(self.commit("docs only"), self.last)


if __name__ == "__main__":
    unittest.main()
