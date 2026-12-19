"""Tests for tools/lint_wiki.py. Run: python -m unittest discover tools/tests"""
import contextlib
import hashlib
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import lint_wiki as lw  # noqa: E402

RAW = "raw/notes/sleep.md"
FOOT = f"[^1]: [{RAW}](../{RAW})"


def page(type_, sources, body, group="health", created="2026-11-27", updated="2026-11-27"):
    return (f"---\ntype: {type_}\ncreated: {created}\nupdated: {updated}\n"
            f"sources: {json.dumps(sources)}\ngroup: {group}\n---\n\n{body}\n")


def index(*slugs, groups="health"):
    return f"# Index\n\nGroups: {groups}\n\n" + "".join(f"- [[{s}]] — x\n" for s in slugs)


def clean_vault():
    """One raw note, its summary, and two topics that link each other: no errors, no warnings."""
    return {
        RAW: "Naps after lunch helped.\n",
        "raw/.gitkeep": "",
        "wiki/index.md": index("src-sleep", "sleep-habits", "naps"),
        "wiki/log.md": "# Log\n\n## [2026-11-27] edit | vault created\n- Created [[index]].\n",
        "wiki/overview.md": "# Overview\n\nOne note so far.\n",
        "wiki/src-sleep.md": page("source-summary", [RAW],
                                  f"A note on naps.[^1]\n\n## Fed into\n\n- [[sleep-habits]]\n- [[naps]]\n\n{FOOT}"),
        "wiki/sleep-habits.md": page("topic", [RAW], f"Naps help; see [[naps]].[^1]\n\n{FOOT}"),
        "wiki/naps.md": page("topic", [RAW], f"Naps after lunch.[^1] Part of [[sleep-habits]].\n\n{FOOT}"),
    }


class LintTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.vault = Path(tmp.name) / "vault"

    def write(self, files):
        for rel, text in files.items():
            path = self.vault / rel
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8", newline="")
        (self.vault / "wiki").mkdir(parents=True, exist_ok=True)

    def run_lint(self, files=None, *flags):
        if files is not None:
            self.write(files)
        out = io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(io.StringIO()):
            code = lw.main(["--vault", str(self.vault), *flags])
        lines = out.getvalue().splitlines()
        return code, [l for l in lines if l.startswith("error")], [l for l in lines if l.startswith("warning")], lines

    def assertError(self, errors, page, check, fragment=""):
        hits = [e for e in errors if f" {page}: {check}: " in e and fragment in e]
        self.assertTrue(hits, f"no {check} error on {page} containing {fragment!r} in {errors}")

    # 1
    def test_empty_and_clean_vaults_pass(self):
        code, errors, warnings, lines = self.run_lint({
            "wiki/index.md": "# Index\n\nGroups: (none yet)\n\n## Topics\n",
            "wiki/log.md": "# Log\n\n## [2026-11-23] edit | vault created\n- Created [[index]], [[log]] and [[overview]].\n",
            "wiki/overview.md": "# Overview\n",
            "raw/.gitkeep": "",
        })
        self.assertEqual((code, errors, warnings), (0, [], []))
        self.assertEqual(lines[-1], "Lint: 0 errors, 0 warnings")
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.vault = Path(tmp.name) / "vault"
        code, errors, warnings, _ = self.run_lint(clean_vault())
        self.assertEqual((code, errors, warnings), (0, [], []))

    # 2
    def test_frontmatter_faults(self):
        cases = {
            "missing group": page("topic", [RAW], f"x[^1]\n\n{FOOT}").replace("group: health\n", ""),
            "unknown type": page("essay", [RAW], f"x[^1]\n\n{FOOT}"),
            "not a YYYY-MM-DD": page("topic", [RAW], f"x[^1]\n\n{FOOT}", created="2026-13-01"),
            "before created": page("topic", [RAW], f"x[^1]\n\n{FOOT}", created="2026-11-27", updated="2026-11-01"),
            "at least one": page("topic", [], "No claims."),
            "group is empty": page("topic", [RAW], f"x[^1]\n\n{FOOT}", group='""'),
            "no frontmatter": f"Just text.[^1]\n\n{FOOT}\n",
        }
        files = clean_vault()
        for i, text in enumerate(cases.values()):
            files[f"wiki/case-{i}.md"] = text
        files["wiki/case-bad-sources.md"] = page("topic", [RAW], f"x[^1]\n\n{FOOT}").replace(
            f'sources: ["{RAW}"]', f"sources: [{RAW}]")
        _, errors, _, _ = self.run_lint(files)
        for i, fragment in enumerate(cases):
            self.assertError(errors, f"case-{i}.md", "frontmatter", fragment)
        self.assertError(errors, "case-bad-sources.md", "frontmatter", "one-line list")

    # 3
    def test_footnote_faults(self):
        files = clean_vault()
        files["wiki/naps.md"] = page("topic", [RAW], f"A[^1] B[^2]. See [[sleep-habits]].\n\n{FOOT}\n[^3]: [{RAW}](../{RAW})")
        files["wiki/sleep-habits.md"] = page("topic", [RAW], f"x[^1] [[naps]]\n\n[^1]: see {RAW} and [a](../{RAW})")
        _, errors, _, _ = self.run_lint(files)
        self.assertError(errors, "naps.md", "footnotes", "[^2] has no definition")
        self.assertError(errors, "naps.md", "footnotes", "[^3] is defined but never referenced")
        self.assertError(errors, "sleep-habits.md", "footnotes", "exactly one link")

    # 4
    def test_source_faults_and_encoded_targets(self):
        files = clean_vault()
        files["raw/notes/my notes.md"] = "spaced\n"
        files["raw/notes/other.md"] = "other\n"
        files["wiki/naps.md"] = page("topic", [RAW, "raw/notes/my notes.md"],
            f"A.[^1] B.[^2] [[sleep-habits]]\n\n{FOOT}\n[^2]: [spaced](../raw/notes/my%20notes.md)")
        files["wiki/sleep-habits.md"] = page("topic", [RAW, "raw/notes/other.md"],
            f"A.[^1] C.[^2] D.[^3] E.[^4] [[naps]]\n\n{FOOT}\n[^2]: [x](../raw/notes/gone.md)\n"
            f"[^3]: [x](../outputs/answer.md)\n[^4]: [x](../raw/../wiki/naps.md)")
        files["wiki/src-other.md"] = page("source-summary", ["raw/notes/other.md"],
            "Other.[^1]\n\n## Fed into\n\n- [[sleep-habits]]\n\n[^1]: [o](../raw/notes/other.md)")
        files["wiki/src-my-notes.md"] = page("source-summary", ["raw/notes/my notes.md"],
            "Spaced.[^1]\n\n## Fed into\n\n- [[naps]]\n\n[^1]: [s](../raw/notes/my%20notes.md)")
        files["wiki/index.md"] = index("src-sleep", "sleep-habits", "naps", "src-other", "src-my-notes")
        files["wiki/src-sleep.md"] = files["wiki/src-sleep.md"]
        _, errors, _, _ = self.run_lint(files)
        self.assertFalse([e for e in errors if " naps.md: " in e], errors)  # %20 target resolved and matched
        self.assertError(errors, "sleep-habits.md", "sources", "missing raw file")
        self.assertError(errors, "sleep-habits.md", "sources", "[^3] points outside raw/")
        self.assertError(errors, "sleep-habits.md", "sources", "[^4] points outside raw/")
        self.assertError(errors, "sleep-habits.md", "sources", "lists raw/notes/other.md but no footnote cites it")
        files["wiki/naps.md"] = page("topic", [RAW], f"A.[^1] B.[^2] [[sleep-habits]]\n\n{FOOT}\n[^2]: [spaced](../raw/notes/my%20notes.md)")
        _, errors, _, _ = self.run_lint(files)
        self.assertError(errors, "naps.md", "sources", "cites raw/notes/my notes.md but sources: doesn't list it")

    # 5
    def test_links_on_every_page_and_code_ignored(self):
        files = clean_vault()
        files["wiki/naps.md"] = page("topic", [RAW], f"[[sleep-habits|habits]] [[sleep-habits#Naps]] "
                                     f"[[sleep-habits#Naps|n]] `[[not-a-page]]`\n\n```\n[[also-not]]\n```\n[^1]\n\n{FOOT}")
        files["wiki/log.md"] += "- Touched [[ghost]].\n"
        code, errors, _, _ = self.run_lint(files)
        self.assertEqual(code, 1)
        self.assertEqual([e for e in errors if "links" in e], ["error   log.md: links: [[ghost]] doesn't resolve to a wiki page"])

    # 6
    def test_slug_matching_raw_or_output_stem(self):
        files = clean_vault()
        files["raw/naps.md"] = "a raw file named naps\n"
        files["outputs/sleep-habits.md"] = "an output\n"
        _, errors, _, _ = self.run_lint(files)
        self.assertError(errors, "naps.md", "slug")
        self.assertError(errors, "sleep-habits.md", "slug")

    # 7
    def test_index_coverage_and_groups(self):
        files = clean_vault()
        files["wiki/index.md"] = index("src-sleep", "sleep-habits", groups="health, work")
        _, errors, _, _ = self.run_lint(files)
        self.assertError(errors, "naps.md", "index", "not listed")
        self.assertError(errors, "index.md", "index", "Groups: lists ['health', 'work'] but pages use ['health']")

    # 8
    def test_summary_faults(self):
        files = clean_vault()
        files["raw/a/notes.md"] = "a\n"
        files["raw/b/notes.md"] = "b\n"
        foot_a, foot_b = "[^1]: [a](../raw/a/notes.md)", "[^1]: [b](../raw/b/notes.md)"
        files["wiki/src-notes.md"] = page("source-summary", ["raw/a/notes.md"], f"A.[^1]\n\n## Fed into\n\n{foot_a}")
        files["wiki/src-b-notes.md"] = page("source-summary", ["raw/b/notes.md"], f"B.[^1]\n\n## Fed into\n\n{foot_b}")
        files["wiki/src-wrong.md"] = page("source-summary", [RAW], f"W.[^1]\n\n## Fed into\n\n{FOOT}")
        files["wiki/src-two.md"] = page("source-summary", [RAW, "raw/a/notes.md"], f"T.[^1][^2]\n\n{FOOT}\n[^2]: [a](../raw/a/notes.md)")
        files["wiki/src-sleep.md"] = page("source-summary", [RAW], f"S.[^1]\n\n## Fed into\n\n- [[naps]]\n- [[src-notes]]\n\n{FOOT}")
        files["wiki/index.md"] = index("src-sleep", "sleep-habits", "naps", "src-notes", "src-b-notes", "src-wrong", "src-two")
        _, errors, _, _ = self.run_lint(files)
        self.assertFalse([e for e in errors if "src-notes.md" in e or "src-b-notes.md" in e], errors)  # both name forms accepted
        self.assertError(errors, "src-wrong.md", "summary", "name should be")
        self.assertError(errors, "src-two.md", "summary", "exactly one raw file")
        self.assertError(errors, "src-sleep.md", "summary", "more than one summary")
        self.assertError(errors, "src-sleep.md", "summary", "missing [[sleep-habits]]")
        self.assertError(errors, "src-sleep.md", "summary", "lists [[src-notes]]")
        files["wiki/src-wrong.md"] = page("source-summary", ["raw/a/notes.md"], f"No section.[^1]\n\n{foot_a}")
        _, errors, _, _ = self.run_lint(files)
        self.assertError(errors, "src-wrong.md", "summary", "no ## Fed into")

    # 9
    def test_layout_faults(self):
        files = clean_vault()
        files["wiki/sub/page.md"] = "x\n"
        files["wiki/picture.png"] = "x"
        files["wiki/Naps-Two.md"] = page("topic", [RAW], f"[[naps]][^1]\n\n{FOOT}")
        _, errors, _, _ = self.run_lint(files)
        self.assertError(errors, "sub", "layout", "subfolders")
        self.assertError(errors, "picture.png", "layout", "only .md")
        self.assertError(errors, "Naps-Two.md", "layout", "kebab-case")

    # 10
    def test_uningested_warnings_and_order(self):
        files = clean_vault()
        files["raw/claude/2026/11/2026-11-20-chat-a1b2c3d4-2.md"] = "c2\n"
        files["raw/claude/2026/11/2026-11-20-chat-a1b2c3d4.md"] = "c1\n"
        files["raw/claude/2026/11/2026-11-19-older-e5f6a7b8.md"] = "old\n"
        files["raw/notes/undated.md"] = "u\n"
        files["raw/.obsidian/x.md"] = "ignored\n"
        self.write(files)
        undated = self.vault / "raw/notes/undated.md"
        os.utime(undated, (1700000000, 1700000000))  # 2023-11-14, before every dated file
        code, errors, warnings, _ = self.run_lint()
        self.assertEqual((code, errors), (0, []))
        self.assertEqual(sum("uningested" in w for w in warnings), 4)
        self.assertFalse([w for w in warnings if ".gitkeep" in w or ".obsidian" in w])
        _, _, _, lines = self.run_lint(None, "--uningested")
        self.assertEqual(lines, [
            "raw/notes/undated.md",
            "raw/claude/2026/11/2026-11-19-older-e5f6a7b8.md",
            "raw/claude/2026/11/2026-11-20-chat-a1b2c3d4.md",
            "raw/claude/2026/11/2026-11-20-chat-a1b2c3d4-2.md",
        ])

    def test_uningested_uses_first_commit_date_over_mtime(self):
        files = clean_vault()
        files["raw/notes/undated.md"] = "u\n"
        files["raw/claude/2026/11/2026-11-20-chat-a1b2c3d4.md"] = "c1\n"
        self.write(files)
        env = {**os.environ, "GIT_AUTHOR_DATE": "2026-11-25T12:00:00Z", "GIT_COMMITTER_DATE": "2026-11-25T12:00:00Z"}
        git = lambda *a: subprocess.run(["git", *a], cwd=self.vault, check=True, capture_output=True, env=env)
        git("init", "-q")
        git("-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.hooksPath=/dev/null", "add", "raw/notes/undated.md")
        git("-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.hooksPath=/dev/null", "commit", "-q", "-m", "add")
        os.utime(self.vault / "raw/notes/undated.md", (1700000000, 1700000000))  # mtime says 2023; the commit says 2026-11-25
        _, _, _, lines = self.run_lint(None, "--uningested")
        self.assertEqual(lines, ["raw/claude/2026/11/2026-11-20-chat-a1b2c3d4.md", "raw/notes/undated.md"])

    # 11
    def test_orphans(self):
        files = clean_vault()
        files["wiki/naps.md"] = page("topic", [RAW], f"Naps after lunch.[^1]\n\n{FOOT}")  # no longer links sleep-habits
        code, errors, warnings, _ = self.run_lint(files)
        self.assertEqual((code, errors), (0, []))
        self.assertEqual(warnings, ["warning sleep-habits.md: orphan: no other content page links here"])  # index and Fed into don't count

    # 12
    def test_exit_codes_and_crlf(self):
        files = {k: v.replace("\n", "\r\n") for k, v in clean_vault().items()}
        code, errors, warnings, _ = self.run_lint(files)
        self.assertEqual((code, errors, warnings), (0, [], []))
        files["wiki/naps.md"] = files["wiki/naps.md"].replace("[[sleep-habits]]", "[[nowhere]]")
        code, _, _, _ = self.run_lint(files)
        self.assertEqual(code, 1)

    # Added after Neon's code review (docs/decisions.md).
    def test_footnote_edge_cases(self):
        files = clean_vault()
        files["wiki/naps.md"] = page("topic", [RAW],
            f"Three reasons[^1]: see [[sleep-habits]]. `[^9]` in code\n\n```\n[^8]\n```\n\n{FOOT}\n[^1]: [again](../{RAW})")
        _, errors, _, _ = self.run_lint(files)
        self.assertFalse([e for e in errors if "never referenced" in e or "[^8]" in e or "[^9]" in e], errors)
        self.assertError(errors, "naps.md", "footnotes", "[^1] is defined more than once")

    def test_non_relative_targets_and_duplicate_sources(self):
        files = clean_vault()
        absolute = (self.vault / RAW).resolve().as_posix()
        files["wiki/naps.md"] = page("topic", [RAW, RAW], f"A[^1] B[^2] C[^3] [[sleep-habits]]\n\n{FOOT}\n"
                                     f"[^2]: [a]({absolute})\n[^3]: [b](..\\raw\\notes\\sleep.md)")
        _, errors, _, _ = self.run_lint(files)
        self.assertError(errors, "naps.md", "sources", "[^2] must be a relative path")
        self.assertError(errors, "naps.md", "sources", "[^3] must be a relative path")
        self.assertError(errors, "naps.md", "frontmatter", f"lists {RAW} twice")

    def test_odd_summary_source_does_not_crash(self):
        files = clean_vault()
        for i, odd in enumerate(["raw/", "raw/.", "raw/a/.."]):
            files[f"wiki/src-odd-{i}.md"] = page("source-summary", [odd], "Odd.\n\n## Fed into\n")
        code, errors, _, _ = self.run_lint(files)
        self.assertEqual(code, 1)
        for i in range(3):
            self.assertError(errors, f"src-odd-{i}.md", "summary", "name should be")

    def test_frontmatter_is_not_scanned_as_markdown(self):
        files = clean_vault()
        odd = "raw/notes/[[x]] [^z] ```.md"
        files[odd] = "odd name\n"
        files["wiki/src-x-z.md"] = page("source-summary", [odd],
            "Odd.[^1]\n\n## Fed into\n\n[^1]: [o](../raw/notes/%5B%5Bx%5D%5D%20%5B%5Ez%5D%20%60%60%60.md)")
        files["wiki/index.md"] = index("src-sleep", "sleep-habits", "naps", "src-x-z")
        code, errors, _, _ = self.run_lint(files)
        self.assertEqual((code, errors), (0, []))

    def test_slug_clash_ignores_case_and_dot_folders(self):
        files = clean_vault()
        files["raw/Naps.md"] = "mixed case\n"
        files["outputs/.drafts/sleep-habits.md"] = "hidden draft\n"
        _, errors, _, _ = self.run_lint(files)
        self.assertError(errors, "naps.md", "slug")
        self.assertFalse([e for e in errors if "sleep-habits.md: slug" in e], errors)

    def test_empty_fed_into_at_end_of_file(self):
        files = clean_vault()
        files["raw/notes/empty.md"] = "nothing worth keeping\n"
        files["wiki/src-empty.md"] = page("source-summary", ["raw/notes/empty.md"],
            "Nothing to keep.[^1]\n\n[^1]: [e](../raw/notes/empty.md)\n\n## Fed into").rstrip("\n")
        files["wiki/index.md"] = index("src-sleep", "sleep-habits", "naps", "src-empty")
        code, errors, _, _ = self.run_lint(files)
        self.assertEqual((code, errors), (0, []))

    def test_self_links_and_special_page_links_do_not_clear_orphans(self):
        files = clean_vault()
        files["wiki/naps.md"] = page("topic", [RAW], f"Naps.[^1] Also [[naps]].\n\n{FOOT}")
        files["wiki/sleep-habits.md"] = page("topic", [RAW], f"Habits.[^1] Self: [[sleep-habits]].\n\n{FOOT}")
        files["wiki/overview.md"] = "# Overview\n\n[[naps]] and [[sleep-habits]].\n"
        files["wiki/log.md"] += "- Touched [[naps]].\n"
        _, _, warnings, _ = self.run_lint(files)
        self.assertEqual(sorted(w.split(":")[0] for w in warnings), ["warning naps.md", "warning sleep-habits.md"])

    def test_missing_index_or_groups_line(self):
        files = clean_vault()
        files["wiki/index.md"] = "# Index\n\n" + "".join(f"- [[{s}]]\n" for s in ("src-sleep", "sleep-habits", "naps"))
        _, errors, _, _ = self.run_lint(files)
        self.assertError(errors, "index.md", "index", "no Groups: line")
        (self.vault / "wiki/index.md").unlink()
        _, errors, _, _ = self.run_lint()
        self.assertError(errors, "index.md", "index", "missing")

    def test_uningested_natural_order_for_long_chains(self):
        files = clean_vault()
        base = "raw/claude/2026/11/2026-11-20-chat-a1b2c3d4"
        for suffix in ("", "-2", "-10", "-3"):
            files[f"{base}{suffix}.md"] = "c\n"
        _, _, _, lines = self.run_lint(files, "--uningested")
        self.assertEqual(lines, [f"{base}.md", f"{base}-2.md", f"{base}-3.md", f"{base}-10.md"])

    def test_special_pages_are_not_typed_pages(self):
        files = clean_vault()
        files["wiki/overview.md"] = "# Overview\n\nNo frontmatter, never in the index, links [[naps]].\n"
        code, errors, _, _ = self.run_lint(files)
        self.assertEqual((code, errors), (0, []))


