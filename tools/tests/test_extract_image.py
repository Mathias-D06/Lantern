"""Tests for image (OCR) extraction in tools/extract.py.

OCR isn't word-perfect, so the tests check for expected words rather than exact lines.
Tests that need Tesseract or FFmpeg skip with the reason when the tool is missing.
"""
import contextlib
import io
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import extract as ex  # noqa: E402
from importer_core import IMAGE_TYPES  # noqa: E402

FIXTURES = Path(__file__).resolve().parent / "fixtures"
SIGN_WORDS = ("open", "daily", "nine", "five")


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


def words(text):
    return set(re.findall(r"[a-z0-9]+", text.lower()))


def write_blank_png(path, width=320, height=120):
    """Write a plain white RGB PNG with no external tools."""
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    raw = b"".join(b"\x00" + b"\xff\xff\xff" * width for _ in range(height))
    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")
    Path(path).write_bytes(data)


class ImageExtractorTest(unittest.TestCase):
    def test_all_image_types_registered(self):
        for ext in IMAGE_TYPES:
            self.assertIs(ex.EXTRACTORS.get(ext), ex.extract_image, f"{ext} not registered")

    @needs("tesseract")
    def test_extract_sign_png(self):
        meta, sections = ex.extract(FIXTURES / "sign.png")
        self.assertEqual(meta["extractor"], "tesseract")
        self.assertIn("tesseract", meta["tool_version"].lower())
        self.assertEqual(len(sections), 1)
        self.assertIsNone(sections[0].locator)
        found = words(sections[0].text)
        for word in SIGN_WORDS:
            self.assertIn(word, found, f"{word!r} missing from OCR output: {sections[0].text!r}")

    @needs("tesseract", "ffmpeg")
    def test_extract_jpeg_copy(self):
        with tempfile.TemporaryDirectory() as tmp:
            jpg = Path(tmp) / "sign.jpg"
            subprocess.run([ex.find_tool("ffmpeg"), "-y", "-v", "error", "-i", str(FIXTURES / "sign.png"), str(jpg)],
                           check=True)
            meta, sections = ex.extract(jpg)
        self.assertEqual(meta["extractor"], "tesseract")
        self.assertEqual(len(sections), 1)
        self.assertIsNone(sections[0].locator)
        found = words(sections[0].text)
        for word in SIGN_WORDS:
            self.assertIn(word, found, f"{word!r} missing from JPEG OCR output: {sections[0].text!r}")

    @needs("tesseract")
    def test_blank_image_renders_no_text(self):
        with tempfile.TemporaryDirectory() as tmp:
            blank = Path(tmp) / "blank.png"
            write_blank_png(blank)
            meta, sections = ex.extract(blank)
        self.assertEqual(len(sections), 1)
        self.assertIsNone(sections[0].locator)
        self.assertEqual(ex.render(meta, sections), "## Text\n\n(no text)\n")


class ImageCliTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.vault = self.tmp / "vault"
        (self.vault / "raw" / "photos").mkdir(parents=True)

    def run_cli(self, *args):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = ex.main(["--vault", str(self.vault), *map(str, args)])
        return code, out.getvalue(), err.getvalue()

    @needs("tesseract")
    def test_cli_extracts_image_and_rerun_is_up_to_date(self):
        raw = self.vault / "raw" / "photos" / "sign.png"
        shutil.copy(FIXTURES / "sign.png", raw)

        code, out, err = self.run_cli()
        self.assertEqual(code, 0, err)
        target = self.vault / "extracted" / "photos" / "sign.png.md"
        self.assertTrue(target.is_file(), f"missing extracted file; stdout={out!r}")

        header = ex.read_header(target)
        self.assertEqual(header["source"], "raw/photos/sign.png")
        self.assertEqual(header["extractor"], "tesseract")
        self.assertIn("tesseract", header["tool_version"].lower())
        self.assertEqual(header["sha256"], ex.file_sha256(raw))
        self.assertEqual(header["size"], raw.stat().st_size)

        content = target.read_text(encoding="utf-8")
        body = content.split("\n---\n\n", 1)[1]
        self.assertTrue(body.startswith("## Text\n\n"), f"unexpected body: {body!r}")
        found = words(body)
        for word in SIGN_WORDS:
            self.assertIn(word, found, f"{word!r} missing from body: {body!r}")

        code, out, err = self.run_cli()
        self.assertEqual(code, 0, err)
        self.assertIn("Totals: 0 to extract, 1 up to date", out)


if __name__ == "__main__":
    unittest.main()
