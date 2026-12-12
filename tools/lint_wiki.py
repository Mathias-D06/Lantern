#!/usr/bin/env python3
"""Lint the Lantern wiki: the mechanical checks from vault/GUIDE.md.

Errors fail (exit 1); warnings only report. Checks and decisions: docs/plans/phase-3.md.

Usage: python tools/lint_wiki.py [--vault DIR] [--uningested]
"""
import argparse
import hashlib
import html
import json
import re
import subprocess
import sys
from datetime import date, datetime
from pathlib import Path
from urllib.parse import unquote

from importer_core import AUDIO_TYPES, IMAGE_TYPES, PDF_TYPES, VIDEO_TYPES, read_header

REPO = Path(__file__).resolve().parent.parent
SEGMENT = re.compile(r"^\[(\d{2,}):(\d{2}):(\d{2})\] ", re.M)
SPECIAL = {"index", "log", "overview"}
TYPES = {"topic", "project", "person", "decision", "source-summary"}
FIELDS = ("type", "created", "updated", "sources", "group")
KEBAB = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
ISO_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")
FENCE_OPEN = re.compile(r"^ {0,3}(`{3,}|~{3,})(.*)$")
FENCE_CLOSE = re.compile(r"^ {0,3}(`{3,}|~{3,})[ \t]*$")
BLANK_LINE = re.compile(r"\n[ \t]*\n")
TITLE = re.compile(r"^# +(.+?)(?:[ \t]+#+)?[ \t]*$", re.M)  # closing #s need a space before them: "# C#" stays "C#"
# Tags (attributes may hold quoted < or >, and / may separate them), comments, <!…> declarations and <?…?>.
# Autolinks (<https:…>, <a@b>) don't match: a tag name is followed only by space, /, or >.
HTML_TAG = re.compile(r"</?[A-Za-z][A-Za-z0-9-]*(?:[\s/](?:[^<>\"']|\"[^\"]*\"|'[^']*')*)?>"
                      r"|<!--.*?-->|<!\[CDATA\[.*?\]\]>|<![A-Za-z][^>]*>|<\?.*?\?>", re.S)
LINK_TARGETS = [
    re.compile(r"\]\(\s*(<[^>\n]*>|[^)\s]+)"),                             # [text](target), [text](<target>)
    re.compile(r"^ {0,3}\[[^\]]+\]:[ \t]*(?:\n[ \t]*)?(<[^>\n]*>|\S+)", re.M),  # [ref]: target, maybe on the next line
    re.compile(r"<([A-Za-z][A-Za-z0-9+.-]*:[^<>\s]*)>"),                   # <scheme:…> autolinks
]
ESCAPED = re.compile(r"\\([!-/:-@\[-`{-~])")  # a backslash before ASCII punctuation, as in CommonMark
SCHEME = re.compile(r"^([A-Za-z][A-Za-z0-9+.-]*):")  # its characters exclude / ? #, so a match comes before them
SAFE_SCHEMES = {"http", "https", "mailto"}
RESERVED = {"con", "prn", "aux", "nul", "guide"} | {f"{d}{n}" for d in ("com", "lpt") for n in range(1, 10)}
WIKILINK = re.compile(r"\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]")
FOOTNOTE_DEF = re.compile(r"^\[\^([^\]]+)\]:[ \t]*(.*)$", re.M)
FOOTNOTE_REF = re.compile(r"\[\^([^\]]+)\]")  # run after FOOTNOTE_DEF lines are removed
ONE_LINK = re.compile(r"\[[^\]]*\]\(([^)\s]+)\)")
NOT_RELATIVE = re.compile(r"^/|^[A-Za-z]:|\\|://")
FED_INTO = re.compile(r"^## Fed into[ \t]*(?:\n|\Z)(.*?)(?=^## |\Z)", re.M | re.S)