# Phase 3b: page and timestamp citations (docs/plans/phase-3b.md, Citations and Lint).
PDF, AUDIO, IMAGE = "raw/docs/report.pdf", "raw/audio/memo.m4a", "raw/img/sign.png"
DATA = {PDF: "%PDF fake", AUDIO: "fake audio", IMAGE: "fake png"}


def extracted(raw, body, **fields):
    header = {"source": raw, "sha256": hashlib.sha256(DATA[raw].encode()).hexdigest(), **fields}
    return "---\n" + "".join(f"{k}: {json.dumps(v)}\n" for k, v in header.items()) + "---\n\n" + body


def media_vault():
    """A PDF, a recording and an image, each extracted, summarised and cited correctly: no errors, no warnings."""
    files = clean_vault()
    files.update({
        PDF: DATA[PDF], AUDIO: DATA[AUDIO], IMAGE: DATA[IMAGE],
        "extracted/docs/report.pdf.md": extracted(PDF, "## Page 1\n\na\n", pages=3),
        "extracted/audio/memo.m4a.md": extracted(AUDIO, "[00:00:00] hello\n[00:01:23] later\n", duration=100.0),
        "extracted/img/sign.png.md": extracted(IMAGE, "## Text\n\nOPEN\n"),
        "wiki/lamps.md": page("topic", [PDF, AUDIO, IMAGE],
            "Page two.[^1] Spoken.[^2] Signed.[^3] See [[naps]].\n\n"
            f"[^1]: [p](../{PDF}#page=2)\n[^2]: [t](../{AUDIO}#t=83)\n[^3]: [i](../{IMAGE})"),
        "wiki/src-report.md": page("source-summary", [PDF], f"A report.[^1]\n\n## Fed into\n\n- [[lamps]]\n\n[^1]: [r](../{PDF})"),
        "wiki/src-memo.md": page("source-summary", [AUDIO], f"A memo.[^1]\n\n## Fed into\n\n- [[lamps]]\n\n[^1]: [m](../{AUDIO})"),
        "wiki/src-sign-png.md": page("source-summary", [IMAGE], f"A sign.[^1]\n\n## Fed into\n\n- [[lamps]]\n\n[^1]: [s](../{IMAGE})"),
    })
    files["wiki/naps.md"] = files["wiki/naps.md"].replace("Part of", "Lit by [[lamps]]. Part of")
    files["wiki/index.md"] = index("src-sleep", "sleep-habits", "naps", "lamps", "src-report", "src-memo", "src-sign-png")
    return files


