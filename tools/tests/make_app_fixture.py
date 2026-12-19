#!/usr/bin/env python3
"""Write the Phase 5 app's two fake vaults (docs/plans/phase-5.md, "Fake vault"). Everything here is synthetic.

- app/fixtures/vault/: about 15 pages in two clusters, passing lint and build_graph.py --check.
- app/fixtures/hostile-vault/: pages lint forbids, with a graph built past the lint gate on purpose,
  so the app's own defences can be tested.

Usage: python tools/tests/make_app_fixture.py
"""
import hashlib
import json
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path.insert(0, str(REPO / "tools"))
import build_graph as bg  # noqa: E402
import lint_wiki as lw  # noqa: E402

FIXTURES = REPO / "app" / "fixtures"
DATE = "2026-12-19"
WORKSHOP, GARDEN = "raw/notes/workshop.md", "raw/notes/garden.md"
PDF, MEMO = "raw/docs/inventory.pdf", "raw/audio/memo.m4a"
PDF_PAGES = {1: "Harbour lantern inventory\nCopper wicks arrived on Tuesday\nSeventeen crates of paraffin",
             2: "SCANNED MARGIN NOTE\nReplace the cracked chimney glass"}
MEMO_LINES = [(0, "The lighthouse keeper counts the boats every evening."),
              (5, "Bring the blue umbrella to the market on Friday."),
              (10, "Our garden produced 11 pumpkins this autumn.")]


def page(type_, group, sources, body):
    return (f"---\ntype: {type_}\ncreated: {DATE}\nupdated: {DATE}\nsources: {json.dumps(sources)}\n"
            f"group: {group}\n---\n\n{body}\n")


def foot(n, raw, locator=""):
    shown = raw + (f", p. {locator[6:]}" if locator.startswith("#page=") else "")
    return f"[^{n}]: [{shown}](../{raw.replace(' ', '%20')}{locator})"


# slug: (type, group, title, [(sentence, raw, locator)], links)
CONTENT = {
    "brass-lantern": ("project", "workshop", "Brass lantern restoration",
                      [("The user is restoring a brass storm lantern.", WORKSHOP, ""),
                       ("Copper wicks arrived on Tuesday.", PDF, "#page=1")],
                      ["wicks", "chimney-glass", "paraffin", "choose-wick-type", "garden-plan"]),
    "wicks": ("topic", "workshop", "Wicks", [("Copper wicks arrived on Tuesday.", PDF, "#page=1")],
              ["brass-lantern", "chimney-glass", "paraffin", "choose-wick-type"]),
    "chimney-glass": ("topic", "workshop", "Chimney glass",
                      [("A scanned note says to replace the cracked chimney glass.", PDF, "#page=2")],
                      ["brass-lantern", "wicks", "paraffin", "choose-wick-type"]),
    "paraffin": ("topic", "workshop", "Paraffin", [("There are seventeen crates of paraffin.", PDF, "#page=1")],
                 ["brass-lantern", "wicks", "chimney-glass", "choose-wick-type"]),
    "choose-wick-type": ("decision", "workshop", "Choose a wick type",
                         [("The user chose flat cotton wicks for the storm lantern.", WORKSHOP, "")],
                         ["brass-lantern", "wicks", "chimney-glass", "paraffin"]),
    "garden-plan": ("project", "garden", "Garden plan",
                    [("The user plans a pumpkin bed by the shed.", GARDEN, ""),
                     ("A voice memo says the garden produced 11 pumpkins.", MEMO, "#t=10")],
                    ["pumpkins", "compost", "seed-swap", "jane-doe"]),
    "pumpkins": ("topic", "garden", "Pumpkins", [("The garden produced 11 pumpkins this autumn.", MEMO, "#t=10")],
                 ["garden-plan", "compost", "seed-swap", "jane-doe"]),
    "compost": ("topic", "garden", "Compost", [("Compost goes on the beds in March.", GARDEN, "")],
                ["garden-plan", "pumpkins", "seed-swap", "jane-doe"]),
    "seed-swap": ("topic", "garden", "Seed swap", [("A seed swap runs at the market on Friday.", MEMO, "#t=5")],
                  ["garden-plan", "pumpkins", "compost", "jane-doe"]),
    "jane-doe": ("person", "garden", "Jane Doe", [("Jane Doe runs the seed swap.", GARDEN, "")],
                 ["garden-plan", "pumpkins", "compost", "seed-swap"]),
}
SUMMARIES = {
    "src-workshop": (WORKSHOP, "workshop", "Workshop notes on the brass lantern."),
    "src-garden": (GARDEN, "garden", "Garden notes for the coming year."),
    "src-inventory": (PDF, "workshop", "A two-page lantern inventory; the second page is a scan."),
    "src-memo": (MEMO, "garden", "A 15-second voice memo of three short sentences."),
}


def content_page(slug, spec):
    type_, group, title, claims, links = spec
    sources = list(dict.fromkeys(raw for _, raw, _ in claims))
    text = " ".join(f"{s}[^{i}]" for i, (s, _, _) in enumerate(claims, 1))
    defs = "\n".join(foot(i, raw, loc) for i, (_, raw, loc) in enumerate(claims, 1))
    see = " ".join(f"[[{l}]]" for l in links)
    return page(type_, group, sources, f"# {title}\n\n{text}\n\nSee also {see}.\n\n{defs}")


