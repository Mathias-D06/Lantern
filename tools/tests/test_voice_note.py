"""The Wisp voice-note contract, from Lantern's side (docs/plans/phase-6.md, "Voice-note contract").

Notes are written here by the contract, not by Wisp's code, into a copy of the fake vault; lint must
pass and list each one as un-ingested. Wisp's own tests check that its tool writes exactly this.
"""
import contextlib
import io
import shutil
import sys
import tempfile
import unicodedata
import unittest
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import lint_wiki as lw  # noqa: E402

FAKE_VAULT = Path(__file__).resolve().parents[2] / "app" / "fixtures" / "vault"


def write_note(vault, text, now):
    """The contract: clean, then create raw/notes/YYYY-MM-DD-HHMMSS-voice.md (or -voice-2 … -voice-99), never overwrite."""
    text = text.replace("\r\n", "\n").replace("\r", "\n").strip()
    # Every Unicode control character (C0, DEL, C1) except \n and \t, as Wisp's clean_text checks (code review C2).
    if not text or len(text) > 4000 or any(unicodedata.category(c) == "Cc" and c not in "\n\t" for c in text):
        raise ValueError("refused before the card")
    folder = vault / "raw" / "notes"
    folder.mkdir(parents=True, exist_ok=True)
    stem = now.strftime("%Y-%m-%d-%H%M%S")
    for n in range(1, 100):
        path = folder / (f"{stem}-voice.md" if n == 1 else f"{stem}-voice-{n}.md")
        try:
            with open(path, "x", encoding="utf-8", newline="\n") as f:
                f.write(f"# Voice note, {now:%Y-%m-%d %H:%M}\n\n{text}\n")
            return path.relative_to(vault).as_posix()
        except FileExistsError:
            continue
    raise FileExistsError("no free name")


class VoiceNoteContractTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.vault = Path(tmp.name) / "vault"
        shutil.copytree(FAKE_VAULT, self.vault)

    def lint(self, *flags):
        out = io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(io.StringIO()):
            code = lw.main(["--vault", str(self.vault), *flags])
        return code, out.getvalue().splitlines()

    def test_notes_lint_clean_and_are_listed_uningested(self):
        now = datetime(2026, 12, 20, 9, 30, 15)
        awkward = ["---\ntitle: not frontmatter\n---\nstill my words", "See [[ghost]] later", "<script>alert(1)</script>",
                   "line one\r\nline two\rline three", "first in the second", "second in the same second"]
        written = [write_note(self.vault, text, now) for text in awkward]
        self.assertEqual(written[0], "raw/notes/2026-12-20-093015-voice.md")
        self.assertEqual(written[1], "raw/notes/2026-12-20-093015-voice-2.md")
        self.assertEqual(len(set(written)), len(awkward))  # never overwritten
        crlf = (self.vault / written[3]).read_bytes()
        self.assertNotIn(b"\r", crlf)
        self.assertTrue((self.vault / written[0]).read_text(encoding="utf-8").startswith("# Voice note, 2026-12-20 09:30\n\n---"))

        code, lines = self.lint()
        self.assertEqual(code, 0, "\n".join(l for l in lines if l.startswith("error")))
        _, listed = self.lint("--uningested")
        for path in written:
            self.assertIn(path, listed)

    def test_refusals_before_the_card(self):
        now = datetime(2026, 12, 20, 9, 30, 15)
        for bad in ["", "   \n ", "a\x00b", "x" * 4001, "bell\x07", "del\x7fchar", "c1\x85in the middle"]:
            with self.assertRaises(ValueError, msg=repr(bad)):
                write_note(self.vault, bad, now)
        self.assertEqual(list((self.vault / "raw" / "notes").glob("*-voice*.md")), [])  # nothing written
        path = write_note(self.vault, "tab\tkept", now)  # \t is allowed
        self.assertIn("tab\tkept", (self.vault / path).read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