class MediaLintTest(unittest.TestCase):
    setUp, write, run_lint, assertError = LintTest.setUp, LintTest.write, LintTest.run_lint, LintTest.assertError

    def lamps(self, *footnotes, sources=(PDF, AUDIO, IMAGE)):
        refs = " ".join(f"x.[^{i}]" for i in range(1, len(footnotes) + 1))
        defs = "\n".join(f"[^{i}]: [x](../{f})" for i, f in enumerate(footnotes, 1))
        return page("topic", list(sources), f"{refs} See [[naps]].\n\n{defs}")

    def test_media_vault_is_clean(self):
        code, errors, warnings, _ = self.run_lint(media_vault())
        self.assertEqual((code, errors, warnings), (0, [], []))

    def test_locator_errors(self):
        files = media_vault()
        files["raw/notes/plain.md"] = "plain\n"
        files["wiki/lamps.md"] = self.lamps(PDF, AUDIO, f"{PDF}#page=4", f"{AUDIO}#t=200", f"{PDF}#t=3",
                                            f"{IMAGE}#page=1", "raw/notes/plain.md#page=1", f"{AUDIO}#t=x",
                                            sources=(PDF, AUDIO, IMAGE, "raw/notes/plain.md"))
        _, errors, _, _ = self.run_lint(files)
        self.assertError(errors, "lamps.md", "locator", f"[^1] cites {PDF} without #page=")
        self.assertError(errors, "lamps.md", "locator", f"[^2] cites {AUDIO} without #t=")
        self.assertError(errors, "lamps.md", "locator", "[^3] page 4 doesn't exist")
        self.assertError(errors, "lamps.md", "locator", "[^4] #t=200 is outside")
        self.assertError(errors, "lamps.md", "locator", "[^5] locator must be #page=N")
        self.assertError(errors, "lamps.md", "locator", "[^6] a locator on a file without pages or times")
        self.assertError(errors, "lamps.md", "locator", "[^7] a locator on a file without pages or times")
        self.assertError(errors, "lamps.md", "locator", "[^8] locator must be #t=S")
        self.assertFalse([e for e in errors if "sources:" in e], errors)  # fragments don't count as different files

    def test_off_segment_time_is_only_a_warning(self):
        files = media_vault()
        files["wiki/lamps.md"] = self.lamps(f"{PDF}#page=1", f"{AUDIO}#t=84.5", IMAGE)
        code, errors, warnings, _ = self.run_lint(files)
        self.assertEqual((code, errors), (0, []))
        self.assertTrue(any("#t=84.5 doesn't start a transcript segment" in w for w in warnings), warnings)

    def test_missing_extraction_and_changed_hash(self):
        files = media_vault()
        del files["extracted/img/sign.png.md"]
        files["raw/docs/new.pdf"] = "%PDF new"
        files["extracted/audio/memo.m4a.md"] = extracted(AUDIO, "[00:01:23] later\n", duration=100.0).replace(
            hashlib.sha256(DATA[AUDIO].encode()).hexdigest(), "0" * 64)
        _, errors, warnings, _ = self.run_lint(files)
        self.assertError(errors, "lamps.md", "locator", f"{IMAGE} has no extracted file")
        self.assertTrue(any(f" {IMAGE}: extracted: no extracted text" in w for w in warnings), warnings)
        self.assertTrue(any(" raw/docs/new.pdf: extracted: no extracted text" in w for w in warnings), warnings)
        self.assertTrue(any(f" {AUDIO}: extracted: changed since it was extracted" in w for w in warnings), warnings)

    def test_git_ignored_recording_missing_from_disk_is_a_warning(self):
        files = media_vault()
        del files[AUDIO]
        code, errors, warnings, _ = self.run_lint(files)
        self.assertEqual((code, errors), (0, []))
        self.assertTrue(any(f"cites {AUDIO}, which is git-ignored and missing from disk" in w for w in warnings), warnings)
        files = media_vault()
        del files[PDF]  # a PDF is committed, so missing means broken
        self.vault = self.vault.with_name("vault2")
        _, errors, _, _ = self.run_lint(files)
        self.assertError(errors, "lamps.md", "sources", "missing raw file")

    def test_summary_name_with_extension(self):
        self.assertEqual(lw.summary_names("raw/docs/x.pdf"),
                         {"src-x", "src-docs-x", "src-x-pdf", "src-docs-x-pdf"})

    def test_percent_23_is_part_of_the_file_name(self):  # added after Neon's code review
        files = media_vault()
        files["raw/notes/issue #4.md"] = "hash in name\n"
        files["wiki/src-issue-4.md"] = page("source-summary", ["raw/notes/issue #4.md"],
            "An issue.[^1]\n\n## Fed into\n\n[^1]: [i](../raw/notes/issue%20%234.md)")
        files["wiki/index.md"] = files["wiki/index.md"] + "- [[src-issue-4]] — x\n"
        code, errors, _, _ = self.run_lint(files)
        self.assertEqual((code, errors), (0, []))


