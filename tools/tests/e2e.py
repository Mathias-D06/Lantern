#!/usr/bin/env python3
"""Phase 3b end-to-end run on fake data, in a throwaway clone; never the real vault.

    python tools/tests/e2e.py setup DIR   # clone into DIR/lantern, import the fake exports, place media, extract
    (ingest one of each type in DIR/lantern/vault, following vault/GUIDE.md)
    python tools/tests/e2e.py check DIR   # lint, confirm every #page=N and #t=S claim, then build and check the graph
    python tools/tests/e2e.py clean DIR   # delete the clone

Phase 4 added the graph build to the check (docs/plans/phase-3b.md and phase-4.md, End to end).
"""
import json
import os
import re
import shutil
import stat
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
FIXTURES = Path(__file__).resolve().parent / "fixtures"
MEDIA = {"doc.pdf": "docs/doc.pdf", "sign.png": "img/sign.png", "speech.wav": "audio/speech.wav", "talk.mp4": "video/talk.mp4"}
# What "one of each type" means: a raw path pattern per type, each needing a source-summary.
TYPES = {
    "Claude chat": r"^raw/claude/.*\.md$",
    "Notion page": r"^raw/notion/\d{4}/.*-(home|projects)-[0-9a-f]{8}\.md$",
    "Notion database": r"^raw/notion/\d{4}/.*-reading-list-[0-9a-f]{8}\.md$",
    "Gemini day": r"^raw/gemini/.*\.md$",
    "PDF": r"\.pdf$",
    "image": r"\.png$",
    "audio": r"\.wav$",
    "video": r"\.mp4$",
}
STOP = set("about after again their there these those which while would could should being other where".split())
CLAUDE_EXPORT = [{
    "uuid": "c0ffee00-0000-4000-8000-000000000001", "name": "Restoring an old lantern",
    "created_at": "2026-11-18T19:00:00Z", "updated_at": "2026-11-18T19:05:00Z",
    "chat_messages": [
        {"uuid": "m1", "sender": "human", "created_at": "2026-11-18T19:00:00Z",
         "text": "I'm restoring a brass storm lantern from my grandfather. Where do I start?"},
        {"uuid": "m2", "sender": "assistant", "created_at": "2026-11-18T19:01:00Z",
         "text": "Start by removing the burner and soaking the brass in warm soapy water."},
    ]}]


def clone_of(base):
    return Path(base).resolve() / "lantern"


def py(clone, script, *args, env=None):
    cmd = [sys.executable, str(clone / "tools" / script), *map(str, args)]
    print("$", " ".join(Path(c).name if i < 2 else c for i, c in enumerate(cmd)))
    subprocess.run(cmd, check=True, env=env)


def setup(base):
    base = Path(base).resolve()
    clone = clone_of(base)
    if clone.exists():
        raise SystemExit(f"{clone} exists; run clean first")
    base.mkdir(parents=True, exist_ok=True)
    subprocess.run(["git", "clone", "-q", "--no-hardlinks", str(REPO), str(clone)], check=True)
    vault = clone / "vault"
    if any(p.name != ".gitkeep" for p in (vault / "raw").rglob("*") if p.is_file()):
        raise SystemExit("the clone's vault/raw/ isn't empty; this run must start from no real material")
    exports = base / "exports"
    exports.mkdir(exist_ok=True)
    (exports / "claude.json").write_text(json.dumps(CLAUDE_EXPORT), encoding="utf-8")
    py(clone, "import_claude.py", exports / "claude.json", "--vault", vault)
    py(clone, "import_notion.py", FIXTURES / "notion-export.zip", "--vault", vault)
    py(clone, "import_gemini.py", FIXTURES / "gemini-takeout", "--vault", vault)
    for name, rel in MEDIA.items():
        (vault / "raw" / rel).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(FIXTURES / name, vault / "raw" / rel)
    env = dict(os.environ)
    env.setdefault("LANTERN_WHISPER_MODEL", str(Path(os.environ.get("LOCALAPPDATA", "")) / "Lantern/models/ggml-base.bin"))
    py(clone, "extract.py", "--vault", vault, env=env)
    print(f"\nReady: ingest one of each type in {vault}, then run: python tools/tests/e2e.py check {base}")


def footnotes(text):
    """(claim sentence, target) for every footnote definition, the claim being the sentence its label ends."""
    defs = dict(re.findall(r"^\[\^([^\]]+)\]:[ \t]*\[[^\]]*\]\(([^)\s]+)\)", text, re.M))
    body = re.sub(r"^\[\^[^\]]+\]:.*$", "", text, flags=re.M)
    for m in re.finditer(r"([^.!?\n]*[.!?]?)\[\^([^\]]+)\]", body):
        if m[2] in defs:
            yield m[1], defs[m[2]]


