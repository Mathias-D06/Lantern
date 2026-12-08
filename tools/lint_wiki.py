#!/usr/bin/env python3
"""Lint the Lantern wiki: the mechanical checks from vault/GUIDE.md.

Errors fail (exit 1); warnings only report. Checks and decisions: docs/plans/phase-3.md.

Usage: python tools/lint_wiki.py [--vault DIR] [--uningested]
"""
import argparse
import json
import re
import subprocess
import sys
from datetime import date, datetime
from pathlib import Path
from urllib.parse import unquote

REPO = Path(__file__).resolve().parent.parent
SPECIAL = {"index", "log", "overview"}
TYPES = {"topic", "project", "person", "decision", "source-summary"}
FIELDS = ("type", "created", "updated", "sources", "group")
KEBAB = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
ISO_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")
CODE = re.compile(r"```.*?```|`[^`\n]*`", re.S)
WIKILINK = re.compile(r"\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]")
FOOTNOTE_DEF = re.compile(r"^\[\^([^\]]+)\]:[ \t]*(.*)$", re.M)
FOOTNOTE_REF = re.compile(r"\[\^([^\]]+)\]")  # run after FOOTNOTE_DEF lines are removed
ONE_LINK = re.compile(r"\[[^\]]*\]\(([^)\s]+)\)")
NOT_RELATIVE = re.compile(r"^/|^[A-Za-z]:|\\|://")
FED_INTO = re.compile(r"^## Fed into[ \t]*(?:\n|\Z)(.*?)(?=^## |\Z)", re.M | re.S)


def slugify(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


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
        if scalar(raw["group"]).strip():
            clean["group"] = scalar(raw["group"]).strip()
        else:
            problems.append("group is empty")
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
    """The two names vault/GUIDE.md allows for a raw file's summary (stem form, path form); empty if raw_path names no file."""
    try:
        under_raw = Path(raw_path).relative_to("raw")
        if under_raw.name in ("", ".", ".."):
            return set()
        under_raw = under_raw.with_suffix("")
    except ValueError:
        return set()
    return {"src-" + slugify(under_raw.name), "src-" + slugify(under_raw.as_posix())}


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
            text = entry.read_text(encoding="utf-8").replace("\r\n", "\n")
            raw_fields, body = split_frontmatter(text)
            pages[entry.stem] = {"file": name, "text": text, "raw_fields": raw_fields,
                                 "plain": CODE.sub("", body)}  # frontmatter isn't markdown: paths in it can hold [[ or `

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
        cited = set()
        for label, definition in sorted(definitions):
            link = ONE_LINK.fullmatch(definition)
            if not link:
                error(page["file"], "footnotes", f"[^{label}] must be exactly one link to a raw file")
                continue
            if NOT_RELATIVE.search(unquote(link[1])):
                error(page["file"], "sources", f"[^{label}] must be a relative path like ../raw/…: {link[1]}")
                continue
            target = (wiki / unquote(link[1])).resolve()
            if not target.is_relative_to(raw_root):
                error(page["file"], "sources", f"[^{label}] points outside raw/: {link[1]}")
            elif not target.is_file():
                error(page["file"], "sources", f"[^{label}] cites a missing raw file: {link[1]}")
            else:
                cited.add(target.relative_to(vault.resolve()).as_posix())
        page["cited"] = cited
        if slug in typed and "sources" in page["fm"]:
            listed = set(page["fm"]["sources"])
            for path in sorted(cited - listed):
                error(page["file"], "sources", f"cites {path} but sources: doesn't list it")
            for path in sorted(listed - cited):
                error(page["file"], "sources", f"sources: lists {path} but no footnote cites it")
        page["links"] = [m.strip() for m in WIKILINK.findall(plain)]
        for target in page["links"]:
            if target not in pages:
                error(page["file"], "links", f"[[{target}]] doesn't resolve to a wiki page")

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
        listed = {m.strip() for m in WIKILINK.findall(fed[1])}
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
