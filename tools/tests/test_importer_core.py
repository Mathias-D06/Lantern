"""Tests for tools/importer_core.py beyond what the Claude importer's tests cover:
documents, links between items, attachments, notes and validation."""
import contextlib
import io
import sys
import tempfile
import types
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import importer_core as core  # noqa: E402
from importer_core import Entry, Item  # noqa: E402

DAY1 = datetime(2026, 11, 20, 9, 0, tzinfo=timezone.utc)
DAY2 = datetime(2026, 11, 25, 9, 0, tzinfo=timezone.utc)
A = "aaaaaaaa111111111111111111111111"
B = "bbbbbbbb222222222222222222222222"


def doc(item_id, title, text, at=DAY1, **kw):
    return Item(item_id, title, "document", [Entry(item_id, at, None, text)], **kw)


def opener(data):
    return lambda: io.BytesIO(data)


class CoreTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.vault = Path(tmp.name) / "vault"
        self.tmp = Path(tmp.name)

    def run_import(self, items, *flags):
        importer = types.SimpleNamespace(SOURCE="test-export", FOLDER="test", read=lambda _: items)
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = core.run(importer, ["unused", "--vault", str(self.vault), *flags])
        return code, out.getvalue(), err.getvalue()

    def files(self):
        root = self.vault / "raw"
        return {p.relative_to(self.vault).as_posix(): p.read_bytes() for p in sorted(root.rglob("*")) if p.is_file()} \
            if root.exists() else {}

    def text(self, rel):
        return (self.vault / rel).read_text(encoding="utf-8")

    def test_document_snapshot_unchanged_and_changed(self):
        page = "raw/test/2026/11/2026-11-20-plans-aaaaaaaa.md"
        code, out, _ = self.run_import([doc(A, "Plans", "Version one", header={"notion_path": "Home / Plans"})])
        self.assertEqual(code, 0)
        self.assertEqual(list(self.files()), [page])
        header = core.read_header(self.vault / page)
        self.assertEqual(header["document_id"], A)
        self.assertEqual(header["snapshot_at"], "2026-11-20T09:00:00Z")
        self.assertEqual(header["content_sha256"], core.sha256("Version one\n"))
        self.assertEqual(header["notion_path"], "Home / Plans")
        self.assertTrue(self.text(page).endswith("---\n\nVersion one\n"))
        self.assertIn(f"new        {page}  (document)", out)

        code, out, _ = self.run_import([doc(A, "Plans", "Version one", at=DAY2)])
        self.assertEqual(list(self.files()), [page])
        self.assertIn("Totals: 0 new, 0 continuations, 1 unchanged, 0 empty skipped", out)

        self.run_import([doc(A, "Plans", "Version two", at=DAY2)])
        later = "raw/test/2026/11/2026-11-25-plans-aaaaaaaa.md"
        self.assertEqual(sorted(self.files()), [page, later])
        self.assertEqual(core.read_header(self.vault / later)["previous"], page)
        # The chain's tip is the newest: a re-run of version two writes nothing.
        _, out, _ = self.run_import([doc(A, "Plans", "Version two", at=DAY2)])
        self.assertIn("1 unchanged", out)

    def test_links_resolve_to_final_paths_and_unresolved_keep_text(self):
        self.run_import([doc(B, "Child", "I am the child", at=DAY1)])
        items = [doc(A, "Parent", "See [the child](lantern:%s), [gone](lantern:nope) and [web](https://x.org)." % B, at=DAY2)]
        self.run_import(items)
        text = self.text("raw/test/2026/11/2026-11-25-parent-aaaaaaaa.md")
        self.assertIn("See [the child](2026-11-20-child-bbbbbbbb.md), gone and [web](https://x.org).", text)
        # A link to an item written in the same run uses its new path, even across months.
        self.run_import([doc(A, "Parent", "[c](lantern:%s)" % B, at=datetime(2026, 12, 2, tzinfo=timezone.utc)),
                         doc(B, "Child", "Changed child", at=datetime(2026, 12, 2, tzinfo=timezone.utc))])
        self.assertIn("[c](2026-12-02-child-bbbbbbbb.md)", self.text("raw/test/2026/12/2026-12-02-parent-aaaaaaaa.md"))

    def test_attachments_stored_once_by_content_and_unsupported_listed(self):
        pdf = b"%PDF-1.4 fake"
        items = [doc(A, "Page", "![scan](lantern-file:0) [zip](lantern-file:1)",
                     attachments=[("My Scan.pdf", opener(pdf)), ("tool.exe", opener(b"MZ"))])]
        code, out, _ = self.run_import(items)
        self.assertEqual(code, 0)
        sha8 = core.hashlib.sha256(pdf).hexdigest()[:8]
        stored = f"raw/test/files/{sha8}-My-Scan.pdf"
        self.assertEqual(self.files()[stored], pdf)
        text = self.text("raw/test/2026/11/2026-11-20-page-aaaaaaaa.md")
        self.assertIn(f"![scan](../../files/{sha8}-My-Scan.pdf) zip (not imported)", text)
        self.assertIn('not imported "Page": tool.exe', out)
        self.assertIn("1 attachments, 1 not imported", out)
        # A changed snapshot with the same attachment doesn't copy it again.
        items = [doc(A, "Page", "edited ![scan](lantern-file:0)", at=DAY2, attachments=[("My Scan.pdf", opener(pdf))])]
        _, out, _ = self.run_import(items)
        self.assertNotIn("attachments", out.splitlines()[-2])
        self.assertEqual(sum(1 for f in self.files() if "/files/" in f), 1)

    def test_dry_run_and_written_list_include_attachments(self):
        items = [doc(A, "Page", "[f](lantern-file:0)", attachments=[("a.txt", opener(b"hi"))])]
        _, dry, _ = self.run_import(items, "--dry-run")
        self.assertEqual(self.files(), {})
        listing = self.tmp / "written.txt"
        _, real, _ = self.run_import(items, "--written", str(listing))
        self.assertEqual(dry.splitlines()[:-1], real.splitlines()[:-1])
        self.assertEqual(sorted(Path(p) for p in listing.read_text(encoding="utf-8").splitlines()),
                         sorted((self.vault / f).resolve() for f in self.files()))

    def test_notes_and_redaction_reported(self):
        importer = types.SimpleNamespace(SOURCE="test-export", FOLDER="test",
                                         read=lambda _: ([doc(A, "Keys", "password = hunter2hunter2")], ["skipped 3 rows"]))
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            core.run(importer, ["x", "--vault", str(self.vault)])
        self.assertIn("skipped 3 rows", out.getvalue())
        self.assertIn('redacted   "Keys": password = [REDACTED:assignment]', out.getvalue())
        self.assertNotIn("hunter2", "".join(f.decode() for f in self.files().values()))

    def test_invalid_items_abort_before_writing(self):
        good = doc(A, "Fine", "ok")
        for bad, message in [
            (doc(A, "Dup", "x"), "duplicate id"),
            (Item(B, "Two", "document", [Entry("1", DAY1, None, "a"), Entry("2", DAY1, None, "b")]), "exactly one entry"),
            (Item(B, "Chat", "chat", [Entry("1", DAY1, None, "a")]), "no speaker"),
            (Item(B, "Odd", "thing", []), "kind must be"),
        ]:
            code, _, err = self.run_import([good, bad])
            self.assertEqual(code, 1, message)
            self.assertIn(message, err)
            self.assertEqual(self.files(), {})

    def test_large_non_media_attachment_goes_to_raw_large(self):
        class Big(io.RawIOBase):
            def __init__(self):
                self.left = core.LARGE + 1

            def readable(self):
                return True

            def readinto(self, b):
                n = min(len(b), self.left)
                b[:n] = b"\0" * n
                self.left -= n
                return n

        items = [doc(A, "Page", "[p](lantern-file:0)", attachments=[("huge.pdf", lambda: io.BufferedReader(Big()))])]
        _, out, _ = self.run_import(items, "--dry-run")
        self.assertIn("ignored    raw/large/test/files/", out)
        self.assertIn("git-ignored: back it up yourself", out)

    # Added after Neon's code review (docs/decisions.md, Phase 3b code review).
    def test_written_list_leaves_out_git_ignored_files(self):
        items = [doc(A, "Page", "[a](lantern-file:0) [n](lantern-file:1)",
                     attachments=[("memo.m4a", opener(b"audio")), ("note.txt", opener(b"text"))])]
        listing = self.tmp / "written.txt"
        self.run_import(items, "--written", str(listing))
        listed = listing.read_text(encoding="utf-8")
        self.assertNotIn("memo.m4a", listed)
        self.assertIn("note.txt", listed)
        self.assertTrue(any(f.endswith("-memo.m4a") for f in self.files()))

    def test_replaced_attachment_makes_a_new_snapshot(self):
        self.run_import([doc(A, "Page", "![s](lantern-file:0)", attachments=[("s.png", opener(b"one"))])])
        _, out, _ = self.run_import([doc(A, "Page", "![s](lantern-file:0)", at=DAY2, attachments=[("s.png", opener(b"two"))])])
        self.assertIn("1 changed", out)
        later = self.text("raw/test/2026/11/2026-11-25-page-aaaaaaaa.md")
        self.assertIn(core.hashlib.sha256(b"two").hexdigest()[:8] + "-s.png", later)

    def test_unreadable_attachment_stops_before_writing(self):
        def broken():
            raise core.zipfile.BadZipFile("Bad CRC-32")
        code, _, err = self.run_import([doc(A, "Page", "[p](lantern-file:0)", attachments=[("scan.pdf", broken)])])
        self.assertEqual(code, 1)
        self.assertIn("attachment scan.pdf: cannot read it", err)
        self.assertEqual(self.files(), {})

    def test_chats_keep_literal_placeholder_text(self):
        literal = "Write [x](lantern:abc) and [y](lantern-file:0) in the docs."
        self.run_import([Item(B, "Chat", "chat", [Entry("1", DAY1, "You", literal)])])
        (path,) = self.files()
        self.assertIn(literal, self.text(path))

    def test_text_attachments_redacted_and_odd_files_tolerated(self):
        secret = "password = " + "hunter2" * 2
        items = [doc(A, "Page", "[n](lantern-file:0) [b](lantern-file:1)",
                     attachments=[("notes.md", opener(secret.encode())), ("latin.md", opener("caf\xe9".encode("latin-1")))])]
        _, out, _ = self.run_import(items)
        stored = {f: data for f, data in self.files().items() if "/files/" in f}
        self.assertNotIn(b"hunter2", b"".join(stored.values()))
        self.assertIn("redacted   attachment raw/test/files/", out)
        # A non-UTF-8 .md under files/ is kept as it is, reported as unscanned, and doesn't break the next run's state scan.
        self.assertIn("unscanned  attachment raw/test/files/", out)
        code, out, _ = self.run_import(items)
        self.assertEqual(code, 0)
        self.assertIn("1 unchanged", out)

    def test_utf16_text_attachment_is_redacted(self):
        """Pre-Phase-4 audit S06: a UTF-16 text attachment used to skip redaction silently."""
        data = "password = supersecret12345\n".encode("utf-16")
        items = [doc(A, "Page", "[n](lantern-file:0)", attachments=[("creds.txt", opener(data))])]
        _, out, _ = self.run_import(items)
        (stored,) = [d for f, d in self.files().items() if "/files/" in f]
        self.assertNotIn("supersecret", stored.decode("utf-16"))
        self.assertIn("redacted   attachment raw/test/files/", out)


    # Pre-Phase-4 audit B02: long names, partial files from an interrupted run, failed writes.
    def test_long_attachment_name_is_capped_and_keeps_its_extension(self):
        name = "x" * 250 + ".txt"
        code, _, _ = self.run_import([doc(A, "Page", "[f](lantern-file:0)", attachments=[(name, opener(b"hi"))])])
        self.assertEqual(code, 0)
        (stored,) = [f for f in self.files() if "/files/" in f]
        self.assertTrue(stored.endswith(".txt"))
        self.assertLessEqual(len(Path(stored).name.split("-", 1)[1]), core.MAX_NAME)  # after the "<sha8>-" prefix

    def test_partial_attachment_from_an_interrupted_run_stops_the_import(self):
        items = [doc(A, "Page", "[f](lantern-file:0)", attachments=[("a.pdf", opener(b"%PDF-1.4 whole file"))])]
        self.run_import(items)
        (stored,) = [f for f in self.files() if "/files/" in f]
        page = next(f for f in self.files() if "/files/" not in f)
        (self.vault / stored).write_bytes(b"")  # what a crash mid-copy used to leave
        (self.vault / page).unlink()
        code, _, err = self.run_import(items)
        self.assertEqual(code, 1)
        self.assertIn("partial", err)
        self.assertEqual((self.vault / stored).read_bytes(), b"")  # never overwritten: raw/ is permanent

    def test_failed_write_leaves_no_partial_file(self):
        class Broken(io.BytesIO):
            def read(self, *a):
                raise OSError("disk full")
        # Planning streams the file too, so let planning succeed and the copy fail.
        calls = {"n": 0}

        def flaky():
            calls["n"] += 1
            return io.BytesIO(b"%PDF-1.4 data") if calls["n"] == 1 else Broken(b"x")
        items = [doc(A, "Page", "[f](lantern-file:0)", attachments=[("a.pdf", flaky)])]
        code, _, err = self.run_import(items)
        self.assertEqual(code, 1)
        self.assertIn("disk full", err)
        self.assertEqual([f for f in self.files() if "/files/" in f], [])