# Phase 4: the shared page parser and the safety checks (docs/plans/phase-4.md).
class ParserTest(unittest.TestCase):
    def plain(self, body):
        return lw.strip_code(body)

    def test_fences(self):
        self.assertNotIn("[[a]]", self.plain("```\n[[a]]\n```\nafter"))
        self.assertNotIn("[[a]]", self.plain("~~~ python\n[[a]]\n~~~"))
        self.assertNotIn("[[a]]", self.plain("````\n```\n[[a]]\n```\n````"))  # a shorter fence doesn't close
        self.assertNotIn("[[a]]", self.plain("   ```\n[[a]]\n   ```"))  # indented up to 3 spaces
        self.assertIn("[[a]]", self.plain("    ```\n[[a]]"))  # 4 spaces: not a fence
        self.assertNotIn("[[b]]", self.plain("```\nopen\n[[b]]"))  # an unclosed fence runs to the end
        self.assertIn("[[c]]", self.plain("```foo``` and [[c]]"))  # inline code at the start of a line
        self.assertIn("[[d]]", self.plain("```\n[[x]]\n~~~\n```\n[[d]]"))  # ~~~ doesn't close a ``` fence

    def test_inline_code(self):
        self.assertIn("[[a]]", self.plain("`` ``` `` then [[a]]"))  # ``` inside inline code hides nothing after it
        self.assertNotIn("[[a]]", self.plain("`[[a]]` text"))
        self.assertIn("[[a]]", self.plain("a ` stray\n\n[[a]] and ` b"))  # backticks don't pair across a blank line
        self.assertIn("[[a]]", self.plain("`` one ` [[a]]"))  # unmatched runs stay text

    def test_resolve_matches_the_app(self):  # app/src/logic.test.tsx runs the same cases (docs/plans/phase-5.md)
        cases = json.loads((Path(__file__).resolve().parent / "fixtures" / "resolve-cases.json").read_text(encoding="utf-8"))
        for case in cases:
            found = lw.resolve(case["target"], set(case["slugs"]))
            self.assertEqual(list(found) if found else None, case["expect"], case["target"])

    def test_title_and_resolve(self):
        self.assertEqual(lw.page_title("```\n# not this\n```\n# Real `x` title\n", "s"), "Real `x` title")
        self.assertEqual(lw.page_title("no heading\n", "slug"), "slug")
        slugs = {"sleep-habits"}
        self.assertEqual(lw.resolve("sleep-habits", slugs), ("sleep-habits", True))
        self.assertEqual(lw.resolve(" Sleep Habits ", slugs), ("sleep-habits", False))
        self.assertIsNone(lw.resolve("ghost", slugs))

    def test_unsafe_links(self):
        bad = ["[x](javascript:alert(1))", "[x](<javascript:alert(1)>)", "[r]: javascript:alert(1)",
               "<javascript:alert(1)>", "[x](JaVaScRiPt:x)", "[x](java&#115;cript:x)", "[x](data:text/html,x)",
               "[x](file:///C:/x)"]
        for text in bad:
            self.assertTrue(lw.unsafe_links(text), text)
        good = ["[x](https://a.org)", "[x](mailto:a@b.org)", "<https://a.org>", "<a@b.org>", "[x](page.md#sec:1)",
                "[^1]: [r](../raw/a.md)", "[x](../raw/a%20b.md)"]
        for text in good:
            self.assertFalse(lw.unsafe_links(text), text)

    def test_html_tags(self):
        for text in ["<script>x</script>", "<img\nsrc=x onerror=y>", "<br/>", "a<b and c>d"]:
            self.assertTrue(lw.HTML_TAG.search(text), text)
        for text in ["<https://a.org>", "<a@b.org>", "a < b > c", "1<2"]:
            self.assertFalse(lw.HTML_TAG.search(text), text)


    # Added after Neon's code review (docs/decisions.md, "Neon's review of the Phase 4 code").
    def test_escaped_backticks_and_joined_text(self):
        self.assertIn("<script>", self.plain("\\` <script>x</script> `"))  # an escaped backtick opens nothing
        self.assertNotIn("<b>", self.plain("Use \\` then `<b>x</b>`"))  # ...so the real span still pairs
        self.assertNotIn("<a>", self.plain("<`x`a>"))  # a removed span leaves a space, not a joined tag
        self.assertNotIn("[[a]]", self.plain("``[[a]]\\``"))  # a backslash before the closer is code text

    def test_title_ending_in_hash(self):
        self.assertEqual(lw.page_title("# C#\n", "s"), "C#")
        self.assertEqual(lw.page_title("# Closed heading ##\n", "s"), "Closed heading")

    def test_more_unsafe_forms(self):
        for text in ["[x](javascript\\:alert(1))", "[r]:\n  javascript:alert(1)", "[x](\x01javascript:alert(1))",
                     " [^1]: javascript:alert(1)"]:
            self.assertTrue(lw.unsafe_links(text), repr(text))
        for text in ['<img alt="<" src=x onerror=alert(1)>', "<svg/onload=alert(1)>", "<!-- hidden -->",
                     "<!DOCTYPE html>", "<?php x ?>", "<![CDATA[x]]>"]:
            self.assertTrue(lw.HTML_TAG.search(text), text)


