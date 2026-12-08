"""Tests for tools/import_gemini.py. Run: python -m unittest tools/tests/test_import_gemini.py"""
import contextlib
import io
import json
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import import_gemini as ig  # noqa: E402
from importer_core import read_header  # noqa: E402

FIXTURE = Path(__file__).resolve().parent / "fixtures" / "gemini-takeout"
FIXTURE_JSON = FIXTURE / "Takeout" / "My Activity" / "Gemini Apps" / "MyActivity.json"
DAY1 = "raw/gemini/2026/11/2026-11-20-gemini-gemini20.md"
DAY2 = "raw/gemini/2026/11/2026-11-21-gemini-gemini20.md"


def make_row(time, prompt, reply_html=None, prefix="Prompted "):
    row = {
        "header": "Gemini Apps",
        "title": prefix + prompt,
        "time": time,
        "products": ["Gemini Apps"],
    }
    if reply_html is not None:
        row["safeHtmlItem"] = [{"html": reply_html}]
    return row


class GeminiImporterTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.vault = self.tmp / "vault"
        self.exports = 0

    def write_takeout(self, rows, folder_name="Gemini Apps"):
        self.exports += 1
        root = self.tmp / f"takeout-{self.exports}"
        dest = root / "Takeout" / "My Activity" / folder_name
        dest.mkdir(parents=True)
        (dest / "MyActivity.json").write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
        return root

    def run_import(self, export, *flags, vault=None):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = ig.main([str(export), "--vault", str(vault or self.vault), *flags])
        return code, out.getvalue(), err.getvalue()

    def files(self, vault=None):
        root = (vault or self.vault) / "raw"
        if not root.exists():
            return {}
        return {p.relative_to(vault or self.vault).as_posix(): p.read_bytes()
                for p in sorted(root.rglob("*")) if p.is_file()}

    def text(self, relpath, vault=None):
        return ((vault or self.vault) / relpath).read_text(encoding="utf-8")

    def header(self, relpath, vault=None):
        return read_header((vault or self.vault) / relpath)

    def test_fixture_writes_one_file_per_utc_day_in_time_order(self):
        code, out, err = self.run_import(FIXTURE)
        self.assertEqual(code, 0, err)
        self.assertEqual(sorted(self.files()), [DAY1, DAY2])

        h1 = self.header(DAY1)
        self.assertEqual(h1["source"], "gemini-takeout")
        self.assertEqual(h1["title"], "gemini")
        self.assertEqual(h1["conversation_id"], "gemini-2026-11-20")
        self.assertEqual(h1["first_message_at"], "2026-11-20T21:58:00Z")
        self.assertEqual(h1["last_message_at"], "2026-11-20T21:59:30Z")
        self.assertTrue(h1["first_message_id"].endswith("-p"))
        self.assertTrue(h1["last_message_id"].endswith("-r"))

        h2 = self.header(DAY2)
        self.assertEqual(h2["conversation_id"], "gemini-2026-11-21")
        self.assertEqual(h2["first_message_at"], "2026-11-21T09:00:00Z")
        self.assertEqual(h2["last_message_at"], "2026-11-21T18:05:12.400000Z")

        day1 = self.text(DAY1)
        # Oldest first: 21:58 comes before 21:59, and You comes before Gemini for each turn.
        pos_p1 = day1.index("## You · 2026-11-20 21:58 UTC\n\nConvert 140 euros to dollars")
        pos_r1 = day1.index("## Gemini · 2026-11-20 21:58 UTC\n\n```\n140 EUR ≈ 151 USD\n```\n\nRates change daily.")
        pos_p2 = day1.index("## You · 2026-11-20 21:59 UTC\n\nWrite a haiku about a lighthouse")
        pos_r2 = day1.index("## Gemini · 2026-11-20 21:59 UTC\n\n"
                            "Night sea, patient light\nturning over the black waves\nships find their way home")
        self.assertLess(pos_p1, pos_r1)
        self.assertLess(pos_r1, pos_p2)
        self.assertLess(pos_p2, pos_r2)
        self.assertNotIn("Prompted ", day1)

        day2 = self.text(DAY2)
        # Both same-second identical prompts at 09:00:00Z are kept, oldest first.
        self.assertEqual(day2.count("## You · 2026-11-21 09:00 UTC\n\nHow long does lamp oil keep?"), 2)
        older_reply = day2.index("Usually several years if sealed.")
        newer_reply = day2.index("Sealed lamp oil keeps for years.\n\n- Store it cool\n- Keep it dark\n\n"
                                 "See [this guide](https://example.org/oil).")
        later_reply = day2.index("Try **Wick & Glass** or *The Patient Flame*.")
        self.assertLess(older_reply, newer_reply)
        self.assertLess(newer_reply, later_reply)
        self.assertNotIn("&amp;", day2)
        self.assertNotIn("Prompted ", day2)

        # Feedback and extension rows are skipped and counted in the report.
        self.assertNotIn("Gave feedback", day1 + day2)
        self.assertNotIn("Used an extension", day1 + day2)
        self.assertIn("skipped 2 Gemini activity rows (not a prompt with a reply)", out)
        self.assertIn("Totals: 2 new, 0 continuations, 0 unchanged, 0 empty skipped", out)

    def test_zip_and_json_file_match_folder(self):
        archive = self.tmp / "takeout.zip"
        with zipfile.ZipFile(archive, "w") as zf:
            for path in sorted(FIXTURE.rglob("*")):
                if path.is_file():
                    zf.write(path, path.relative_to(FIXTURE).as_posix())
            # Also include a non-Gemini activity file and macOS metadata to ensure they are ignored.
            zf.writestr("Takeout/My Activity/Search/MyActivity.json", "[]")
            zf.writestr("__MACOSX/Takeout/My Activity/Gemini Apps/MyActivity.json", "not json")

        results = []
        for label, src in [("folder", FIXTURE), ("zip", archive), ("json", FIXTURE_JSON)]:
            vault = self.tmp / f"vault-{label}"
            code, _, err = self.run_import(src, vault=vault)
            self.assertEqual(code, 0, f"{label}: {err}")
            results.append(self.files(vault))
        self.assertEqual(results[0], results[1])
        self.assertEqual(results[0], results[2])

    def test_rerun_writes_nothing(self):
        self.assertEqual(self.run_import(FIXTURE)[0], 0)
        before = self.files()
        code, out, err = self.run_import(FIXTURE)
        self.assertEqual(code, 0, err)
        self.assertEqual(self.files(), before)
        self.assertIn("Totals: 0 new, 0 continuations, 2 unchanged, 0 empty skipped", out)

    def test_later_export_writes_continuation_with_continues(self):
        self.assertEqual(self.run_import(FIXTURE)[0], 0)
        before = self.files()

        rows = json.loads(FIXTURE_JSON.read_text(encoding="utf-8"))
        # Prepend a newer turn on the second day (newest first, as Takeout exports).
        rows.insert(0, make_row(
            "2026-11-21T20:15:00.000Z",
            "What oil burns cleanest?",
            "<p>Paraffin burns with minimal soot.</p>",
        ))
        later = self.write_takeout(rows)
        code, out, err = self.run_import(later)
        self.assertEqual(code, 0, err)

        cont = "raw/gemini/2026/11/2026-11-21-gemini-gemini20-2.md"
        self.assertEqual(sorted(self.files()), sorted([DAY1, DAY2, cont]))
        self.assertEqual(self.files()[DAY1], before[DAY1])
        self.assertEqual(self.files()[DAY2], before[DAY2])
        self.assertEqual(self.header(cont)["continues"], DAY2)
        self.assertEqual(self.header(cont)["conversation_id"], "gemini-2026-11-21")
        self.assertIn("What oil burns cleanest?", self.text(cont))
        self.assertIn("Paraffin burns with minimal soot.", self.text(cont))
        self.assertNotIn("Suggest a name for a lantern repair blog", self.text(cont))
        self.assertIn("Totals: 0 new, 1 continuations, 1 unchanged, 0 empty skipped", out)

        # Re-running the later export writes nothing.
        after = self.files()
        code, out, _ = self.run_import(later)
        self.assertEqual(code, 0)
        self.assertEqual(self.files(), after)
        self.assertIn("Totals: 0 new, 0 continuations, 2 unchanged, 0 empty skipped", out)

    def test_same_second_identical_prompt_added_later_keeps_earlier_ids_stable(self):
        first_rows = [
            make_row("2026-11-21T09:00:00.000Z", "Ping", "<p>Second pong</p>"),
            make_row("2026-11-21T09:00:00.000Z", "Ping", "<p>First pong</p>"),
            make_row("2026-11-21T08:00:00.000Z", "Start", "<p>Ready</p>"),
        ]
        self.assertEqual(self.run_import(self.write_takeout(first_rows))[0], 0)
        second_rows = [make_row("2026-11-21T09:00:00.000Z", "Ping", "<p>Third pong</p>")] + first_rows
        code, out, err = self.run_import(self.write_takeout(second_rows))
        self.assertEqual(code, 0, err)
        cont = "raw/gemini/2026/11/2026-11-21-gemini-gemini20-2.md"
        self.assertEqual(self.header(cont)["continues"], DAY2)
        self.assertIn("Third pong", self.text(cont))
        self.assertNotIn("First pong", self.text(cont))
        self.assertNotIn("Second pong", self.text(cont))
        self.assertIn("1 continuations", out)

    def test_html_only_exports_fail_and_write_nothing(self):
        # Folder with only MyActivity.html inside Gemini Apps
        folder = self.tmp / "html-takeout"
        gemini_dir = folder / "Takeout" / "My Activity" / "Gemini Apps"
        gemini_dir.mkdir(parents=True)
        html_file = gemini_dir / "MyActivity.html"
        html_file.write_text("<html><body>Prompted hello</body></html>", encoding="utf-8")

        # Zip with only MyActivity.html inside Gemini Apps
        archive = self.tmp / "html-takeout.zip"
        with zipfile.ZipFile(archive, "w") as zf:
            zf.writestr("Takeout/My Activity/Gemini Apps/MyActivity.html", "<html></html>")

        for label, src in [("folder", folder), ("zip", archive), ("file", html_file)]:
            code, _, err = self.run_import(src)
            self.assertEqual(code, 1, label)
            self.assertIn("JSON", err, label)
            self.assertEqual(self.files(), {}, label)

    def test_malformed_rows_fail_before_writing(self):
        good = make_row("2026-11-20T10:00:00Z", "Good prompt", "<p>Good reply</p>")
        bad_cases = [
            ("not-an-object", ["just a string"]),
            ("missing-time", [{"title": "Prompted Hi", "safeHtmlItem": [{"html": "<p>ok</p>"}]}]),
            ("bad-time", [{"title": "Prompted Hi", "time": "not-a-date", "safeHtmlItem": [{"html": "<p>ok</p>"}]}]),
            ("int-time", [{"title": "Prompted Hi", "time": 20261120, "safeHtmlItem": [{"html": "<p>ok</p>"}]}]),
            ("non-string-title", [{"title": 42, "time": "2026-11-20T10:01:00Z", "safeHtmlItem": [{"html": "<p>ok</p>"}]}]),
            ("safeHtmlItem-not-list", [{"title": "Prompted Hi", "time": "2026-11-20T10:01:00Z", "safeHtmlItem": "<p>ok</p>"}]),
            ("safeHtmlItem-elem-not-dict", [{"title": "Prompted Hi", "time": "2026-11-20T10:01:00Z", "safeHtmlItem": ["<p>ok</p>"]}]),
            ("safeHtmlItem-missing-html", [{"title": "Prompted Hi", "time": "2026-11-20T10:01:00Z", "safeHtmlItem": [{"text": "ok"}]}]),
            ("safeHtmlItem-non-string-html", [{"title": "Prompted Hi", "time": "2026-11-20T10:01:00Z", "safeHtmlItem": [{"html": 123}]}]),
        ]
        for label, bad_rows in bad_cases:
            src = self.write_takeout([good, *bad_rows])
            code, _, err = self.run_import(src)
            self.assertEqual(code, 1, label)
            self.assertIn("row #2", err, label)
            self.assertEqual(self.files(), {}, label)

        # Non-array JSON root also fails cleanly.
        obj_file = self.tmp / "not-array.json"
        obj_file.write_text('{"rows": []}', encoding="utf-8")
        code, _, err = self.run_import(obj_file)
        self.assertEqual(code, 1)
        self.assertIn("array", err)
        self.assertEqual(self.files(), {})

    def test_non_english_prefixes_strip_cleanly(self):
        # French prefix with spaces and colon, plus two prompts sharing leading letters ("Su").
        fr_rows = [
            make_row("2026-11-20T11:00:00Z", "Suggérer un nom pour le blog", "<p>Essayez La Flamme.</p>",
                     prefix="Requête envoyée : "),
            make_row("2026-11-20T10:00:00Z", "Sumo et histoire ancienne", "<p>Voici un résumé.</p>",
                     prefix="Requête envoyée : "),
        ]
        vault_fr = self.tmp / "vault-fr"
        code, _, err = self.run_import(self.write_takeout(fr_rows, folder_name="Applications Gemini"), vault=vault_fr)
        self.assertEqual(code, 0, err)
        text_fr = self.text(DAY1, vault=vault_fr)
        self.assertIn("## You · 2026-11-20 10:00 UTC\n\nSumo et histoire ancienne", text_fr)
        self.assertIn("## You · 2026-11-20 11:00 UTC\n\nSuggérer un nom pour le blog", text_fr)
        self.assertNotIn("Requête envoyée", text_fr)

        # Japanese prefix ending in fullwidth colon without ASCII space.
        ja_rows = [
            make_row("2026-11-20T11:00:00Z", "今日の天気を教えて", "<p>晴れです。</p>", prefix="プロンプト："),
            make_row("2026-11-20T10:00:00Z", "明日の予定をまとめて", "<p>会議があります。</p>", prefix="プロンプト："),
        ]
        vault_ja = self.tmp / "vault-ja"
        code, _, err = self.run_import(self.write_takeout(ja_rows, folder_name="Gemini アプリ"), vault=vault_ja)
        self.assertEqual(code, 0, err)
        text_ja = self.text(DAY1, vault=vault_ja)
        self.assertIn("## You · 2026-11-20 10:00 UTC\n\n明日の予定をまとめて", text_ja)
        self.assertIn("## You · 2026-11-20 11:00 UTC\n\n今日の天気を教えて", text_ja)
        self.assertNotIn("プロンプト：", text_ja)

    def test_shallowest_gemini_json_wins(self):
        root = self.tmp / "multi-depth"
        shallow = root / "Gemini Apps" / "MyActivity.json"
        deep = root / "Takeout" / "My Activity" / "Gemini Apps" / "MyActivity.json"
        other = root / "Search" / "MyActivity.json"
        for p in (shallow, deep, other):
            p.parent.mkdir(parents=True, exist_ok=True)
        shallow.write_text(json.dumps([
            make_row("2026-11-20T10:00:00Z", "Shallow prompt", "<p>Shallow reply</p>"),
            make_row("2026-11-20T09:00:00Z", "Earlier shallow", "<p>Earlier reply</p>"),
        ]), encoding="utf-8")
        deep.write_text(json.dumps([
            make_row("2026-11-20T10:00:00Z", "Deep prompt", "<p>Deep reply</p>"),
        ]), encoding="utf-8")
        other.write_text("not even valid json", encoding="utf-8")

        code, _, err = self.run_import(root)
        self.assertEqual(code, 0, err)
        text = self.text(DAY1)
        self.assertIn("Shallow prompt", text)
        self.assertNotIn("Deep prompt", text)

    def test_offset_timestamps_group_by_utc_day(self):
        rows = [
            make_row("2026-11-20T23:30:00-02:00", "Late evening local", "<p>Next UTC day</p>"),
            make_row("2026-11-20T10:00:00Z", "Morning UTC", "<p>Same UTC day</p>"),
        ]
        code, _, err = self.run_import(self.write_takeout(rows))
        self.assertEqual(code, 0, err)
        self.assertEqual(sorted(self.files()), [DAY1, DAY2])
        self.assertIn("Morning UTC", self.text(DAY1))
        self.assertIn("Late evening local", self.text(DAY2))
        self.assertEqual(self.header(DAY2)["first_message_at"], "2026-11-21T01:30:00Z")

    def test_single_turn_export_keeps_prompt_text(self):
        rows = [make_row("2026-11-20T10:00:00Z", "Only question", "<p>Only answer</p>")]
        code, _, err = self.run_import(self.write_takeout(rows))
        self.assertEqual(code, 0, err)
        self.assertIn("Only question", self.text(DAY1))
        self.assertIn("Only answer", self.text(DAY1))

    # Added after Neon's code review (docs/decisions.md, rows B-1, B-3, B-6).
    def test_words_every_prompt_starts_with_are_kept(self):
        rows = [make_row("2026-11-20T10:00:00Z", "Explain tides", "<p>a</p>"),
                make_row("2026-11-20T11:00:00Z", "Explain wicks", "<p>b</p>")]
        self.run_import(self.write_takeout(rows))
        text = self.text(DAY1)
        self.assertIn("\n\nExplain tides\n", text)
        self.assertIn("\n\nExplain wicks\n", text)

    def test_activity_without_any_turn_is_refused(self):
        rows = [{"header": "Search", "title": "Searched for lanterns", "time": "2026-11-20T10:00:00Z"}]
        code, _, err = self.run_import(self.write_takeout(rows))
        self.assertEqual(code, 1)
        self.assertIn("no Gemini prompt with a reply", err)
        self.assertEqual(self.files(), {})

    def test_empty_prompt_and_table_cell_paragraphs(self):
        rows = [make_row("2026-11-20T10:00:00Z", "", "<table><tr><td><p>one</p><p>two</p></td></tr></table>"),
                make_row("2026-11-20T11:00:00Z", "Second", "<p>ok</p>")]
        code, _, err = self.run_import(self.write_takeout(rows))
        self.assertEqual(code, 0, err)
        text = self.text(DAY1)
        self.assertIn("(no text prompt)", text)
        self.assertNotIn("onetwo", text)

    # Added in review: ids come from the raw title, so a prefix found only once a second turn exists
    # doesn't change the first turn's id, even within the same second.
    def test_ids_stable_when_prefix_detection_changes(self):
        first = make_row("2026-11-20T10:00:00Z", "Only question", "<p>Only answer</p>")
        self.run_import(self.write_takeout([first]))
        later = make_row("2026-11-20T10:00:00Z", "Second question", "<p>Second answer</p>")
        _, out, _ = self.run_import(self.write_takeout([later, first]))
        self.assertIn("1 continuations", out)
        cont = [p for p in self.files() if p != DAY1]
        self.assertEqual(len(cont), 1)
        self.assertIn("Second question", self.text(cont[0]))
        self.assertNotIn("Only question", self.text(cont[0]))

    def test_dry_run_and_written_list(self):
        code, dry, err = self.run_import(FIXTURE, "--dry-run")
        self.assertEqual(code, 0, err)
        self.assertEqual(self.files(), {})
        self.assertEqual(dry.splitlines()[-1], "Dry run: nothing written.")

        listing = self.tmp / "written.txt"
        code, real, err = self.run_import(FIXTURE, "--written", str(listing))
        self.assertEqual(code, 0, err)
        self.assertEqual(dry.splitlines()[:-1], real.splitlines()[:-1])
        self.assertEqual(real.splitlines()[-1], "Wrote 2 files.")
        listed = [Path(p) for p in listing.read_text(encoding="utf-8").splitlines()]
        self.assertEqual(listed, [(self.vault / f).resolve() for f in sorted(self.files())])

    def test_html_to_markdown_elements(self):
        html = (
            "<h2>Notes &amp; Tips</h2>"
            "<p>Use <strong>bold</strong>, <em>italic</em>, and <code>x &lt; y</code>.</p>"
            "<ol><li>First<ul><li>Nested item</li></ul></li><li>Second</li></ol>"
            "<blockquote><p>Quoted wisdom</p></blockquote>"
            '<pre><code class="language-python">a = 1\n  b = 2</code></pre>'
            "<script>alert(1)</script>"
        )
        md = ig.html_to_markdown(html)
        self.assertIn("## Notes & Tips", md)
        self.assertIn("Use **bold**, *italic*, and `x < y`.", md)
        self.assertIn("1. First\n   - Nested item\n2. Second", md)
        self.assertIn("> Quoted wisdom", md)
        self.assertIn("```python\na = 1\n  b = 2\n```", md)
        self.assertNotIn("alert", md)


if __name__ == "__main__":
    unittest.main()
