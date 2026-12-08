"""Tests for tools/import_notion.py against the synthetic Notion export fixture and edge cases."""
import contextlib
import hashlib
import io
import os
import sys
import tempfile
import unittest
import zipfile
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
FIXTURE_ZIP = HERE / "fixtures" / "notion-export.zip"
FIXTURE_SIGN = HERE / "fixtures" / "sign.png"

sys.path.insert(0, str(HERE.parent))
import import_notion as notion  # noqa: E402
import importer_core as core  # noqa: E402


class NotionImporterTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.vault = self.tmp / "vault"

    def run_cli(self, export_path, *flags, vault=None):
        target_vault = vault or self.vault
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = notion.main([str(export_path), "--vault", str(target_vault), *flags])
        return code, out.getvalue(), err.getvalue()

    def vault_files(self, vault=None):
        root = (vault or self.vault) / "raw"
        if not root.exists():
            return {}
        return {p.relative_to(vault or self.vault).as_posix(): p.read_bytes()
                for p in sorted(root.rglob("*")) if p.is_file()}

    def vault_text(self, rel, vault=None):
        return ((vault or self.vault) / rel).read_text(encoding="utf-8")

    def test_fixture_import_pages_database_links_and_attachments(self):
        listing = self.tmp / "written.txt"
        code, out, err = self.run_cli(FIXTURE_ZIP, "--written", str(listing))
        self.assertEqual(code, 0, err)
        self.assertEqual(err, "")

        files = self.vault_files()
        sign_bytes = FIXTURE_SIGN.read_bytes()
        sign_sha8 = hashlib.sha256(sign_bytes).hexdigest()[:8]
        sign_rel = f"raw/notion/files/{sign_sha8}-sign.png"

        home_rel = "raw/notion/2026/11/2026-11-20-home-0a1b2c3d.md"
        projects_rel = "raw/notion/2026/11/2026-11-20-projects-11112222.md"
        reading_rel = "raw/notion/2026/11/2026-11-20-reading-list-99990000.md"
        deep_rel = "raw/notion/2026/11/2026-11-20-deep-work-1234abcd.md"
        habits_rel = "raw/notion/2026/11/2026-11-20-atomic-habits-5678ef01.md"

        expected = {home_rel, projects_rel, reading_rel, deep_rel, habits_rel, sign_rel}
        self.assertEqual(set(files), expected)

        # Titles, IDs, timestamps and notion_path hierarchy.
        expected_meta = {
            home_rel: ("Home", "0a1b2c3d4e5f60718293a4b5c6d7e8f9", "Home"),
            projects_rel: ("Projects", "11112222333344445555666677778888", "Home / Projects"),
            reading_rel: ("Reading list", "99990000aaaabbbbccccddddeeeeffff", "Home / Reading list"),
            deep_rel: ("Deep Work", "1234abcd1234abcd1234abcd1234abcd", "Home / Reading list / Deep Work"),
            habits_rel: ("Atomic Habits", "5678ef015678ef015678ef015678ef01", "Home / Reading list / Atomic Habits"),
        }
        for rel, (title, doc_id, notion_path) in expected_meta.items():
            hdr = core.read_header(self.vault / rel)
            self.assertEqual(hdr["source"], "notion-export")
            self.assertEqual(hdr["title"], title)
            self.assertEqual(hdr["document_id"], doc_id)
            self.assertEqual(hdr["snapshot_at"], "2026-11-20T10:30:00Z")
            self.assertEqual(hdr["notion_path"], notion_path)

        # _all.csv was chosen (contains both rows, unlike the partial .csv).
        reading_text = self.vault_text(reading_rel)
        self.assertIn("| Name | Author | Status | Rating |", reading_text)
        self.assertIn("| Deep Work | Cal Newport | Done | 5 |", reading_text)
        self.assertIn("| Atomic Habits | James Clear | Reading | 4 |", reading_text)

        # Inter-page links resolved; unexported notion.so link reduced to text; external Wikipedia link kept.
        home_text = self.vault_text(home_rel)
        self.assertIn("- [Projects](2026-11-20-projects-11112222.md)", home_text)
        self.assertIn("- [Reading list](2026-11-20-reading-list-99990000.md)", home_text)
        self.assertIn("- Old archive\n", home_text)
        self.assertNotIn("notion.so", home_text)
        self.assertIn("- [Lantern history](https://en.wikipedia.org/wiki/Lantern)", home_text)

        # Projects page: attachments, unsupported file note, and relative links (../ and nested row page).
        projects_text = self.vault_text(projects_rel)
        self.assertEqual(files[sign_rel], sign_bytes)
        self.assertIn(f"![sign](../../files/{sign_sha8}-sign.png)", projects_text)
        self.assertIn("budget.xlsx (not imported)", projects_text)
        self.assertIn("Back to [Home](2026-11-20-home-0a1b2c3d.md).", projects_text)
        self.assertIn("Also see [Deep Work](2026-11-20-deep-work-1234abcd.md).", projects_text)

        # Report output and --written file list.
        self.assertIn('not imported "Projects": budget.xlsx', out)
        self.assertIn("Totals: 5 new, 0 continuations, 0 unchanged, 0 empty skipped, 1 attachments, 1 not imported", out)
        written = [Path(line) for line in listing.read_text(encoding="utf-8").splitlines()]
        self.assertEqual(sorted(written), sorted((self.vault / rel).resolve() for rel in expected))

    def test_dry_run_writes_nothing(self):
        code, out, err = self.run_cli(FIXTURE_ZIP, "--dry-run")
        self.assertEqual(code, 0, err)
        self.assertEqual(self.vault_files(), {})
        self.assertIn("Dry run: nothing written.", out)
        self.assertIn("Totals: 5 new, 0 continuations, 0 unchanged, 0 empty skipped, 1 attachments, 1 not imported", out)

    def test_rerun_writes_nothing(self):
        code, _, err = self.run_cli(FIXTURE_ZIP)
        self.assertEqual(code, 0, err)
        before = self.vault_files()

        code, out, err = self.run_cli(FIXTURE_ZIP)
        self.assertEqual(code, 0, err)
        self.assertEqual(self.vault_files(), before)
        self.assertIn("Totals: 0 new, 0 continuations, 5 unchanged, 0 empty skipped", out)
        self.assertIn("Wrote 0 files.", out)

    def test_changed_page_writes_new_snapshot_with_previous(self):
        self.assertEqual(self.run_cli(FIXTURE_ZIP)[0], 0)
        original_projects = "raw/notion/2026/11/2026-11-20-projects-11112222.md"

        # Build a modified copy of the fixture zip with a newer timestamp and edited Projects page.
        modified_zip = self.tmp / "notion-export-v2.zip"
        new_day = (2026, 11, 25, 14, 0, 0)
        inner_buf = io.BytesIO()
        with zipfile.ZipFile(FIXTURE_ZIP) as outer:
            part_name = outer.namelist()[0]
            with outer.open(part_name) as part_stream, zipfile.ZipFile(part_stream) as src_inner:
                with zipfile.ZipFile(inner_buf, "w", zipfile.ZIP_DEFLATED) as dst_inner:
                    for info in src_inner.infolist():
                        data = src_inner.read(info)
                        if info.filename.endswith("Projects 11112222333344445555666677778888.md"):
                            data = data.replace(b"140 euros", b"180 euros")
                        dst_inner.writestr(zipfile.ZipInfo(info.filename, date_time=new_day), data, zipfile.ZIP_DEFLATED)
        with zipfile.ZipFile(modified_zip, "w", zipfile.ZIP_DEFLATED) as out_zip:
            out_zip.writestr(zipfile.ZipInfo(part_name, date_time=new_day), inner_buf.getvalue(), zipfile.ZIP_DEFLATED)

        code, out, err = self.run_cli(modified_zip)
        self.assertEqual(code, 0, err)
        updated_projects = "raw/notion/2026/11/2026-11-25-projects-11112222.md"
        files = self.vault_files()
        self.assertIn(original_projects, files)
        self.assertIn(updated_projects, files)
        # Only one new snapshot file written; sign.png is reused without recopying.
        self.assertEqual(sum(1 for f in files if "/files/" in f), 1)
        self.assertIn("Totals: 0 new, 0 continuations, 4 unchanged, 0 empty skipped, 1 changed, 1 not imported", out)
        self.assertIn("Wrote 1 files.", out)

        hdr = core.read_header(self.vault / updated_projects)
        self.assertEqual(hdr["previous"], original_projects)
        self.assertEqual(hdr["snapshot_at"], "2026-11-25T14:00:00Z")
        self.assertIn("180 euros", self.vault_text(updated_projects))

    def test_unzipped_folder_matches_zip_output(self):
        # First import from the fixture zip into vault A.
        vault_zip = self.tmp / "vault-zip"
        code, _, err = self.run_cli(FIXTURE_ZIP, vault=vault_zip)
        self.assertEqual(code, 0, err)

        # Unpack the inner Part-1.zip into a directory, preserving timestamps as UTC mtimes.
        folder = self.tmp / "unpacked"
        with zipfile.ZipFile(FIXTURE_ZIP) as outer:
            with outer.open(outer.namelist()[0]) as part_stream, zipfile.ZipFile(part_stream) as inner:
                for info in inner.infolist():
                    dest = folder / info.filename
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.write_bytes(inner.read(info))
                    ts = datetime(*info.date_time, tzinfo=timezone.utc).timestamp()
                    os.utime(dest, (ts, ts))

        vault_dir = self.tmp / "vault-dir"
        code, _, err = self.run_cli(folder, vault=vault_dir)
        self.assertEqual(code, 0, err)
        self.assertEqual(self.vault_files(vault_dir), self.vault_files(vault_zip))

    def test_folder_export_uses_newest_mtime(self):
        folder = self.tmp / "dated-folder"
        folder.mkdir()
        p1 = folder / "Alpha aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.md"
        p2 = folder / "Beta bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.md"
        p1.write_text("# Alpha\n", encoding="utf-8")
        p2.write_text("# Beta\n", encoding="utf-8")
        older = datetime(2026, 10, 1, 8, 0, tzinfo=timezone.utc).timestamp()
        newer = datetime(2026, 10, 15, 12, 30, tzinfo=timezone.utc).timestamp()
        os.utime(p1, (older, older))
        os.utime(p2, (newer, newer))

        code, _, err = self.run_cli(folder)
        self.assertEqual(code, 0, err)
        alpha = "raw/notion/2026/10/2026-10-15-alpha-aaaaaaaa.md"
        self.assertIn(alpha, self.vault_files())
        self.assertEqual(core.read_header(self.vault / alpha)["snapshot_at"], "2026-10-15T12:30:00Z")

    def test_multipart_zip_and_csv_escaping_and_exported_notion_url(self):
        id_a = "aaaa1111aaaa1111aaaa1111aaaa1111"
        id_b = "bbbb2222bbbb2222bbbb2222bbbb2222"
        id_db = "cccc3333cccc3333cccc3333cccc3333"
        day1 = (2026, 11, 10, 9, 0, 0)
        day2 = (2026, 11, 12, 16, 45, 0)

        p1 = io.BytesIO()
        with zipfile.ZipFile(p1, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr(
                zipfile.ZipInfo(f"Start {id_a}.md", date_time=day1),
                f"See [Second](https://www.notion.so/Second-{id_b}) and [DB](Notes%20{id_db}.csv).\n",
                zipfile.ZIP_DEFLATED,
            )

        p2 = io.BytesIO()
        with zipfile.ZipFile(p2, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr(zipfile.ZipInfo(f"Second {id_b}.md", date_time=day2), "# Second\n", zipfile.ZIP_DEFLATED)
            z.writestr(
                zipfile.ZipInfo(f"Notes {id_db}.csv", date_time=day1),
                'Item,Detail\n"A | B","line1\nline2"\n',
                zipfile.ZIP_DEFLATED,
            )

        bundle = self.tmp / "multipart.zip"
        with zipfile.ZipFile(bundle, "w", zipfile.ZIP_DEFLATED) as outer:
            outer.writestr(zipfile.ZipInfo("Export-Part-1.zip", date_time=day1), p1.getvalue(), zipfile.ZIP_DEFLATED)
            outer.writestr(zipfile.ZipInfo("Export-Part-2.zip", date_time=day2), p2.getvalue(), zipfile.ZIP_DEFLATED)

        code, _, err = self.run_cli(bundle)
        self.assertEqual(code, 0, err)
        start_rel = "raw/notion/2026/11/2026-11-12-start-aaaa1111.md"
        db_rel = "raw/notion/2026/11/2026-11-12-notes-cccc3333.md"
        start_text = self.vault_text(start_rel)
        self.assertIn("[Second](2026-11-12-second-bbbb2222.md)", start_text)
        self.assertIn("[DB](2026-11-12-notes-cccc3333.md)", start_text)
        self.assertIn("| A \\| B | line1<br>line2 |", self.vault_text(db_rel))

    def test_malformed_exports_fail_and_write_nothing(self):
        # 1. Page name without a 32-hex Notion id (alongside a valid page, to ensure atomic failure).
        no_id = self.tmp / "no-id.zip"
        with zipfile.ZipFile(no_id, "w") as z:
            z.writestr("Good 0a1b2c3d4e5f60718293a4b5c6d7e8f9.md", "# Good\n")
            z.writestr("MissingId.md", "# Bad\n")

        # 2. Database CSV without a 32-hex Notion id.
        bad_csv = self.tmp / "bad-csv.zip"
        with zipfile.ZipFile(bad_csv, "w") as z:
            z.writestr("plain.csv", "a,b\n1,2\n")

        # 3. Unreadable / corrupt zip file.
        corrupt = self.tmp / "corrupt.zip"
        corrupt.write_bytes(b"not a zip archive at all")

        # 4. Corrupt nested Part-1.zip.
        bad_part = self.tmp / "bad-part.zip"
        with zipfile.ZipFile(bad_part, "w") as z:
            z.writestr("Export-Part-1.zip", b"garbage bytes")

        # 5. Empty zip (no Notion pages or databases).
        empty = self.tmp / "empty.zip"
        with zipfile.ZipFile(empty, "w") as z:
            pass

        # 6. Non-existent export path.
        missing = self.tmp / "does-not-exist.zip"

        for path, expected_msg in [
            (no_id, "32-hex"),
            (bad_csv, "32-hex"),
            (corrupt, "cannot read zip"),
            (bad_part, "nested zip"),
            (empty, "empty"),
            (missing, "not found"),
        ]:
            code, _, err = self.run_cli(path)
            self.assertEqual(code, 1, f"{path.name}: expected exit 1")
            self.assertIn(expected_msg, err, f"{path.name}: unexpected stderr {err!r}")
            self.assertEqual(self.vault_files(), {}, f"{path.name}: wrote files on error")

    # Added after Neon's code review (docs/decisions.md, rows B-2, B-4, B-5).
    def zip_of(self, name, files):
        path = self.tmp / name
        with zipfile.ZipFile(path, "w") as z:
            for rel, data in files.items():
                z.writestr(zipfile.ZipInfo(rel, date_time=(2026, 11, 20, 9, 0, 0)), data)
        return path

    def test_md_and_csv_attachments_and_code_links(self):
        pid = "dddd4444dddd4444dddd4444dddd4444"
        page = (f"# Page\n\n[notes](Page%20{pid}/notes.md) [data](Page%20{pid}/data.csv)\n\n"
                f"`[kept](Page%20{pid}/notes.md)`\n\n```\n[also kept](Page%20{pid}/data.csv)\n```\n")
        export = self.zip_of("attach.zip", {
            f"Page {pid}.md": page,
            f"Page {pid}/notes.md": "caf\xe9 notes".encode("latin-1"),  # an attachment needn't be UTF-8
            f"Page {pid}/data.csv": "a,b\n1,2\n",
        })
        code, out, err = self.run_cli(export)
        self.assertEqual(code, 0, err)
        files = self.vault_files()
        self.assertTrue(any(f.endswith("-notes.md") and "/files/" in f for f in files), files)
        self.assertTrue(any(f.endswith("-data.csv") and "/files/" in f for f in files), files)
        text = self.vault_text("raw/notion/2026/11/2026-11-20-page-dddd4444.md")
        self.assertIn(f"`[kept](Page%20{pid}/notes.md)`", text)
        self.assertIn(f"[also kept](Page%20{pid}/data.csv)", text)
        self.assertIn("[notes](../../files/", text)

    def test_same_path_in_two_parts_is_refused(self):
        pid = "eeee5555eeee5555eeee5555eeee5555"
        parts = {}
        for n in (1, 2):
            buf = io.BytesIO()
            with zipfile.ZipFile(buf, "w") as z:
                z.writestr(f"Page {pid}.md", f"# Page version {n}\n")
            parts[f"Export-Part-{n}.zip"] = buf.getvalue()
        code, _, err = self.run_cli(self.zip_of("dup.zip", parts))
        self.assertEqual(code, 1)
        self.assertIn("appears twice", err)
        self.assertEqual(self.vault_files(), {})


if __name__ == "__main__":
    unittest.main()