class SafetyLintTest(unittest.TestCase):
    setUp, write, run_lint, assertError = LintTest.setUp, LintTest.write, LintTest.run_lint, LintTest.assertError

    def test_new_errors(self):
        files = clean_vault()
        files["wiki/naps.md"] = page("topic", [RAW], f"Naps.[^1] Part of [[sleep-habits]]. <b>bold</b> "
                                     f"[x](javascript:alert(1)) `<i>code is fine</i>`\n\n{FOOT}", group="Health Stuff")
        files["wiki/con.md"] = page("topic", [RAW], f"Device.[^1] [[naps]]\n\n{FOOT}")
        files["wiki/guide.md"] = page("topic", [RAW], f"Clashes with GUIDE.md.[^1] [[naps]]\n\n{FOOT}")
        files["wiki/index.md"] = index("src-sleep", "sleep-habits", "naps", "con", "guide")
        _, errors, _, _ = self.run_lint(files)
        self.assertError(errors, "naps.md", "frontmatter", "group must be lowercase kebab-case")
        self.assertError(errors, "naps.md", "html", "<b>")
        self.assertError(errors, "naps.md", "links", "only http, https and mailto")
        self.assertFalse([e for e in errors if "<i>" in e], errors)
        self.assertError(errors, "con.md", "layout", "Windows device name")
        self.assertError(errors, "guide.md", "layout", "or 'guide'")

    def test_slug_form_links_count_everywhere(self):
        files = clean_vault()
        files["wiki/naps.md"] = page("topic", [RAW], f"Naps.[^1] Part of [[Sleep Habits]].\n\n{FOOT}")
        files["wiki/src-sleep.md"] = files["wiki/src-sleep.md"].replace("[[sleep-habits]]", "[[Sleep Habits]]")
        files["wiki/index.md"] = files["wiki/index.md"].replace("[[sleep-habits]]", "[[Sleep Habits]]")
        code, errors, warnings, _ = self.run_lint(files)
        self.assertEqual((code, errors), (0, []))
        self.assertTrue(any("naps.md: links: [[Sleep Habits]] resolves by its slug form; write [[sleep-habits]]" in w
                            for w in warnings), warnings)
        self.assertFalse([w for w in warnings if "orphan" in w], warnings)

    def test_bom_and_invalid_utf8(self):
        files = clean_vault()
        files["wiki/naps.md"] = "\ufeff" + files["wiki/naps.md"]
        code, errors, _, _ = self.run_lint(files)
        self.assertEqual((code, errors), (0, []))
        (self.vault / "wiki" / "bad.md").write_bytes(b"---\ntype: topic\n\xff\xfe broken\n")
        code, errors, _, _ = self.run_lint()
        self.assertEqual(code, 1)
        self.assertError(errors, "bad.md", "layout", "not valid UTF-8")

    def test_triple_backtick_in_inline_code_no_longer_hides_errors(self):  # audit B01
        files = clean_vault()
        files["wiki/naps.md"] = page("topic", [RAW], f"Naps.[^1] `` ``` `` [[ghost]] [^9]\n\n{FOOT}")
        _, errors, _, _ = self.run_lint(files)
        self.assertError(errors, "naps.md", "links", "[[ghost]]")
        self.assertError(errors, "naps.md", "footnotes", "[^9] has no definition")


if __name__ == "__main__":
    unittest.main()
