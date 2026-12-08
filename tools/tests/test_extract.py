"""Tests for tools/extract.py on the synthetic fixtures (tools/tests/make_fixtures.py).

OCR and Whisper aren't word-perfect, so the tests look for distinctive words, and timestamps only need
to fall within a second of where the words are. Tests that need a missing tool skip with the reason;
Phase 3b is done only when none skip.
"""
import contextlib
import io
import os
import shutil
import sys
import tempfile
import unittest
import wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import extract as ex  # noqa: E402

FIXTURES = Path(__file__).resolve().parent / "fixtures"
BASE_MODEL = ex.LOCAL / "Lantern/models/ggml-base.bin"


def missing(*tools):
    """The first tool that can't be found, or None."""
    for tool in tools:
        try:
            ex.find_tool(tool)
        except ex.ExtractError:
            return tool
    return None


def needs(*tools):
    gone = missing(*tools)
    return unittest.skipIf(gone, f"{gone} is not installed")


def needs_whisper(test):
    try:
        ex.whisper_paths() if os.environ.get("LANTERN_WHISPER_MODEL") else None
        ok = BASE_MODEL.is_file() and Path(os.environ.get("LANTERN_WHISPER") or ex.LOCAL / "Lantern/whisper/Release/whisper-cli.exe").is_file()
    except ex.ExtractError:
        ok = False
    return unittest.skipUnless(ok, "whisper.cpp or its base model is not installed")(needs("ffmpeg", "ffprobe")(test))


def words(text):
    return text.lower().replace(".", " ").replace(",", " ").split()


class WhisperBase(unittest.TestCase):
    def setUp(self):
        old = os.environ.get("LANTERN_WHISPER_MODEL")
        os.environ["LANTERN_WHISPER_MODEL"] = str(BASE_MODEL)  # the small model for tests (J10)
        self.addCleanup(lambda: os.environ.__setitem__("LANTERN_WHISPER_MODEL", old) if old
                        else os.environ.pop("LANTERN_WHISPER_MODEL", None))

    def assert_spoken(self, sections):
        for k, word in enumerate(["lighthouse", "umbrella", "pumpkins"]):
            hits = [s for s in sections if word in words(s.text)]
            self.assertTrue(hits, f"{word!r} not transcribed: {sections}")
            self.assertLessEqual(abs(hits[0].locator - k * 5.0), 1.0, f"{word!r} at {hits[0].locator}s")