class RedactPatterns(unittest.TestCase):
    """Pre-Phase-4 audit S06: secrets the old patterns missed."""

    def test_missed_forms_are_now_redacted(self):
        for text, secret in [
            ('password = "my secret passphrase"', "passphrase"),
            ("DB_PASSWORD=supersecret12345", "supersecret"),
            ("OPENAI_API_KEY=not-sk-prefixed-123456", "prefixed"),
            ("AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMIK7MDENGbPxRfiCY", "wJalrX"),
            ("api-key: supersecret12345", "supersecret"),
            ("-----BEGIN PGP PRIVATE KEY BLOCK-----\nlQOYBF\n-----END PGP PRIVATE KEY BLOCK-----", "lQOYBF"),
        ]:
            self.assertNotIn(secret, core.redact(text), text)

    def test_redaction_is_idempotent_and_keeps_quotes(self):
        for text in ['password = "my secret passphrase"', '"api_key": "abcdefgh12345"', "DB_PASSWORD=supersecret12345"]:
            once = core.redact(text)
            self.assertEqual(core.redact(once), once)
        self.assertEqual(core.redact('"api_key": "abcdefgh12345"'), '"api_key": "[REDACTED:assignment]"')

    def test_prose_and_short_values_are_left_alone(self):
        for text in ["The password field is required.", "password = short", "my passwords: none"]:
            self.assertEqual(core.redact(text), text)


if __name__ == "__main__":
    unittest.main()