def slugify(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


# The page parser shared with tools/build_graph.py (docs/plans/phase-4.md), so lint and the graph read pages alike.

def read_page(path):
    """A page's text with \\n line ends, or None if it isn't valid UTF-8. A leading BOM is dropped."""
    try:
        return path.read_bytes().decode("utf-8-sig").replace("\r\n", "\n")
    except UnicodeDecodeError:
        return None


def strip_fences(body):
    """Blank out fenced code blocks, following CommonMark; line count is kept."""
    out, fence = [], None
    for line in body.split("\n"):
        if fence:
            m = FENCE_CLOSE.match(line)
            if m and m[1][0] == fence[0] and len(m[1]) >= len(fence):
                fence = None
            out.append("")
            continue
        m = FENCE_OPEN.match(line)
        if m and not (m[1][0] == "`" and "`" in m[2]):  # ```foo``` on its own line is inline code
            fence = m[1]
            out.append("")
            continue
        out.append(line)
    return "\n".join(out)


def strip_inline(paragraph):
    """Replace inline code with a space: a run of N backticks closes only at the next run of exactly N.

    A run after an odd number of backslashes can't open a span (it's an escaped backtick); unmatched runs stay.
    shortcut: backticks inside HTML tags or link targets still open spans; the viewer escapes everything anyway (audit S05).
    """
    runs = []  # (opener start, opener size, closer size, end)
    for m in re.finditer(r"`+", paragraph):
        before = paragraph[:m.start()]
        escaped = (len(before) - len(before.rstrip("\\"))) % 2  # its first backtick is escaped
        # As an opener the escaped backtick is text; as a closer the whole run counts (escapes don't work in code).
        runs.append((m.start() + escaped, len(m[0]) - escaped, len(m[0]), m.end()))
    out, pos, k = [], 0, 0
    while k < len(runs):
        start, size = runs[k][:2]
        close = next((j for j in range(k + 1, len(runs)) if runs[j][2] == size), None) if size else None
        if close is None:
            k += 1
            continue
        out.append(paragraph[pos:start] + " ")  # a space, so "a`x`b" can't join into "ab"
        pos, k = runs[close][3], close + 1
    return "".join(out) + paragraph[pos:]


def strip_code(body):
    """The page body without fenced blocks or inline code (inline code never spans a blank line)."""
    text = strip_fences(body)
    parts = BLANK_LINE.split(text)
    seps = BLANK_LINE.findall(text)
    return "".join(strip_inline(p) + (seps[i] if i < len(seps) else "") for i, p in enumerate(parts))


def page_title(body, slug):
    m = TITLE.search(strip_fences(body))
    return m[1] if m else slug


def resolve(target, slugs):
    """(slug, exact) for a [[link]]'s target, or None: the exact slug first, then its slug form (docs, K7)."""
    target = target.strip()
    if target in slugs:
        return target, True
    form = slugify(target)
    return (form, False) if form in slugs else None


def unsafe_links(plain):
    """Link targets whose scheme isn't http, https or mailto, outside code and footnote definitions."""
    text = FOOTNOTE_DEF.sub("", plain)
    found = []
    for pattern in LINK_TARGETS:
        for m in pattern.finditer(text):
            target = re.sub(r"[\x00-\x20\x7f\s]", "", html.unescape(ESCAPED.sub(r"\1", m[1].strip("<>"))))
            scheme = SCHEME.match(target)
            if scheme and scheme[1].lower() not in SAFE_SCHEMES:
                found.append(m[1])
    return found


def split_frontmatter(text):
    """Return ({key: raw value} or None, body)."""
    lines = text.split("\n")
    if not lines or lines[0].strip() != "---":
        return None, text
    fields = {}
    for i, line in enumerate(lines[1:], 1):
        if line.strip() == "---":
            return fields, "\n".join(lines[i + 1:])
        key, sep, value = line.partition(":")
        if sep:
            fields[key.strip()] = value.strip()
    return None, text


def scalar(value):
    if value.startswith('"'):
        try:
            return json.loads(value)
        except json.JSONDecodeError:
            return value
    return value


def check_frontmatter(raw):
    """Validate the five fields; return (clean values, problems)."""
    if raw is None:
        return {}, ["no frontmatter"]
    clean, problems = {}, []
    for field in FIELDS:
        if field not in raw:
            problems.append(f"missing {field}")
    if "type" in raw:
        if scalar(raw["type"]) in TYPES:
            clean["type"] = scalar(raw["type"])
        else:
            problems.append(f"unknown type {raw['type']!r}")
    for field in ("created", "updated"):
        if field in raw:
            value = scalar(raw[field])
            try:
                if not ISO_DATE.fullmatch(value):
                    raise ValueError
                clean[field] = date.fromisoformat(value)
            except ValueError:
                problems.append(f"{field} is not a YYYY-MM-DD date: {raw[field]!r}")
    if "created" in clean and "updated" in clean and clean["updated"] < clean["created"]:
        problems.append("updated is before created")
    if "sources" in raw:
        try:
            sources = json.loads(raw["sources"])
            if not isinstance(sources, list) or not sources or not all(isinstance(s, str) and s for s in sources):
                raise ValueError
            clean["sources"] = sources
            for path in sorted({s for s in sources if sources.count(s) > 1}):
                problems.append(f"sources: lists {path} twice")
        except ValueError:
            problems.append("sources must be a one-line list of at least one double-quoted path")
    if "group" in raw:
        group = scalar(raw["group"]).strip()
        if not group:
            problems.append("group is empty")
        elif not KEBAB.fullmatch(group):  # groups become labels in the viewer: no markup, no spaces
            problems.append(f"group must be lowercase kebab-case: {raw['group']!r}")
        else:
            clean["group"] = group
    return clean, problems


def visible_files(vault, folder):
    """Vault-relative paths of the files in folder, dotfiles and dot-folders excluded."""
    root = vault / folder
    if not root.is_dir():
        return []
    return sorted(
        p.relative_to(vault).as_posix()
        for p in root.rglob("*")
        if p.is_file() and not any(part.startswith(".") for part in p.relative_to(root).parts)
    )


def summary_names(raw_path):
    """The names vault/GUIDE.md allows for a raw file's summary; empty if raw_path names no file."""
    try:
        under_raw = Path(raw_path).relative_to("raw")
        if under_raw.name in ("", ".", ".."):
            return set()
    except ValueError:
        return set()
    # Stem form, path form, and the same two with the extension for x.pdf beside x.md.
    stem = under_raw.with_suffix("")
    return {"src-" + slugify(p) for p in (stem.name, stem.as_posix(), under_raw.name, under_raw.as_posix())}


def kind_of(raw_path):
    ext = Path(raw_path).suffix.lower().lstrip(".")
    if ext in PDF_TYPES:
        return "pdf"
    if ext in IMAGE_TYPES:
        return "image"
    return "timed" if ext in AUDIO_TYPES | VIDEO_TYPES else None


def git_ignored(raw_path):
    """Audio, video and raw/large/ stay out of git (.gitignore), so other clones don't have them."""
    return kind_of(raw_path) == "timed" or raw_path.startswith("raw/large/")


def file_sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def read_extracted(vault, raw_path):
    """{header, starts} from vault/extracted/<path>.md, or None. starts: the transcript's segment seconds."""
    path = vault / "extracted" / f"{raw_path[len('raw/'):]}.md"
    if not path.is_file():
        return None
    header = read_header(path) or {}
    starts = {int(h) * 3600 + int(m) * 60 + int(s) for h, m, s in SEGMENT.findall(path.read_text(encoding="utf-8"))}
    return {"header": header, "starts": starts}


def locator_problems(raw_path, fragment, extracted, summary):
    """[(level, detail)] for one citation's #page=N or #t=S."""
    kind = kind_of(raw_path)
    if kind in (None, "image"):
        if fragment:
            return [("error", f"a locator on a file without pages or times: #{fragment}")]
        if kind is None:
            return []
    if extracted is None:
        return [("error", f"{raw_path} has no extracted file; run python tools/extract.py")]
    if kind == "image":
        return []
    want, number = ("page", r"\d+") if kind == "pdf" else ("t", r"\d+(?:\.\d+)?")
    if not fragment:
        # Gate 1 (2026-12-08): a summary may cite the whole file; content pages always point at a page or time.
        return [] if summary else [("error", f"cites {raw_path} without #{want}=…")]
    m = re.fullmatch(rf"{want}=({number})", fragment)
    if not m:
        return [("error", f"locator must be #{want}={'N' if kind == 'pdf' else 'S'}: #{fragment}")]
    header = extracted["header"]
    if kind == "pdf":
        pages = header.get("pages")
        if not isinstance(pages, int) or not 1 <= int(m[1]) <= pages:
            return [("error", f"page {m[1]} doesn't exist in {raw_path} ({pages} pages)")]
        return []
    seconds, duration = float(m[1]), header.get("duration")
    if not isinstance(duration, (int, float)) or seconds > duration:
        return [("error", f"#t={m[1]} is outside {raw_path} ({duration} s)")]
    if int(seconds) not in extracted["starts"]:
        return [("warning", f"#t={m[1]} doesn't start a transcript segment of {raw_path}")]
    return []


def lint(vault):
    """Return (findings, uningested raw paths). A finding is (level, page, check, detail)."""
    wiki = vault / "wiki"
    findings = []

    def error(page, check, detail):
        findings.append(("error", page, check, detail))

    def warning(page, check, detail):
        findings.append(("warning", page, check, detail))

    pages = {}
    for entry in sorted(wiki.iterdir()):
        name = entry.name
        if entry.is_dir():
            error(name, "layout", "subfolders aren't allowed in wiki/")
        elif entry.suffix != ".md":
            error(name, "layout", "only .md files belong in wiki/")
        else:
            if not KEBAB.fullmatch(entry.stem):
                error(name, "layout", "filename must be lowercase kebab-case")
            if entry.stem.lower() in RESERVED:
                error(name, "layout", "a Windows device name or 'guide' can't be a slug")
            text = read_page(entry)
            if text is None:
                error(name, "layout", "not valid UTF-8")
                continue
            raw_fields, body = split_frontmatter(text)
            pages[entry.stem] = {"file": name, "text": text, "raw_fields": raw_fields,
                                 "plain": strip_code(body)}  # frontmatter isn't markdown: paths in it can hold [[ or `

    typed = {slug: p for slug, p in pages.items() if slug not in SPECIAL}
    for slug, page in typed.items():
        page["fm"], problems = check_frontmatter(page["raw_fields"])
        for problem in problems:
            error(page["file"], "frontmatter", problem)

    raw_root = (vault / "raw").resolve()
    for slug, page in pages.items():
        plain = page["plain"]
        definitions = [(m[1], m[2].strip()) for m in FOOTNOTE_DEF.finditer(plain)]
        defs = dict(definitions)
        refs = set(FOOTNOTE_REF.findall(FOOTNOTE_DEF.sub("", plain)))
        for label in sorted({l for l, _ in definitions if [d for d, _ in definitions].count(l) > 1}):
            error(page["file"], "footnotes", f"[^{label}] is defined more than once")
        for label in sorted(refs - defs.keys()):
            error(page["file"], "footnotes", f"[^{label}] has no definition")
        for label in sorted(defs.keys() - refs):
            error(page["file"], "footnotes", f"[^{label}] is defined but never referenced")
        cited, locators = set(), []
        page["locators"] = locators
        for label, definition in sorted(definitions):
            link = ONE_LINK.fullmatch(definition)
            if not link:
                error(page["file"], "footnotes", f"[^{label}] must be exactly one link to a raw file")
                continue
            href, _, fragment = link[1].partition("#")  # split first: %23 is a # in a file name
            href, fragment = unquote(href), unquote(fragment)
            if NOT_RELATIVE.search(href):
                error(page["file"], "sources", f"[^{label}] must be a relative path like ../raw/…: {link[1]}")
                continue
            target = (wiki / href).resolve()
            if not target.is_relative_to(raw_root):
                error(page["file"], "sources", f"[^{label}] points outside raw/: {link[1]}")
                continue
            rel = target.relative_to(vault.resolve()).as_posix()
            if not target.is_file():
                if not git_ignored(rel):
                    error(page["file"], "sources", f"[^{label}] cites a missing raw file: {link[1]}")
                    continue
                # Another clone never has git-ignored audio and video; its committed extracted file still is.
                warning(page["file"], "media", f"[^{label}] cites {rel}, which is git-ignored and missing from disk")
            cited.add(rel)
            locators.append((label, rel, fragment))
        page["cited"] = cited
        if slug in typed and "sources" in page["fm"]:
            listed = set(page["fm"]["sources"])
            for path in sorted(cited - listed):
                error(page["file"], "sources", f"cites {path} but sources: doesn't list it")
            for path in sorted(listed - cited):
                error(page["file"], "sources", f"sources: lists {path} but no footnote cites it")
        page["links"] = []
        for target in WIKILINK.findall(plain):
            found = resolve(target, pages)
            if found is None:
                error(page["file"], "links", f"[[{target.strip()}]] doesn't resolve to a wiki page")
                continue
            if not found[1]:
                warning(page["file"], "links", f"[[{target.strip()}]] resolves by its slug form; write [[{found[0]}]]")
            page["links"].append(found[0])
        for tag in sorted(set(HTML_TAG.findall(plain))):
            error(page["file"], "html", f"raw HTML isn't allowed: {' '.join(tag.split())[:60]} (write &lt; or put it in code)")
        for target in sorted(set(unsafe_links(plain))):
            error(page["file"], "links", f"only http, https and mailto links are allowed: {target[:60]}")

    # Lowercased: on Windows and in Obsidian, raw/Naps.md and [[naps]] are the same name.
    other_stems = {Path(p).stem.lower() for p in visible_files(vault, "raw") + visible_files(vault, "outputs")}
    for slug in sorted(pages.keys() & other_stems):
        error(pages[slug]["file"], "slug", "matches the name of a file in raw/ or outputs/")

    if "index" not in pages:
        error("index.md", "index", "index.md is missing")
    else:
        indexed = set(pages["index"]["links"])
        for slug in sorted(typed.keys() - indexed):
            error(typed[slug]["file"], "index", "not listed in index.md")
        groups_line = re.search(r"^Groups:[ \t]*(.*)$", pages["index"]["text"], re.M)
        declared = set()
        if groups_line and groups_line[1].strip() not in ("", "(none yet)"):
            declared = {g.strip() for g in groups_line[1].split(",") if g.strip()}
        in_use = {p["fm"]["group"] for p in typed.values() if "group" in p["fm"]}
        if not groups_line:
            error("index.md", "index", "no Groups: line")
        elif declared != in_use:
            error("index.md", "index", f"Groups: lists {sorted(declared)} but pages use {sorted(in_use)}")

    summaries = {slug: p for slug, p in typed.items() if p["fm"].get("type") == "source-summary"}
    content = {slug: p for slug, p in typed.items() if slug not in summaries}

    extracted = {}
    for slug, page in pages.items():
        for label, rel, fragment in page["locators"]:
            if rel not in extracted:
                extracted[rel] = read_extracted(vault, rel)
            for level, detail in locator_problems(rel, fragment, extracted[rel], slug in summaries):
                findings.append((level, page["file"], "locator", f"[^{label}] {detail}"))
    for path in visible_files(vault, "raw"):
        if kind_of(path) in ("pdf", "image", "timed"):
            ex = extracted.get(path) or read_extracted(vault, path)
            if ex is None:
                warning(path, "extracted", "no extracted text yet; run python tools/extract.py")
            # shortcut: every media file is hashed on every run; cache by size and mtime if lint gets slow.
            elif ex["header"].get("sha256") != file_sha256(vault / path):
                warning(path, "extracted", "changed since it was extracted; run python tools/extract.py")
    summarised = {}
    for slug, page in summaries.items():
        sources = page["fm"].get("sources", [])
        if len(sources) != 1:
            error(page["file"], "summary", "a source-summary lists exactly one raw file")
            continue
        raw = sources[0]
        summarised.setdefault(raw, []).append(slug)
        names = summary_names(raw) if raw.startswith("raw/") else set()
        if slug not in names:
            error(page["file"], "summary", f"name should be one of {sorted(names)}" if names else "name should be src-<raw file name>")
        fed = FED_INTO.search(page["plain"])
        if not fed:
            error(page["file"], "summary", "no ## Fed into section")
            continue
        listed = {found[0] for found in (resolve(m, pages) for m in WIKILINK.findall(fed[1])) if found}
        citing = {s for s, p in content.items() if raw in p["fm"].get("sources", [])}
        for missing in sorted(citing - listed):
            error(page["file"], "summary", f"## Fed into is missing [[{missing}]], which cites {raw}")
        for extra in sorted(listed - citing):
            error(page["file"], "summary", f"## Fed into lists [[{extra}]], which doesn't cite {raw}")
    for raw, slugs in sorted(summarised.items()):
        if len(slugs) > 1:
            for slug in slugs:
                error(summaries[slug]["file"], "summary", f"{raw} has more than one summary: {', '.join(sorted(slugs))}")

    uningested = [p for p in visible_files(vault, "raw") if p not in summarised]
    for path in uningested:
        warning(path, "uningested", "no source-summary lists this raw file")

    for slug, page in content.items():
        if not any(slug in other["links"] for other_slug, other in content.items() if other_slug != slug):
            warning(page["file"], "orphan", "no other content page links here")

    return findings, uningested


def first_commit_date(vault, path):
    try:
        out = subprocess.run(["git", "log", "--diff-filter=A", "--format=%as", "--", path],
                             cwd=vault, capture_output=True, text=True, check=True).stdout.split()
        return date.fromisoformat(out[-1]) if out else None
    except (OSError, subprocess.CalledProcessError, ValueError):
        return None


def oldest_first(vault, paths):
    def key(path):
        named = re.search(r"\d{4}-\d{2}-\d{2}", Path(path).name)
        when = None
        if named:
            try:
                when = date.fromisoformat(named[0])
            except ValueError:
                pass
        when = when or first_commit_date(vault, path) or datetime.fromtimestamp((vault / path).stat().st_mtime).date()
        # Natural order without the extension: a base file, then its -2, -3 … -10 continuations.
        parts = re.split(r"(\d+)", Path(path).with_suffix("").as_posix())
        return when, [int(p) if p.isdigit() else p for p in parts]
    return sorted(paths, key=key)


def main(argv=None):
    parser = argparse.ArgumentParser(description="Lint the Lantern wiki.")
    parser.add_argument("--vault", type=Path, default=REPO / "vault", help="vault folder (default: the repo's vault/)")
    parser.add_argument("--uningested", action="store_true", help="list un-ingested raw files, oldest first, and exit")
    args = parser.parse_args(argv)
    if not (args.vault / "wiki").is_dir():
        print(f"error: {args.vault / 'wiki'} is not a folder", file=sys.stderr)
        return 1

    findings, uningested = lint(args.vault)
    if args.uningested:
        for path in oldest_first(args.vault, uningested):
            print(path)
        return 0
    findings.sort(key=lambda f: (f[0] != "error", f[1], f[2], f[3]))
    for level, page, check, detail in findings:
        print(f"{level:<7} {page}: {check}: {detail}")
    errors = sum(f[0] == "error" for f in findings)
    print(f"Lint: {errors} errors, {len(findings) - errors} warnings")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