class ExtractorTest(WhisperBase):
    @needs("pdfinfo", "pdftotext", "pdftoppm", "tesseract")
    def test_pdf_text_page_and_scanned_page(self):
        meta, sections = ex.extract(FIXTURES / "doc.pdf")
        self.assertEqual(meta["pages"], 2)
        self.assertEqual([s.locator for s in sections], [1, 2])
        self.assertFalse(sections[0].ocr)
        self.assertIn("Copper wicks arrived on Tuesday", sections[0].text)
        self.assertTrue(sections[1].ocr)
        self.assertIn("chimney", words(sections[1].text))
        self.assertIn("scanned", words(sections[1].text))
        self.assertIn("tesseract", meta["tool_version"])

    @needs_whisper
    def test_audio_words_at_their_times(self):
        meta, sections = ex.extract(FIXTURES / "speech.wav")
        self.assert_spoken(sections)
        self.assertEqual(meta["language"], "en")
        self.assertEqual(meta["model"], "ggml-base.bin")
        self.assertAlmostEqual(meta["duration"], 15.0, delta=0.1)

    @needs_whisper
    def test_video_soundtrack(self):
        _, sections = ex.extract(FIXTURES / "talk.mp4")
        self.assert_spoken(sections)

    @needs_whisper
    def test_silent_recording_says_so(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "silent.wav"
            with wave.open(str(path), "wb") as w:
                w.setnchannels(1)
                w.setsampwidth(2)
                w.setframerate(16000)
                w.writeframes(b"\0" * 16000 * 2 * 4)
            meta, sections = ex.extract(path)
        self.assertEqual(sections, [])
        self.assertEqual(ex.render(meta, sections), "(no speech detected)\n")

    @needs_whisper
    def test_video_without_soundtrack_says_no_speech(self):  # added after Neon's code review
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "mute.mp4"
            ex.run([ex.find_tool("ffmpeg"), "-v", "error", "-f", "lavfi", "-i", "color=c=black:s=64x64:d=2",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", path])
            meta, sections = ex.extract(path)
        self.assertEqual(sections, [])
        self.assertAlmostEqual(meta["duration"], 2.0, delta=0.2)

    def test_render_formats(self):
        S = ex.Section
        self.assertEqual(ex.render({"pages": 2}, [S(1, "one\n"), S(2, "two", ocr=True)]),
                         "## Page 1\n\none\n\n## Page 2 (OCR)\n\ntwo\n")
        self.assertEqual(ex.render({}, [S(None, "sign")]), "## Text\n\nsign\n")
        self.assertEqual(ex.render({"pages": 1}, [S(1, "  ")]), "## Page 1\n\n(no text)\n")
        self.assertEqual(ex.render({"duration": 4000.0}, [S(0.4, "a"), S(3723.9, "b")]),
                         "[00:00:00] a\n[01:02:03] b\n")
        self.assertTrue(ex.NON_SPEECH.match(" [BLANK_AUDIO]"))
        self.assertFalse(ex.NON_SPEECH.match("Hello [laughs]"))

    def test_unsupported_type_is_an_error(self):
        with self.assertRaises(ex.ExtractError):
            ex.extract(Path("notes.docx"))


class CliTest(WhisperBase):
    def setUp(self):
        super().setUp()
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.vault = self.tmp / "vault"
        (self.vault / "raw" / "docs").mkdir(parents=True)

    def run_cli(self, *args):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = ex.main(["--vault", str(self.vault), *map(str, args)])
        return code, out.getvalue(), err.getvalue()

    @needs("pdfinfo", "pdftotext", "pdftoppm", "tesseract")
    def test_extract_mirror_header_rerun_and_change(self):
        raw = self.vault / "raw" / "docs" / "report.pdf"
        shutil.copy(FIXTURES / "doc.pdf", raw)
        (self.vault / "raw" / "docs" / "note.md").write_text("plain text is not extracted", encoding="utf-8")
        code, out, _ = self.run_cli("--dry-run")
        self.assertEqual(code, 0)
        self.assertIn("new      extracted/docs/report.pdf.md  <- raw/docs/report.pdf", out)
        self.assertFalse((self.vault / "extracted").exists())

        listing = self.tmp / "written.txt"
        code, out, _ = self.run_cli("--written", listing)
        self.assertEqual(code, 0)
        target = self.vault / "extracted" / "docs" / "report.pdf.md"
        header = ex.read_header(target)
        self.assertEqual(header["source"], "raw/docs/report.pdf")
        self.assertEqual(header["sha256"], ex.file_sha256(raw))
        self.assertEqual(header["size"], raw.stat().st_size)
        self.assertEqual(header["pages"], 2)
        self.assertEqual(list(header)[:5], ["source", "sha256", "size", "extractor", "tool_version"])
        self.assertIn("## Page 2 (OCR)", target.read_text(encoding="utf-8"))
        self.assertEqual(listing.read_text(encoding="utf-8").splitlines(), [target.resolve().as_posix()])

        _, out, _ = self.run_cli()
        self.assertIn("Totals: 0 to extract, 1 up to date", out)
        # Raw files are permanent in a real vault; here a changed hash stands in for a re-extraction need.
        header_text = target.read_text(encoding="utf-8").replace(header["sha256"], "0" * 64)
        target.write_text(header_text, encoding="utf-8")
        _, out, _ = self.run_cli(raw)
        self.assertIn("changed  extracted/docs/report.pdf.md", out)
        self.assertEqual(ex.read_header(target)["sha256"], ex.file_sha256(raw))

    @needs_whisper
    def test_audio_through_cli(self):
        shutil.copy(FIXTURES / "speech.wav", self.vault / "raw" / "memo.wav")
        code, _, _ = self.run_cli()
        self.assertEqual(code, 0)
        text = (self.vault / "extracted" / "memo.wav.md").read_text(encoding="utf-8")
        self.assertIn("\n[00:00:05] ", text)
        header = ex.read_header(self.vault / "extracted" / "memo.wav.md")
        self.assertEqual((header["model"], header["language"]), ("ggml-base.bin", "en"))

    def test_failures_exit_nonzero(self):
        bad = self.vault / "raw" / "broken.pdf"
        bad.write_bytes(b"not a pdf")
        if missing("pdfinfo") is None:
            code, _, err = self.run_cli()
            self.assertEqual(code, 1)
            self.assertIn("pdfinfo failed", err)
            self.assertFalse((self.vault / "extracted" / "broken.pdf.md").exists())
        code, _, err = self.run_cli(self.tmp / "outside.pdf")
        self.assertEqual(code, 1)
        self.assertIn("not found", err)
        # Added after Neon's code review: a named file of the wrong type is an error, and dot-folders are skipped.
        code, _, err = self.run_cli(self.vault / "raw" / "notes.docx")
        self.assertEqual(code, 1)
        self.assertIn("no extractor for this file type", err)
        bad.unlink()
        hidden = self.vault / "raw" / ".trash" / "old.pdf"
        hidden.parent.mkdir()
        hidden.write_bytes(b"not a pdf either")
        code, out, _ = self.run_cli("--dry-run")
        self.assertEqual(code, 0)
        self.assertIn("Totals: 0 to extract", out)


if __name__ == "__main__":
    unittest.main()
