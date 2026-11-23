"""Tests for tools/import_claude.py. Run: python -m unittest discover tools/tests"""
import contextlib
import io
import json
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import import_claude as ic  # noqa: E402

CID = "a1b2c3d4-0000-4000-8000-000000000001"
CID2 = "e5f6a7b8-0000-4000-8000-000000000002"
FIRST = "raw/claude/2026/11/2026-11-20-sleep-schedule-ideas-a1b2c3d4.md"

# Fake secrets are assembled at runtime so no real-looking key sits in the source. (kind, value, part that must vanish)
SECRETS = [
    ("api-key", "sk-ant-api03-" + "A1b2" * 6, "A1b2A1b2"),
    ("github-token", "ghp_" + "Z9y8" * 9, "Z9y8Z9y8"),
    ("aws-access-key", "AKIA" + "ABCD1234EFGH5678", "ABCD1234EFGH5678"),
    ("google-api-key", "AIza" + "x" * 35, "x" * 35),
    ("slack-token", "xoxb-" + "1234567890-abcdef", "1234567890-abcdef"),
    ("bearer", "Bearer " + "q" * 30, "q" * 30),
    ("jwt", "eyJ" + "hbGciOi." + "eyJzdWIi." + "c2lnbmF0dXJl", "c2lnbmF0dXJl"),
    ("private-key", "-----BEGIN RSA PRIVATE KEY-----\nMIIBOgIBAAJB\n-----END RSA PRIVATE KEY-----", "MIIBOgIBAAJB"),
    ("assignment", "password = " + "hunter2" * 2, "hunter2hunter2"),
]


def msg(uuid, sender, at, text="", **extra):
    return {"uuid": uuid, "sender": sender, "created_at": at, "text": text, **extra}


def conv(uuid, name, *messages):
    return {"uuid": uuid, "name": name, "created_at": "2026-11-20T09:00:00Z",
            "updated_at": "2026-11-20T09:00:00Z", "chat_messages": list(messages)}


def sleep_chat(*extra):
    return conv(CID, "Sleep schedule ideas",
                msg("m1", "human", "2026-11-20T09:14:00Z", "How should I sleep?"),
                msg("m2", "assistant", "2026-11-20T09:15:30Z", "Try short naps."),
                *extra)


class ImporterTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.vault = self.tmp / "vault"
        self.exports = 0

    def export(self, conversations):
        self.exports += 1
        path = self.tmp / f"export{self.exports}.json"
        path.write_text(json.dumps(conversations), encoding="utf-8")
        return path

    def run_import(self, export, *flags, vault=None):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = ic.main([str(export), "--vault", str(vault or self.vault), *flags])
        return code, out.getvalue(), err.getvalue()

    def files(self, vault=None):
        root = (vault or self.vault) / "raw" / "claude"
        if not root.exists():
            return {}
        return {p.relative_to(vault or self.vault).as_posix(): p.read_bytes() for p in sorted(root.rglob("*.md"))}

    def text(self, relpath):
        return (self.vault / relpath).read_text(encoding="utf-8")

    def header(self, relpath):
        return ic.read_header(self.vault / relpath)

    # 1
    def test_first_import_writes_named_file_with_header(self):
        code, out, _ = self.run_import(self.export([sleep_chat()]))
        self.assertEqual(code, 0)
        self.assertEqual(list(self.files()), [FIRST])
        self.assertEqual(self.header(FIRST), {
            "source": "claude-export", "title": "Sleep schedule ideas", "conversation_id": CID,
            "first_message_id": "m1", "last_message_id": "m2",
            "first_message_at": "2026-11-20T09:14:00Z", "last_message_at": "2026-11-20T09:15:30Z",
        })
        text = self.text(FIRST)
        self.assertTrue(text.startswith('---\nsource: "claude-export"\ntitle: "Sleep schedule ideas"\n'))
        self.assertIn("## You · 2026-11-20 09:14 UTC\n\nHow should I sleep?\n", text)
        self.assertIn("## Claude · 2026-11-20 09:15 UTC\n\nTry short naps.\n", text)
        self.assertIn(f"new        {FIRST}  (2 messages)", out)
        self.assertIn("Totals: 1 new, 0 continuations, 0 unchanged, 0 empty skipped", out)

    # 2
    def test_rerun_of_same_export_writes_nothing(self):
        export = self.export([sleep_chat()])
        self.run_import(export)
        before = self.files()
        code, out, _ = self.run_import(export)
        self.assertEqual(code, 0)
        self.assertEqual(self.files(), before)
        self.assertIn("Totals: 0 new, 0 continuations, 1 unchanged, 0 empty skipped", out)

    # 3
    def test_new_messages_go_to_a_continuation_and_old_file_is_untouched(self):
        self.run_import(self.export([sleep_chat()]))
        before = self.files()[FIRST]
        self.run_import(self.export([sleep_chat(msg("m3", "human", "2026-11-23T08:00:00Z", "Naps worked."))]))
        files = self.files()
        cont = "raw/claude/2026/11/2026-11-23-sleep-schedule-ideas-a1b2c3d4.md"
        self.assertEqual(sorted(files), [FIRST, cont])
        self.assertEqual(files[FIRST], before)
        self.assertEqual(self.header(cont)["continues"], FIRST)
        self.assertEqual(self.header(cont)["first_message_id"], "m3")
        self.assertIn("Naps worked.", self.text(cont))
        self.assertNotIn("How should I sleep?", self.text(cont))

    # 4
    def test_edited_message_dated_later_lands_in_continuation(self):
        self.run_import(self.export([sleep_chat()]))
        self.run_import(self.export([sleep_chat(msg("m1-edit", "human", "2026-11-21T10:00:00Z", "Edited question"))]))
        cont = "raw/claude/2026/11/2026-11-21-sleep-schedule-ideas-a1b2c3d4.md"
        self.assertIn("Edited question", self.text(cont))

    # 5
    def test_empty_chats_skipped_and_untitled_names(self):
        export = self.export([
            conv("00000000-empty", "Nothing here"),
            conv("11111111-blank", "", msg("b1", "human", "2026-11-20T10:00:00Z", "hi")),
            conv("22222222-null", None, msg("n1", "human", "2026-11-20T11:00:00Z", "hey")),
        ])
        code, out, _ = self.run_import(export)
        self.assertEqual(code, 0)
        self.assertEqual(sorted(self.files()), [
            "raw/claude/2026/11/2026-11-20-untitled-11111111.md",
            "raw/claude/2026/11/2026-11-20-untitled-22222222.md",
        ])
        self.assertEqual(self.header("raw/claude/2026/11/2026-11-20-untitled-22222222.md")["title"], "untitled")
        self.assertIn("1 empty skipped", out)

    # 6
    def test_content_rules(self):
        rich = msg("r1", "assistant", "2026-11-20T09:00:00Z", "IGNORED TEXT", content=[
            {"type": "thinking", "thinking": "secret thoughts"},
            {"type": "text", "text": "Visible answer"},
            {"type": "tool_use", "name": "web_search", "input": {"query": "x" * 200}},
            {"type": "tool_result", "content": "RESULT BODY"},
            {"type": "image"},
        ], attachments=[
            {"file_name": "notes.txt", "extracted_content": "line one\nline two"},
            {"file_name": "pic.png", "extracted_content": ""},
        ], files=[{"file_name": "photo.jpg"}])
        fallback = msg("r2", "human", "2026-11-20T09:01:00Z", "Fallback text", content=[])
        other = msg("r3", "system", "2026-11-20T09:02:00Z", "From elsewhere")
        self.run_import(self.export([conv(CID, "Rich", rich, fallback, other)]))
        text = self.text("raw/claude/2026/11/2026-11-20-rich-a1b2c3d4.md")
        self.assertIn("Visible answer", text)
        for gone in ("secret thoughts", "RESULT BODY", "IGNORED TEXT"):
            self.assertNotIn(gone, text)
        tool = next(l for l in text.splitlines() if l.startswith("> used web_search: "))
        self.assertEqual(len(tool), len("> used web_search: ") + ic.TOOL_INPUT_MAX)
        self.assertTrue(tool.endswith("…"))
        self.assertIn("> [unsupported block: image]", text)
        self.assertIn("> **Attachment: notes.txt**\n>\n> line one\n> line two", text)
        self.assertIn("> **Attachment: pic.png** (no extracted text)", text)
        self.assertIn("> **File: photo.jpg** (no extracted text)", text)
        self.assertIn("## You · 2026-11-20 09:01 UTC\n\nFallback text", text)
        self.assertIn("## system · 2026-11-20 09:02 UTC\n\nFrom elsewhere", text)

    # 7
    def test_secrets_redacted_everywhere_and_never_printed(self):
        messages = [msg(f"s{i}", "human", f"2026-11-20T09:{i:02d}:00Z", f"my key is {value} ok")
                    for i, (_, value, _) in enumerate(SECRETS)]
        messages.append(msg("att", "human", "2026-11-20T10:00:00Z", "see file", attachments=[
            {"file_name": "env.txt", "extracted_content": "KEY=" + SECRETS[3][1]}]))
        messages.append(msg("tool", "assistant", "2026-11-20T10:01:00Z", content=[
            {"type": "tool_use", "name": "call", "input": {"token": SECRETS[4][1]}}]))
        messages.append(msg("prose", "human", "2026-11-20T10:02:00Z", "the token: a unit of text"))
        title = "Keys " + SECRETS[2][1]
        _, out, _ = self.run_import(self.export([conv(CID, title, *messages)]))
        (path, data), = self.files().items()
        text = data.decode("utf-8")
        for kind, _, core in SECRETS:
            self.assertIn(f"[REDACTED:{kind}]", text)
            self.assertNotIn(core, text, kind)
            self.assertNotIn(core, out, kind)
            self.assertNotIn(core, path, kind)
        self.assertIn('title: "Keys [REDACTED:aws-access-key]"', text)
        self.assertIn("> KEY=[REDACTED:google-api-key]", text)
        self.assertIn('> used call: {"token": "[REDACTED:slack-token]"}', text)
        self.assertIn("the token: a unit of text", text)
        self.assertIn('redacted   "Keys [REDACTED:aws-access-key]": my key is [REDACTED:api-key] ok', out)

    # 8
    def test_dry_run_writes_nothing_and_reports_like_a_real_run(self):
        export = self.export([sleep_chat(), conv(CID2, "Other", msg("o1", "human", "2026-11-22T09:00:00Z", "x"))])
        code, dry, _ = self.run_import(export, "--dry-run")
        self.assertEqual(code, 0)
        self.assertEqual(self.files(), {})
        self.assertEqual(dry.splitlines()[-1], "Dry run: nothing written.")
        listing = self.tmp / "written.txt"
        _, real, _ = self.run_import(export, "--written", str(listing))
        self.assertEqual(dry.splitlines()[:-1], real.splitlines()[:-1])
        self.assertEqual(real.splitlines()[-1], "Wrote 2 files.")
        listed = listing.read_text(encoding="utf-8").splitlines()
        self.assertEqual([Path(p) for p in listed], [(self.vault / f).resolve() for f in self.files()])

    # 9
    def test_malformed_export_aborts_without_writing(self):
        bad = conv(CID2, "Broken", {"uuid": "x1", "sender": "human", "text": "no timestamp"})
        code, _, err = self.run_import(self.export([sleep_chat(), bad]))
        self.assertEqual(code, 1)
        self.assertIn(CID2, err)
        self.assertEqual(self.files(), {})
        broken_json = self.tmp / "broken.json"
        broken_json.write_text("{not json", encoding="utf-8")
        code, _, err = self.run_import(broken_json)
        self.assertEqual(code, 1)
        self.assertIn("cannot read export", err)

    # 10
    def test_same_title_same_day_gets_distinct_names(self):
        self.run_import(self.export([
            conv(CID, "Plans", msg("p1", "human", "2026-11-20T09:00:00Z", "a")),
            conv(CID2, "Plans", msg("p2", "human", "2026-11-20T10:00:00Z", "b")),
        ]))
        self.assertEqual(sorted(self.files()), [
            "raw/claude/2026/11/2026-11-20-plans-a1b2c3d4.md",
            "raw/claude/2026/11/2026-11-20-plans-e5f6a7b8.md",
        ])

    # 11
    def test_zip_folder_and_json_inputs_match(self):
        data = json.dumps([sleep_chat()])
        folder = self.tmp / "unzipped"
        folder.mkdir()
        (folder / "conversations.json").write_text(data, encoding="utf-8")
        archive = self.tmp / "data-export.zip"
        with zipfile.ZipFile(archive, "w") as z:
            z.writestr("conversations.json", data)
            z.writestr("users.json", "[]")
        results = []
        for name, src in [("json", folder / "conversations.json"), ("folder", folder), ("zip", archive)]:
            vault = self.tmp / f"vault-{name}"
            code, _, _ = self.run_import(src, vault=vault)
            self.assertEqual(code, 0, name)
            results.append(self.files(vault))
        self.assertEqual(results[0], results[1])
        self.assertEqual(results[0], results[2])
        self.assertEqual(len(results[0]), 1)

    # 12
    def test_same_day_continuations_get_numbered_suffixes(self):
        m = [msg(f"d{i}", "human", f"2026-11-20T{9 + i:02d}:00:00Z", f"msg {i}") for i in range(3)]
        for i in range(3):
            self.run_import(self.export([conv(CID, "Day", *m[:i + 1])]))
        base = "raw/claude/2026/11/2026-11-20-day-a1b2c3d4"
        self.assertEqual(sorted(self.files()), [f"{base}-2.md", f"{base}-3.md", f"{base}.md"])
        self.assertEqual(self.header(f"{base}-3.md")["continues"], f"{base}-2.md")
        self.assertIn("msg 2", self.text(f"{base}-3.md"))

    # 13
    def test_message_in_same_second_as_last_imported_is_kept(self):
        first = [msg("t1", "human", "2026-11-20T09:00:00Z", "one"), msg("t2", "assistant", "2026-11-20T09:00:05Z", "two")]
        self.run_import(self.export([conv(CID, "Tie", *first)]))
        self.run_import(self.export([conv(CID, "Tie", *first, msg("t3", "human", "2026-11-20T09:00:05Z", "three"))]))
        cont = "raw/claude/2026/11/2026-11-20-tie-a1b2c3d4-2.md"
        self.assertIn("three", self.text(cont))
        self.assertEqual(self.header(cont)["first_message_id"], "t3")

    # 14
    def test_awkward_title_round_trips_through_header(self):
        title = 'Plan: "A"\nB'
        export = self.export([conv(CID, title, msg("w1", "human", "2026-11-20T09:00:00Z", "x"))])
        self.run_import(export)
        (path,) = self.files()
        self.assertEqual(path, "raw/claude/2026/11/2026-11-20-plan-a-b-a1b2c3d4.md")
        self.assertEqual(self.header(path)["title"], title)
        _, out, _ = self.run_import(export)
        self.assertIn("0 new, 0 continuations, 1 unchanged", out)

    # Added after Neon's code review (docs/decisions.md).
    # 15
    def test_newest_file_is_end_of_continues_chain(self):
        same = [msg(f"q{i}", "human", "2026-11-20T09:00:05Z", f"same {i}") for i in range(4)]
        for i in range(4):
            self.run_import(self.export([conv(CID, "Tie", *same[:i + 1])]))
        before = self.files()
        _, out, _ = self.run_import(self.export([conv(CID, "Tie", *same)]))
        self.assertEqual(self.files(), before)
        self.assertIn("0 new, 0 continuations, 1 unchanged", out)
        # A renamed chat's continuation sorts before the original path; it must still be found as the newest.
        self.run_import(self.export([conv(CID, "Aardvark", *same, msg("q4", "human", "2026-11-20T09:00:05Z", "renamed"))]))
        before = self.files()
        _, out, _ = self.run_import(self.export([conv(CID, "Aardvark", *same, msg("q4", "human", "2026-11-20T09:00:05Z", "renamed"))]))
        self.assertEqual(self.files(), before)

    # 16
    def test_quoted_assignments_redacted(self):
        secret = "hunter2" * 2
        self.run_import(self.export([conv(CID, "Json", msg("j1", "human", "2026-11-20T09:00:00Z",
            f'config: {{"api_key": "{secret}"}}', content=[
                {"type": "text", "text": f'{{"password": "{secret}"}}'},
                {"type": "tool_use", "name": "login", "input": {"client_secret": secret}}]))]))
        (data,) = self.files().values()
        text = data.decode("utf-8")
        self.assertNotIn(secret, text)
        self.assertEqual(text.count("[REDACTED:assignment]"), 2)

    # 17
    def test_report_shows_redaction_late_in_long_line(self):
        line = "x" * 150 + " key " + SECRETS[0][1]
        _, out, _ = self.run_import(self.export([conv(CID, "Long", msg("l1", "human", "2026-11-20T09:00:00Z", line))]))
        reported = next(l for l in out.splitlines() if l.startswith("redacted"))
        self.assertIn("[REDACTED:api-key]", reported)

    # 18
    def test_timestamp_fallback_when_last_message_id_is_gone(self):
        self.run_import(self.export([sleep_chat()]))
        later = conv(CID, "Sleep schedule ideas", msg("m1", "human", "2026-11-20T09:14:00Z", "How should I sleep?"),
                     msg("m5", "human", "2026-11-24T09:00:00Z", "After a branch"))
        self.run_import(self.export([later]))
        cont = "raw/claude/2026/11/2026-11-24-sleep-schedule-ideas-a1b2c3d4.md"
        self.assertEqual(self.header(cont)["first_message_id"], "m5")
        self.assertNotIn("How should I sleep?", self.text(cont))

    # 19
    def test_offset_timestamps_are_filed_by_utc_date(self):
        self.run_import(self.export([conv(CID, "Late", msg("u1", "human", "2026-11-30T23:30:00-02:00", "late"))]))
        path = "raw/claude/2026/12/2026-12-01-late-a1b2c3d4.md"
        self.assertEqual(list(self.files()), [path])
        self.assertEqual(self.header(path)["first_message_at"], "2026-12-01T01:30:00Z")

    # 20
    def test_unexpected_structure_aborts_without_writing(self):
        bad = msg("b1", "human", "2026-11-20T10:00:00Z", "x", attachments=["not a dict"])
        code, _, err = self.run_import(self.export([sleep_chat(), conv(CID2, "Odd", bad)]))
        self.assertEqual(code, 1)
        self.assertIn(CID2, err)
        self.assertEqual(self.files(), {})

    # 21
    def test_user_notes_ignored_and_ids_cannot_escape_the_folder(self):
        note = self.vault / "raw" / "claude" / "my-note.md"
        note.parent.mkdir(parents=True)
        note.write_text("# My own note\n\nNo header here.\n", encoding="utf-8")
        code, _, _ = self.run_import(self.export([conv("../../evil", "Escape", msg("e1", "human", "2026-11-20T09:00:00Z", "x"))]))
        self.assertEqual(code, 0)
        self.assertEqual(sorted(self.files()), ["raw/claude/2026/11/2026-11-20-escape-evil.md", "raw/claude/my-note.md"])


if __name__ == "__main__":
    unittest.main()