def write(root, files):
    if root.exists():
        shutil.rmtree(root)
    for rel, data in files.items():
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        if isinstance(data, bytes):
            path.write_bytes(data)
        else:
            path.write_text(data, encoding="utf-8", newline="\n")


def fake_vault():
    pdf = (HERE / "fixtures" / "doc.pdf").read_bytes()
    files = {
        WORKSHOP: "Restoring the brass storm lantern. Chose flat cotton wicks.\n",
        GARDEN: "Pumpkin bed by the shed. Compost in March. Jane Doe runs the seed swap.\n",
        PDF: pdf,  # the memo's recording is absent on purpose, as git-ignored audio is in another clone
        "raw/.gitkeep": "",
        "extracted/docs/inventory.pdf.md": (
            f"---\nsource: \"{PDF}\"\nsha256: \"{hashlib.sha256(pdf).hexdigest()}\"\nsize: {len(pdf)}\n"
            "extractor: \"pdf\"\ntool_version: \"fixture\"\nextracted_at: \"2026-12-19T00:00:00Z\"\npages: 2\n---\n\n"
            f"## Page 1\n\n{PDF_PAGES[1]}\n\n## Page 2 (OCR)\n\n{PDF_PAGES[2]}\n"),
        "extracted/audio/memo.m4a.md": (
            f"---\nsource: \"{MEMO}\"\nsha256: \"{'0' * 64}\"\nsize: 1000\nextractor: \"whisper\"\n"
            "tool_version: \"fixture\"\nmodel: \"ggml-base.bin\"\nlanguage: \"en\"\n"
            "extracted_at: \"2026-12-19T00:00:00Z\"\nduration: 15.0\n---\n\n"
            + "".join(f"[00:00:{s:02d}] {t}\n" for s, t in MEMO_LINES)),
    }
    for slug, spec in CONTENT.items():
        files[f"wiki/{slug}.md"] = content_page(slug, spec)
    for slug, (raw, group, text) in SUMMARIES.items():
        fed = "".join(f"- [[{s}]]\n" for s, spec in CONTENT.items() if raw in [c[1] for c in spec[3]])
        files[f"wiki/{slug}.md"] = page("source-summary", group, [raw],
                                        f"# {Path(raw).name}\n\n{text}[^1]\n\n## Fed into\n\n{fed}\n{foot(1, raw)}")
    typed = list(CONTENT) + list(SUMMARIES)
    files["wiki/index.md"] = "# Index\n\nGroups: garden, workshop\n\n" + "".join(f"- [[{s}]] — x\n" for s in typed)
    files["wiki/log.md"] = "# Log\n\n## [2026-12-19] edit | fake vault created\n- Created the fixture pages.\n"
    files["wiki/overview.md"] = "# Overview\n\nA fake vault for the app's tests: a lantern workshop and a garden.\n"
    return files


def hostile_vault():
    bad_title = '<script>alert(1)</script> & <img src=x onerror=alert(2)>'
    files = {
        "raw/notes/ok.md": "A plain note.\n",
        "raw/tools/run.exe": b"MZ fake executable",
        "raw/tools/link.lnk": b"L fake shortcut",
        "raw/tools/page.html": "<script>alert(5)</script>\n",
        "wiki/hostile-title.md": page("topic", "hostile", ["raw/notes/ok.md"], (
            f"# {bad_title}\n\n"
            "Raw HTML: <b>bold</b> <iframe src=\"https://example.org\"></iframe> <svg/onload=alert(6)>\n\n"
            "[click me](javascript:alert(3)) [data link](data:text/html,<script>alert(4)</script>) "
            "[safe link](https://example.org)\n\n"
            "![a remote picture](https://example.org/x.png)\n\n"
            "Outside the vault.[^1] A plain note.[^2] An executable.[^3]\n\n"
            "See [[plain-page]].\n\n"
            "[^1]: [x](../raw/../../outside.md)\n[^2]: [ok](../raw/notes/ok.md)\n[^3]: [run](../raw/tools/run.exe)")),
        "wiki/plain-page.md": page("topic", "hostile", ["raw/notes/ok.md"],
                                   "# Plain page\n\nA plain note.[^1] See [[hostile-title]].\n\n[^1]: [ok](../raw/notes/ok.md)"),
        "wiki/index.md": "# Index\n\nGroups: hostile\n\n- [[hostile-title]]\n- [[plain-page]]\n",
    }
    return files


def main():
    vault = FIXTURES / "vault"
    write(vault, fake_vault())
    if bg.main(["--vault", str(vault)]) != 0:  # lints first: the fake vault must be clean
        raise SystemExit("the fake vault doesn't pass lint")
    hostile = FIXTURES / "hostile-vault"
    write(hostile, hostile_vault())
    # Past the lint gate on purpose: the hostile titles must reach graph.json's labels.
    (hostile / "graph").mkdir()
    (hostile / "graph" / "graph.json").write_bytes(bg.build(hostile).encode("utf-8"))
    findings, _ = lw.lint(hostile)
    print(f"hostile vault: {sum(f[0] == 'error' for f in findings)} lint errors, as intended")


if __name__ == "__main__":
    main()