def claim_words(sentence):
    return {w for w in re.findall(r"[a-z0-9]+", sentence.lower()) if len(w) >= 5 and w not in STOP}


def section_text(extracted, fragment):
    kind, value = fragment.split("=", 1)
    if kind == "page":
        m = re.search(rf"^## Page {int(value)}\b.*?\n(.*?)(?=^## Page |\Z)", extracted, re.M | re.S)
        return m[1] if m else ""
    lines = re.findall(r"^\[(\d+):(\d\d):(\d\d)\] (.*)$", extracted, re.M)
    hit = [t for h, mi, s, t in lines if int(h) * 3600 + int(mi) * 60 + int(s) == int(float(value))]
    return hit[0] if hit else ""


def check(base):
    vault = clone_of(base) / "vault"
    failures = []
    lint = subprocess.run([sys.executable, str(vault.parent / "tools" / "lint_wiki.py"), "--vault", str(vault)],
                          capture_output=True, text=True)
    print(lint.stdout.strip().splitlines()[-1])
    if lint.returncode:
        failures.append("lint reports errors:\n" + lint.stdout)

    summarised, checked = set(), 0
    for page in sorted((vault / "wiki").glob("*.md")):
        text = page.read_text(encoding="utf-8")
        m = re.search(r"^type: source-summary$.*?^sources: (\[[^\n]*\])$", text, re.M | re.S)
        if m:
            summarised.update(json.loads(m[1]))
        for sentence, target in footnotes(text):
            path, _, fragment = target.partition("#")
            if not fragment:
                continue
            raw = Path(path.replace("%20", " ")).as_posix().split("raw/", 1)[1]
            extracted = (vault / "extracted" / f"{raw}.md").read_text(encoding="utf-8")
            section = section_text(extracted, fragment).lower()
            words = claim_words(sentence)
            found = {w for w in words if w in section}
            checked += 1
            # OCR and Whisper are fuzzy: half the claim's distinctive words, and at least one, must be there.
            if not words or len(found) * 2 < len(words):
                failures.append(f"{page.name}: '{sentence.strip()}' -> raw/{raw}#{fragment}: "
                                f"found {sorted(found)} of {sorted(words)} in {section[:120]!r}")
    print(f"Located claims checked: {checked}")
    for kind, pattern in TYPES.items():
        if not any(re.search(pattern, s) for s in summarised):
            failures.append(f"no source-summary for a {kind}")
    if checked == 0:
        failures.append("no #page= or #t= citations to check")

    # Phase 4: the graph builds, is byte-identical when rebuilt, passes --check, and holds every typed page.
    graph_py = [sys.executable, str(vault.parent / "tools" / "build_graph.py"), "--vault", str(vault)]
    graph_file = vault / "graph" / "graph.json"
    builds = []
    for _ in range(2):
        run = subprocess.run(graph_py, capture_output=True, text=True)
        builds.append(graph_file.read_bytes() if run.returncode == 0 and graph_file.is_file() else None)
        if run.returncode:
            failures.append("build_graph.py failed:\n" + run.stdout + run.stderr)
            break
    if builds[0] is not None:
        print(run.stdout.strip())
        if len(builds) == 2 and builds[0] != builds[1]:
            failures.append("graph.json differs between two builds")
        if subprocess.run(graph_py + ["--check"], capture_output=True).returncode:
            failures.append("build_graph.py --check fails right after a build")
        typed = {p.stem for p in (vault / "wiki").glob("*.md") if p.stem not in ("index", "log", "overview")}
        nodes = {n["id"] for n in json.loads(builds[0])["nodes"]}
        if nodes != typed:
            failures.append(f"graph nodes {sorted(nodes ^ typed)} don't match the typed pages")
    for f in failures:
        print("FAIL", f)
    print("End to end: " + ("FAILED" if failures else "passed"))
    return 1 if failures else 0


def clean(base):
    def unlock(func, path, _):  # git marks its object files read-only on Windows
        os.chmod(path, stat.S_IWRITE)
        func(path)
    shutil.rmtree(Path(base).resolve(), onexc=unlock) if sys.version_info >= (3, 12) else \
        shutil.rmtree(Path(base).resolve(), onerror=unlock)
    print(f"Deleted {base}")


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] not in ("setup", "check", "clean"):
        raise SystemExit(__doc__)
    sys.exit({"setup": setup, "check": check, "clean": clean}[sys.argv[1]](sys.argv[2]) or 0)
