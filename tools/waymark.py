#!/usr/bin/env python3
"""Waymark: check that a workspace's folders still match their own description.

Single file, Python 3.9+ standard library only. Run from anywhere:
    python waymark.py check [WORKSPACE]
On Windows, if `python` opens the Microsoft Store, use `py -3` or `python3`.
"""
from __future__ import annotations

import argparse
import fnmatch
import io
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tarfile
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path
from urllib.parse import quote, unquote

VERSION = "0.2.1"

LOG_KINDS = ("step", "gate", "handoff", "decision", "edit", "migrate")
LOG_HEADING = re.compile(r"^## (\d{4}-\d{2}-\d{2}) (" + "|".join(LOG_KINDS) + r") \| (\S.*)$")
DATE = re.compile(r"\d{4}-\d{2}-\d{2}")
FENCE = re.compile(r"^\s*(```|~~~)")
BUILT_IN_AREAS = ("handoffs/", "tools/")
FORMS = ("pipeline", "pool", "shelf")


# ---------------------------------------------------------------- findings

@dataclass(frozen=True)
class Finding:
    level: str   # "error" | "warning"
    path: str    # workspace-relative POSIX path
    code: str
    detail: str

    def line(self) -> str:
        return f"{self.level:<7} {self.path}: {self.code}: {self.detail}"


def error(path, code, detail):
    return Finding("error", str(path), code, detail)


def warning(path, code, detail):
    return Finding("warning", str(path), code, detail)


# ---------------------------------------------------------------- reading

def read_text(path: Path) -> str:
    """UTF-8 with or without BOM, any line ending, returned with \\n only."""
    text = path.read_bytes().decode("utf-8-sig")
    return text.replace("\r\n", "\n").replace("\r", "\n")


def sections(text: str) -> dict:
    """`## Heading` → body text. Headings inside code fences don't count; first one wins."""
    out, name, buf, fenced = {}, None, [], False
    for line in text.split("\n"):
        if FENCE.match(line):
            fenced = not fenced
        if not fenced and line.startswith("## "):
            if name is not None and name not in out:
                out[name] = "\n".join(buf)
            name, buf = line[3:].strip(), []
        elif name is not None:
            buf.append(line)
    if name is not None and name not in out:
        out[name] = "\n".join(buf)
    return out


def table_rows(body: str) -> list:
    """Cells of each markdown table row, skipping the header and its separator."""
    rows = []
    for line in body.split("\n"):
        s = line.strip()
        if not (s.startswith("|") and s.endswith("|")):
            continue
        cells = [c.strip() for c in s[1:-1].split("|")]
        if all(re.fullmatch(r":?-{3,}:?", c) for c in cells):
            continue
        rows.append(cells)
    return rows[1:] if rows else rows  # first row is the header


def unquote_path(cell: str) -> str:
    m = re.fullmatch(r"`([^`]+)`", cell.strip())
    return m.group(1) if m else ""


# ---------------------------------------------------------------- AGENTS.md

@dataclass
class MapRow:
    path: str          # normalised: "" for root, else "a/b/" (always trailing slash)
    form: str          # pipeline | pool | shelf | -
    holds: str
    delegate: bool
    instanced: bool = False
    readonly: bool = False


@dataclass
class Agents:
    title: str = ""
    now: dict = field(default_factory=dict)   # key → list of values (keys may repeat)
    map: list = field(default_factory=list)   # MapRow
    has_now: bool = False
    has_map: bool = False
    problems: list = field(default_factory=list)  # (code, detail)


def normalise_map_path(raw: str):
    """Return (path, instanced) or (None, False) if the path is not usable."""
    p = raw.strip().replace("\\", "/")
    if not p:
        return None, False
    instanced = p.endswith("*/") or p.endswith("*")
    p = p[:-2] if p.endswith("*/") else p.rstrip("*")
    if p in ("./", ".", ""):
        return "", instanced
    if p.startswith("/") or re.match(r"^[A-Za-z]:", p) or ".." in p.split("/"):
        return None, False
    p = p[2:] if p.startswith("./") else p
    return p.rstrip("/") + "/", instanced


def parse_now(body: str) -> dict:
    now = {}
    for line in body.split("\n"):
        m = re.match(r"^\s*-\s+([a-z_]+):\s*(.*?)\s*$", line)
        if m:
            now.setdefault(m.group(1), []).append(m.group(2))
    return now


def parse_agents(text: str) -> Agents:
    a = Agents()
    m = re.search(r"^# (.+)$", text, re.M)
    a.title = m.group(1).strip() if m else ""
    secs = sections(text)
    a.has_now, a.has_map = "Now" in secs, "Map" in secs
    if a.has_now:
        a.now = parse_now(secs["Now"])
    if a.has_map:
        for cells in table_rows(secs["Map"]):
            if len(cells) < 4:
                a.problems.append(("E101", f"Map row needs 4 cells (Path, Form, Holds, Delegate): {cells}"))
                continue
            path, instanced = normalise_map_path(unquote_path(cells[0]))
            if path is None:
                a.problems.append(("E101", f"Map path must be a backticked relative path: {cells[0]}"))
                continue
            form = cells[1].strip().lower()
            if form not in FORMS + ("-",):
                a.problems.append(("E101", f"Map row {cells[0]}: unknown form '{cells[1]}'"))
                continue
            holds = cells[2]
            a.map.append(MapRow(path, form, holds, cells[3].strip().lower() != "no", instanced,
                                holds.lower().startswith("readonly")))
    return a


# ---------------------------------------------------------------- GUIDE.md

def parse_frontmatter(text: str):
    """Return (fields, body, problem). Values are one line; JSON if they start with [ or {."""
    lines = text.split("\n")
    if not lines or lines[0].strip() != "---":
        return {}, text, "no frontmatter (first line must be ---)"
    try:
        end = next(i for i in range(1, len(lines)) if lines[i].strip() == "---")
    except StopIteration:
        return {}, text, "frontmatter is not closed with ---"
    fields = {}
    for n, line in enumerate(lines[1:end], start=2):
        if not line.strip():
            continue
        m = re.match(r"^([A-Za-z_][A-Za-z0-9_]*):\s*(.*?)\s*$", line)
        if not m:
            return {}, text, f"line {n}: expected 'key: value'"
        key, value = m.groups()
        if value[:1] in "[{":
            try:
                value = json.loads(value)
            except json.JSONDecodeError as e:
                return {}, text, f"line {n}: {key} is not valid JSON ({e.msg})"
        elif len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        fields[key] = value
    return fields, "\n".join(lines[end + 1:]), None


def parse_stages(body: str):
    """`## Stages` table → (stages, problem). Each stage: name, produces (list), gate."""
    secs = sections(body)
    if "Stages" not in secs:
        return [], "no '## Stages' table"
    stages = []
    for cells in table_rows(secs["Stages"]):
        if len(cells) < 3:
            return [], f"Stages row needs 3 cells (Stage, Produces, Gate): {cells}"
        name = cells[0].strip("` ")
        produces = [p.strip().strip("`") for p in cells[1].split(",") if p.strip().strip("`")]
        stages.append({"name": name, "produces": produces, "gate": cells[2].strip("` ") or None})
    if not stages:
        return [], "the '## Stages' table has no rows"
    return stages, None


# ---------------------------------------------------------------- LOG.md

@dataclass(frozen=True)
class LogEntry:
    date: str
    kind: str
    summary: str
    lineno: int


def parse_log(text: str, strict: bool = True):
    """Return (entries, bad) where bad is [(lineno, heading)].

    strict: the root LOG.md format. Non-strict (a pool's own log, e.g. Lantern's wiki/log.md):
    any `## ` heading with a date counts, kind = the first word after the date.
    """
    entries, bad, fenced = [], [], False
    for n, line in enumerate(text.split("\n"), start=1):
        if FENCE.match(line):
            fenced = not fenced
        if fenced or not line.startswith("## "):
            continue
        m = LOG_HEADING.match(line)
        if m:
            entries.append(LogEntry(m.group(1), m.group(2), m.group(3), n))
        elif not strict and DATE.search(line):
            d = DATE.search(line)
            rest = line[d.end():].lstrip("] ").split(" ", 1)
            summary = rest[1].lstrip("| ").strip() if len(rest) > 1 else ""
            entries.append(LogEntry(d.group(0), rest[0], summary, n))
        else:
            bad.append((n, line))
    return entries, bad


# ---------------------------------------------------------------- workspace

class Workspace:
    """Everything the checks need, parsed once. Parse problems become findings, never crashes."""

    def __init__(self, root: Path):
        self.root = root
        self.findings: list = []
        self.agents = None
        self.log: list = []
        self.guides: dict = {}  # map path → (fields, body)
        self._load()

    def rel(self, p: Path) -> str:
        return p.relative_to(self.root).as_posix()

    def _load(self):
        agents_file = self.root / "AGENTS.md"
        if not agents_file.is_file():
            self.findings.append(error("AGENTS.md", "E101", "missing: every workspace needs a root AGENTS.md"))
            return
        self.agents = parse_agents(read_text(agents_file))
        for section, ok in (("## Now", self.agents.has_now), ("## Map", self.agents.has_map)):
            if not ok:
                self.findings.append(error("AGENTS.md", "E101", f"missing section '{section}'"))
        for code, detail in self.agents.problems:
            self.findings.append(error("AGENTS.md", code, detail))

        log_file = self.root / "LOG.md"
        if log_file.is_file():
            self.log, bad = parse_log(read_text(log_file))
            for n, heading in bad:
                self.findings.append(error(f"LOG.md:{n}", "E106",
                                           f"heading must be '## YYYY-MM-DD <{'|'.join(LOG_KINDS)}> | <summary>': {heading}"))

        for row in self.agents.map:
            if row.form == "-":
                continue
            guide = self.root / row.path / "GUIDE.md"
            if not guide.is_file():
                continue  # E201 is a structure check
            fields, body, problem = parse_frontmatter(read_text(guide))
            if problem:
                self.findings.append(error(self.rel(guide), "E205", problem))
                continue
            self.guides[row.path] = (fields, body)


# ---------------------------------------------------------------- checks
# Each check takes a Workspace and returns findings. Later tasks append to CHECKS.

CHECKS: list = []


# ---- structure checks (T2)

STAGE_NAME = re.compile(r"^\d\d-[a-z0-9]+(-[a-z0-9]+)*$")
ROOT_PIPELINE_FILES = frozenset({
    "AGENTS.md", "CLAUDE.md", "GEMINI.md", "LOG.md",
    "README.md", "LICENSE", "CHANGELOG.md", ".gitignore", ".gitattributes",
})
BUILT_IN_NAMES = frozenset(p.rstrip("/") for p in BUILT_IN_AREAS)


def _has_git(root: Path) -> bool:
    return (root / ".git").exists()


def _git_ignored(root: Path, rel_paths: list) -> set:
    """Return workspace-relative POSIX paths (without trailing slash) ignored by git."""
    if not rel_paths or not _has_git(root):
        return set()
    payload = ("\0".join(rel_paths) + "\0").encode("utf-8")
    try:
        proc = subprocess.run(
            ["git", "-C", str(root), "check-ignore", "--stdin", "-z"],
            input=payload,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            check=False,
        )
    except OSError:
        return set()
    if proc.returncode not in (0, 1):
        return set()
    out = proc.stdout.decode("utf-8", errors="replace")
    return {p.rstrip("/") for p in out.split("\0") if p}


def _git_ls_files(root: Path) -> list:
    if not _has_git(root):
        return []
    try:
        proc = subprocess.run(
            ["git", "-C", str(root), "ls-files", "-z"],
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            check=False,
        )
    except OSError:
        return []
    if proc.returncode != 0:
        return []
    out = proc.stdout.decode("utf-8", errors="replace")
    return [p for p in out.split("\0") if p]


def _most_specific_row(ws: Workspace, rel_dir: str):
    """Return the most specific MapRow covering rel_dir ("" or "a/b/"), or None."""
    best = None
    for row in ws.agents.map:
        if row.path == "" or rel_dir == row.path or rel_dir.startswith(row.path):
            if best is None or len(row.path) > len(best.path):
                best = row
    return best


def _has_managed_descendant(ws: Workspace, rel_dir: str) -> bool:
    return any(
        r.form != "-" and r.path.startswith(rel_dir) and r.path != rel_dir
        for r in ws.agents.map
    )


def _norm_rel_segment(raw: str) -> str:
    s = raw.strip().replace("\\", "/")
    if s.startswith("./"):
        s = s[2:]
    return s.strip("/")


def _parse_cap(raw):
    """Return ('default', None), ('none', None), or ('int', value)."""
    if raw is None:
        return "default", None
    if isinstance(raw, str) and raw.strip().lower() == "none":
        return "none", None
    if isinstance(raw, int) and not isinstance(raw, bool):
        return "int", raw
    if isinstance(raw, str):
        try:
            return "int", int(raw.strip())
        except ValueError:
            return "default", None
    return "default", None


def _managed_guides(ws: Workspace) -> list:
    """Return all non-ignored GUIDE.md paths outside dot-folders and unmanaged areas."""
    candidates = []
    for dirpath, dirnames, filenames in os.walk(ws.root):
        cur = Path(dirpath)
        rel_dir = "" if cur == ws.root else ws.rel(cur) + "/"
        mr = _most_specific_row(ws, rel_dir)
        if "GUIDE.md" in filenames and not (mr is not None and mr.form == "-"):
            candidates.append(cur / "GUIDE.md")
        kept = []
        for d in sorted(dirnames):
            if d.startswith("."):
                continue
            child_rel = f"{rel_dir}{d}/"
            cmr = _most_specific_row(ws, child_rel)
            if cmr is not None and cmr.form == "-" and not _has_managed_descendant(ws, child_rel):
                continue
            kept.append(d)
        dirnames[:] = kept
    if not candidates:
        return []
    rels = [ws.rel(p) for p in candidates]
    ignored = _git_ignored(ws.root, rels)
    return [p for p, r in zip(candidates, rels) if r not in ignored]


def check_e102(ws: Workspace) -> list[Finding]:
    findings = []
    for row in ws.agents.map:
        if row.path == "" or (is_isolated(ws) and not row.delegate):
            continue  # an isolated snapshot leaves Delegate: no paths out on purpose
        target = ws.root / row.path.rstrip("/")
        if not target.exists():
            findings.append(error("AGENTS.md", "E102", f"Map path '{row.path}' does not exist"))
    return findings


def check_e103(ws: Workspace) -> list[Finding]:
    map_paths = [r.path for r in ws.agents.map]
    if "" in map_paths:
        return []
    map_set = set(map_paths)
    uncovered = []

    def walk_level(parent: Path, parent_rel: str, is_root: bool):
        try:
            children = sorted((p for p in parent.iterdir() if p.is_dir()), key=lambda p: p.name)
        except OSError:
            return
        for child in children:
            if child.name.startswith("."):
                continue
            rel = f"{parent_rel}{child.name}/"
            if is_root and rel in BUILT_IN_AREAS:
                continue
            if rel in map_set:
                continue
            if any(mp.startswith(rel) for mp in map_paths):
                walk_level(child, rel, False)
            else:
                uncovered.append(rel)

    walk_level(ws.root, "", True)
    if not uncovered:
        return []
    ignored = _git_ignored(ws.root, uncovered)
    return [
        error(rel, "E103", "folder is not covered by any Map row")
        for rel in uncovered
        if rel.rstrip("/") not in ignored
    ]


def check_e104(ws: Workspace) -> list[Finding]:
    findings = []
    for filename, expected in (("CLAUDE.md", "@AGENTS.md"), ("GEMINI.md", "@./AGENTS.md")):
        p = ws.root / filename
        if not p.is_file():
            continue
        try:
            text = read_text(p)
        except (OSError, UnicodeDecodeError) as exc:
            findings.append(error(filename, "E104", f"cannot read pointer file ({exc})"))
            continue
        if text.strip() != expected:
            findings.append(error(filename, "E104", f"must contain only '{expected}'"))
    return findings


def check_e105(ws: Workspace) -> list[Finding]:
    findings = []
    reported = set()

    def record_collisions(folder_entries: dict):
        for parent, names in sorted(folder_entries.items()):
            by_lower: dict = {}
            for name in sorted(names):
                by_lower.setdefault(name.lower(), []).append(name)
            for low, group in sorted(by_lower.items()):
                if len(group) > 1:
                    key = (parent.lower(), low)
                    if key in reported:
                        continue
                    reported.add(key)
                    rel = f"{parent}/{group[0]}" if parent else group[0]
                    findings.append(error(rel, "E105", f"case collision: {', '.join(group)}"))

    fs_entries: dict = {}
    for dirpath, dirnames, filenames in os.walk(ws.root):
        cur = Path(dirpath)
        parent = "" if cur == ws.root else ws.rel(cur)
        entries = set(dirnames) | set(filenames)
        if entries:
            fs_entries[parent] = entries
        dirnames[:] = [d for d in dirnames if not d.startswith(".")]
    record_collisions(fs_entries)

    git_paths = _git_ls_files(ws.root)
    if git_paths:
        git_entries: dict = {}
        for p in git_paths:
            parts = p.split("/")
            for i, part in enumerate(parts):
                parent = "/".join(parts[:i])
                git_entries.setdefault(parent, set()).add(part)
        record_collisions(git_entries)

    return findings


def check_e201(ws: Workspace) -> list[Finding]:
    findings = []
    for row in ws.agents.map:
        if row.form == "-":
            continue
        area_dir = ws.root / row.path
        if not area_dir.is_dir():
            continue
        guide = area_dir / "GUIDE.md"
        guide_rel = ws.rel(guide)
        if not guide.is_file():
            findings.append(error(guide_rel, "E201", "managed area has no GUIDE.md"))
            continue
        if row.path not in ws.guides:
            continue  # E205 already reported for unparseable frontmatter
        fields, _ = ws.guides[row.path]
        guide_form = fields.get("form")
        if not isinstance(guide_form, str) or not guide_form:
            findings.append(error(guide_rel, "E201", "GUIDE.md is missing 'form'"))
        elif guide_form not in FORMS:
            findings.append(error(guide_rel, "E201", f"unknown GUIDE form '{guide_form}'"))
        elif guide_form != row.form:
            findings.append(error(guide_rel, "E201",
                                  f"GUIDE form '{guide_form}' does not match Map form '{row.form}'"))
    return findings


def check_e202(ws: Workspace) -> list[Finding]:
    findings = []
    for row in ws.agents.map:
        if row.form != "pipeline" or row.path not in ws.guides:
            continue
        fields, body = ws.guides[row.path]
        if fields.get("form") != "pipeline":
            continue
        stages, problem = parse_stages(body)
        if problem:
            continue  # reported by E205
        guide_rel = ws.rel(ws.root / row.path / "GUIDE.md")
        seen_nums: dict = {}
        for stage in stages:
            name = stage["name"]
            if not STAGE_NAME.fullmatch(name):
                findings.append(error(guide_rel, "E202",
                                      f"stage '{name}' must match NN-name (lowercase kebab-case)"))
            if len(name) >= 2 and name[:2].isdigit():
                num = name[:2]
                if num in seen_nums:
                    findings.append(error(guide_rel, "E202",
                                          f"duplicate stage number '{num}' ('{seen_nums[num]}' and '{name}')"))
                else:
                    seen_nums[num] = name
    return findings


def check_e205(ws: Workspace) -> list[Finding]:
    findings = []
    for row in ws.agents.map:
        if row.form == "-" or row.path not in ws.guides:
            continue
        fields, body = ws.guides[row.path]
        form = fields.get("form")
        if form not in FORMS:
            continue
        guide_rel = ws.rel(ws.root / row.path / "GUIDE.md")
        if form == "shelf":
            records = fields.get("records")
            if not isinstance(records, str) or not records.strip():
                findings.append(error(guide_rel, "E205", "shelf GUIDE.md requires 'records'"))
            statuses = fields.get("statuses")
            valid_statuses = (
                isinstance(statuses, list)
                and len(statuses) > 0
                and all(isinstance(s, str) and s for s in statuses)
            )
            if not valid_statuses:
                findings.append(error(guide_rel, "E205",
                                      "shelf GUIDE.md requires 'statuses' as a non-empty list of strings"))
            status_set = set(statuses) if valid_statuses else set()
            if "closed" in fields:
                closed = fields["closed"]
                if not isinstance(closed, list) or not all(isinstance(s, str) for s in closed):
                    findings.append(error(guide_rel, "E205", "'closed' must be a list of strings"))
                elif valid_statuses:
                    bad = [s for s in closed if s not in status_set]
                    if bad:
                        findings.append(error(guide_rel, "E205",
                                              f"'closed' contains unknown statuses: {', '.join(bad)}"))
            if "gates" in fields:
                gates = fields["gates"]
                if not isinstance(gates, dict):
                    findings.append(error(guide_rel, "E205", "'gates' must be a JSON object"))
                elif valid_statuses:
                    bad = [str(k) for k in gates if k not in status_set]
                    if bad:
                        findings.append(error(guide_rel, "E205",
                                              f"'gates' contains unknown statuses: {', '.join(bad)}"))
        elif form == "pool":
            for key in ("inputs", "derived"):
                val = fields.get(key)
                if not isinstance(val, str) or not val.strip():
                    findings.append(error(guide_rel, "E205", f"pool GUIDE.md requires '{key}'"))
        elif form == "pipeline":
            _, problem = parse_stages(body)
            if problem:
                findings.append(error(guide_rel, "E205", problem))
    return findings


def check_w403(ws: Workspace) -> list[Finding]:
    findings = []

    # (a) Empty folders outside dot-folders, unmanaged areas, git-ignored paths,
    # unless named by a Map row or an extra entry.
    allowed_empty = {r.path for r in ws.agents.map if r.path}
    instanced_extras = []
    for row in ws.agents.map:
        if row.path not in ws.guides:
            continue
        fields, _ = ws.guides[row.path]
        extras = fields.get("extra")
        if isinstance(extras, list):
            for entry in extras:
                if isinstance(entry, str):
                    clean = _norm_rel_segment(entry)
                    if clean:
                        allowed_empty.add(f"{row.path}{clean}/")
                        if row.instanced:
                            instanced_extras.append((row.path, clean))

    empty_candidates = []
    for dirpath, dirnames, filenames in os.walk(ws.root):
        cur = Path(dirpath)
        rel_dir = "" if cur == ws.root else ws.rel(cur) + "/"
        all_entries = dirnames + filenames
        is_empty = (not all_entries) or all(name == ".gitkeep" for name in all_entries)

        if cur != ws.root and is_empty:
            mr = _most_specific_row(ws, rel_dir)
            if not (mr is not None and mr.form == "-"):
                exempt = rel_dir in allowed_empty
                if not exempt:
                    for base_path, extra_clean in instanced_extras:
                        if rel_dir.startswith(base_path) and rel_dir.endswith(f"/{extra_clean}/"):
                            middle = rel_dir[len(base_path):-len(f"/{extra_clean}/")]
                            if middle and "/" not in middle:
                                exempt = True
                                break
                if not exempt:
                    empty_candidates.append(rel_dir)

        kept = []
        for d in sorted(dirnames):
            if d.startswith("."):
                continue
            child_rel = f"{rel_dir}{d}/"
            cmr = _most_specific_row(ws, child_rel)
            if cmr is not None and cmr.form == "-" and not _has_managed_descendant(ws, child_rel):
                continue
            kept.append(d)
        dirnames[:] = kept

    if empty_candidates:
        ignored = _git_ignored(ws.root, empty_candidates)
        for rel in empty_candidates:
            if rel.rstrip("/") not in ignored:
                findings.append(warning(rel, "W403", "empty folder"))

    # (b) Leftover placeholders ('{{' or 'TODO:') in AGENTS.md, LOG.md, or any GUIDE.md
    special_files = []
    for name in ("AGENTS.md", "LOG.md"):
        p = ws.root / name
        if p.is_file():
            special_files.append(p)
    special_files.extend(_managed_guides(ws))

    seen_files = set()
    for p in special_files:
        rel = ws.rel(p)
        if rel in seen_files:
            continue
        seen_files.add(rel)
        try:
            text = read_text(p)
        except (OSError, UnicodeDecodeError):
            continue
        fenced = False
        for lineno, line in enumerate(text.split("\n"), start=1):
            if FENCE.match(line):
                fenced = not fenced
                continue
            if fenced:
                continue
            if "{{" in line or "TODO:" in line:
                tok = "{{" if "{{" in line else "TODO:"
                findings.append(warning(f"{rel}:{lineno}", "W403", f"leftover placeholder '{tok}'"))

    return findings


def check_w404(ws: Workspace) -> list[Finding]:
    findings = []

    def check_budget(path: Path, budget: int):
        try:
            lines = len(read_text(path).splitlines())
        except (OSError, UnicodeDecodeError):
            return
        if lines > budget:
            findings.append(warning(ws.rel(path), "W404", f"{lines} lines (budget {budget})"))

    agents_file = ws.root / "AGENTS.md"
    if agents_file.is_file():
        check_budget(agents_file, 100)

    for guide in _managed_guides(ws):
        check_budget(guide, 200)

    handoffs_dir = ws.root / "handoffs"
    if handoffs_dir.is_dir():
        briefs = []
        try:
            children = sorted(handoffs_dir.iterdir(), key=lambda p: p.name)
        except OSError:
            children = []
        for child in children:
            if child.is_dir() and not child.name.startswith("."):
                brief = child / "BRIEF.md"
                # Budget only open briefs: a reviewed one is history (dogfood D1).
                if brief.is_file() and parse_frontmatter(read_text(brief))[0].get("status", "open") == "open":
                    briefs.append(brief)
        if briefs:
            rels = [ws.rel(p) for p in briefs]
            ignored = _git_ignored(ws.root, rels)
            for p, r in zip(briefs, rels):
                if r not in ignored:
                    check_budget(p, 80)

    # Fan-out caps
    for row in ws.agents.map:
        if row.form == "-":
            continue
        area_dir = ws.root / row.path
        if not area_dir.is_dir():
            continue
        fields = ws.guides[row.path][0] if row.path in ws.guides else {}
        cap_kind, cap_val = _parse_cap(fields.get("cap"))
        if cap_kind == "none":
            continue
        if cap_kind == "int":
            cap = cap_val
        else:
            cap = 100 if row.form == "shelf" else 30

        if row.form == "shelf":
            records_pat = fields.get("records")
            if not isinstance(records_pat, str) or not records_pat.strip():
                continue
            records_pat = _norm_rel_segment(records_pat)
            if not records_pat:
                continue
            index_raw = fields.get("index", "index.md")
            index_name = _norm_rel_segment(index_raw) if isinstance(index_raw, str) and index_raw.strip() else "index.md"
            extra_set = set()
            if isinstance(fields.get("extra"), list):
                for e in fields["extra"]:
                    if isinstance(e, str):
                        clean = _norm_rel_segment(e)
                        if clean:
                            extra_set.add(clean)
            by_parent: dict = {}
            for rec in area_dir.glob(records_pat):
                if not rec.is_file():
                    continue
                rel_in_area = rec.relative_to(area_dir).as_posix()
                if any(seg.startswith(".") for seg in rel_in_area.split("/")):
                    continue
                if rel_in_area in ("GUIDE.md", index_name) or rel_in_area in extra_set:
                    continue
                by_parent.setdefault(rec.parent, []).append(rec)
            for parent, recs in sorted(by_parent.items(), key=lambda kv: str(kv[0])):
                if len(recs) <= cap:
                    continue
                if _has_git(ws.root):
                    rels = [ws.rel(p) for p in recs]
                    ignored = _git_ignored(ws.root, rels)
                    recs = [p for p, r in zip(recs, rels) if r not in ignored]
                if len(recs) > cap:
                    p_rel = "./" if parent == ws.root else ws.rel(parent) + "/"
                    findings.append(warning(p_rel, "W404", f"{len(recs)} record files (cap {cap})"))
        else:
            try:
                entries = [p for p in area_dir.iterdir() if not p.name.startswith(".")]
            except OSError:
                continue
            if len(entries) <= cap:
                continue
            if _has_git(ws.root):
                rels = [ws.rel(p) + ("/" if p.is_dir() else "") for p in entries]
                ignored = _git_ignored(ws.root, rels)
                entries = [p for p, r in zip(entries, rels) if r.rstrip("/") not in ignored]
            if len(entries) > cap:
                p_rel = row.path or "./"
                findings.append(warning(p_rel, "W404", f"{len(entries)} entries (cap {cap})"))

    return findings


def check_w409(ws: Workspace) -> list[Finding]:
    findings = []
    orphan_entries = []  # (entry_path, rel_display, area_label, form)

    for row in ws.agents.map:
        if row.form == "-" or row.path not in ws.guides:
            continue
        fields, body = ws.guides[row.path]
        form = fields.get("form")
        if form != row.form or form not in FORMS:
            continue
        area_dir = ws.root / row.path
        if not area_dir.is_dir():
            continue
        try:
            direct = sorted(area_dir.iterdir(), key=lambda p: p.name)
        except OSError:
            continue

        is_root_pipeline = (row.path == "" and form == "pipeline")

        extra_pats = []
        if isinstance(fields.get("extra"), list):
            for e in fields["extra"]:
                if isinstance(e, str):
                    clean = _norm_rel_segment(e)
                    if clean:
                        extra_pats.append(clean.split("/")[0])

        child_map_dirs = set()
        for other in ws.agents.map:
            if other.path == row.path or other.path == "":
                continue
            if other.path.startswith(row.path):
                rest = other.path[len(row.path):]
                first = rest.split("/")[0]
                if first:
                    child_map_dirs.add(first)

        # Form-specific allowances
        index_raw = fields.get("index", "index.md")
        index_name = (
            _norm_rel_segment(index_raw).split("/")[0]
            if isinstance(index_raw, str) and _norm_rel_segment(index_raw)
            else "index.md"
        )

        records_pat = ""
        record_stems = set()
        shard_pat = ""
        if form == "shelf":
            raw_rec = fields.get("records")
            if isinstance(raw_rec, str):
                records_pat = _norm_rel_segment(raw_rec)
            if records_pat and "/" not in records_pat:
                record_stems = {
                    p.stem for p in direct
                    if p.is_file()
                    and p.name not in ("GUIDE.md", index_name)
                    and fnmatch.fnmatchcase(p.name, records_pat)
                }
            elif records_pat and "/" in records_pat:
                shard_pat = records_pat.split("/")[0]

        stage_names = set()
        if form == "pipeline" and not row.instanced:
            stages, problem = parse_stages(body)
            if not problem:
                stage_names = {s["name"] for s in stages}

        pool_dirs = set()
        pool_files = set()
        if form == "pool":
            for key in ("inputs", "derived"):
                val = fields.get(key)
                if isinstance(val, str):
                    clean = _norm_rel_segment(val)
                    if clean:
                        pool_dirs.add(clean.split("/")[0])
            log_val = fields.get("log")
            if isinstance(log_val, str):
                clean = _norm_rel_segment(log_val)
                if clean:
                    if "/" in clean:
                        pool_dirs.add(clean.split("/")[0])
                    else:
                        pool_files.add(clean)

        area_label = row.path or "./"
        for entry in direct:
            is_dir = entry.is_dir()
            name = entry.name
            if is_dir and name.startswith("."):
                continue
            if is_root_pipeline:
                if name.startswith("."):
                    continue
                if not is_dir and name in ROOT_PIPELINE_FILES:
                    continue
                if is_dir and name in BUILT_IN_NAMES:
                    continue
            if not is_dir and name == "GUIDE.md":
                continue
            if any(fnmatch.fnmatchcase(name, pat) for pat in extra_pats):
                continue
            if is_dir and name in child_map_dirs:
                continue

            allowed = False
            if form == "shelf":
                if not is_dir and name == index_name:
                    allowed = True
                elif records_pat and "/" not in records_pat:
                    if not is_dir and fnmatch.fnmatchcase(name, records_pat):
                        allowed = True
                    elif is_dir and name in record_stems:
                        allowed = True
                elif shard_pat:
                    if is_dir and fnmatch.fnmatchcase(name, shard_pat):
                        allowed = True
            elif form == "pipeline":
                if row.instanced:
                    if is_dir or name == index_name:
                        allowed = True
                else:
                    if is_dir and name in stage_names:
                        allowed = True
            elif form == "pool":
                if is_dir and name in pool_dirs:
                    allowed = True
                elif not is_dir and name in pool_files:
                    allowed = True

            if not allowed:
                rel = ws.rel(entry) + ("/" if is_dir else "")
                orphan_entries.append((rel, area_label, form))

    if not orphan_entries:
        return []
    ignored = _git_ignored(ws.root, [rel for rel, _, _ in orphan_entries])
    for rel, area_label, form in orphan_entries:
        if rel.rstrip("/") not in ignored:
            findings.append(warning(rel, "W409", f"orphan in {area_label} ({form} area)"))
    return findings


CHECKS.extend([
    check_e102,
    check_e103,
    check_e104,
    check_e105,
    check_e201,
    check_e202,
    check_e205,
    check_w403,
    check_w404,
    check_w409,
])


def run_checks(root: Path) -> tuple:
    ws = Workspace(root)
    findings = list(ws.findings)
    if ws.agents is not None:
        for check in CHECKS:
            findings.extend(check(ws))
    return ws, findings


# ---------------------------------------------------------------- state checks (T3)
# Derived state: pipeline stages, shelf records, pool inputs. Gates are log entries:
#   ## YYYY-MM-DD gate | <posix-path> <stage-or-status> approved by <approver>

GATE = re.compile(r"^`?(?P<path>[^`\s]+)`?\s+(?P<what>\S+)\s+approved by\s+(?P<who>\S+)")
PLACEHOLDER = re.compile(r"\{\{|^\s*TODO:", re.M)


def norm_rel(p: str) -> str:
    """Workspace-relative POSIX path without ./, trailing slash or .md: the form gates are matched in."""
    p = p.strip().strip("`").replace("\\", "/")
    p = p[2:] if p.startswith("./") else p
    p = "" if p in (".", "./") else p.rstrip("/")
    return p[:-3] if p.endswith(".md") else p


def gates_given(ws) -> set:
    """{(path, stage-or-status, approver)} for every gate entry in the root log (walk test M6: the approver must match)."""
    out = set()
    for e in ws.log:
        if e.kind == "gate":
            m = GATE.match(e.summary)
            if m:
                out.add((norm_rel(m.group("path")), m.group("what"), m.group("who")))
    return out


def output_present(folder: Path, pattern: str) -> bool:
    """A declared output counts when a matching file exists, is non-empty and holds no placeholder."""
    for f in folder.glob(pattern):
        if f.is_file():
            text = read_text(f)
            # Placeholders are a prose signal; code legitimately contains {{ (dogfood D11).
            is_prose = f.suffix.lower() in (".md", ".markdown", ".txt")
            if text.strip() and not (is_prose and PLACEHOLDER.search(prose(text))):
                return True
    return False


def prose(text: str) -> str:
    """The text outside code fences and inline code spans: a document that *mentions* `{{x}}` or
    `TODO:` in code isn't unfinished (dogfood D10)."""
    lines, fenced = [], False
    for line in text.split("\n"):
        if FENCE.match(line):
            fenced = not fenced
        elif not fenced:
            lines.append(re.sub(r"(`+)[^`]*?\1", "", line))
    return "\n".join(lines)


def has_content(folder: Path) -> bool:
    return folder.is_dir() and any(c.name != ".gitkeep" for c in folder.iterdir())


@dataclass
class StageState:
    unit: str      # workspace-relative pipeline (or instance) path, "" for root
    name: str
    folder: Path
    state: str     # absent | started | ready | done
    gate: str      # approver or ""


def pipeline_units(ws, row) -> list:
    """The folders a pipeline row's stages live in: the area itself, or each instance."""
    base = ws.root / row.path
    if not row.instanced:
        return [base]
    fields, _ = ws.guides.get(row.path, ({}, ""))
    index = fields.get("index", "index.md")
    return sorted(c for c in base.iterdir() if c.is_dir() and not c.name.startswith(".")
                  and c.name != index) if base.is_dir() else []


def pipeline_states(ws) -> list:
    given, out = gates_given(ws), []
    for row in ws.agents.map:
        if row.form != "pipeline" or row.path not in ws.guides:
            continue
        stages, problem = parse_stages(ws.guides[row.path][1])
        if problem:
            continue  # E205, reported by the structure checks
        for unit in pipeline_units(ws, row):
            unit_rel = norm_rel(ws.rel(unit)) if unit != ws.root else ""
            for s in stages:
                folder = unit / s["name"]
                if not has_content(folder):
                    state = "absent"
                elif not all(output_present(folder, p) for p in s["produces"]) or not s["produces"]:
                    state = "started"
                elif s["gate"] and (unit_rel, s["name"], s["gate"]) not in given:
                    state = "ready"
                else:
                    state = "done"
                out.append(StageState(unit_rel, s["name"], folder, state, s["gate"] or ""))
    return out


def check_pipeline_gates(ws) -> list:
    """E207: content past an unapproved gate. W407: a gated stage ready and waiting for approval."""
    findings, by_unit = [], {}
    for st in pipeline_states(ws):
        by_unit.setdefault(st.unit, []).append(st)
    for unit, states in by_unit.items():
        for i, st in enumerate(states):
            if not st.gate or st.state == "done":
                continue
            later = [s for s in states[i + 1:] if s.state != "absent"]
            path = ws.rel(st.folder)
            if later:
                findings.append(error(path, "E207", f"gate '{st.gate}' not logged, but {later[0].name} already has content; "
                                      f"log '## <date> gate | {unit or './'} {st.name} approved by {st.gate}' or undo the later work"))
            elif st.state == "ready":
                findings.append(warning(path, "W407", f"ready and waiting for approval by {st.gate}"))
    return findings


def shelf_records(ws, row) -> list:
    """(path, fields, problem) for each record file of a shelf row."""
    fields, _ = ws.guides.get(row.path, ({}, ""))
    pattern = fields.get("records")
    index = fields.get("index", "index.md")
    if not isinstance(pattern, str):
        return []
    base, out = ws.root / row.path, []
    for f in sorted(base.glob(pattern)):
        if f.is_file() and f.name not in ("GUIDE.md", index):
            rec, _, problem = parse_frontmatter(read_text(f))
            out.append((f, rec, problem))
    return out


def check_shelf_status(ws) -> list:
    """E203: status missing or not in the vocabulary. E206: past a gated status without its gate."""
    findings, given = [], gates_given(ws)
    for row in ws.agents.map:
        if row.form != "shelf" or row.path not in ws.guides:
            continue
        g = ws.guides[row.path][0]
        statuses = g.get("statuses") if isinstance(g.get("statuses"), list) else []
        gates = g.get("gates") if isinstance(g.get("gates"), dict) else {}
        for f, rec, problem in shelf_records(ws, row):
            rel = ws.rel(f)
            status = rec.get("status")
            if problem or status not in statuses:
                findings.append(error(rel, "E203", f"status '{status}' is not one of {statuses}" if not problem
                                      else f"no readable status ({problem})"))
                continue
            pos = statuses.index(status)
            for gated, who in gates.items():
                if gated not in statuses:
                    continue  # E205
                # Closed statuses get no exemption (F4): list one that skips a gate (e.g. withdrawn) before it.
                if pos >= statuses.index(gated) and (norm_rel(rel), gated, who) not in given:
                    findings.append(error(rel, "E206", f"is '{status}' but no gate is logged for '{gated}'; "
                                          f"log '## <date> gate | {norm_rel(rel)} {gated} approved by {who}'"))
    return findings


def git_lines(root: Path, *args) -> list:
    """NUL-separated output of a git command, or [] when there is no repo or git is missing."""
    if not (root / ".git").exists():
        return []
    import subprocess
    try:
        out = subprocess.run(["git", "-C", str(root), "-c", "core.quotePath=false", *args],
                             capture_output=True, check=True).stdout
    except (OSError, subprocess.CalledProcessError):
        return []
    return [x for x in out.decode("utf-8", "replace").split("\0") if x]


def protected_paths(ws) -> list:
    """Workspace-relative folders whose tracked files may be added but never changed."""
    paths = [row.path for row in ws.agents.map if row.form == "-" and row.readonly]
    for row in ws.agents.map:
        if row.form == "pool" and row.path in ws.guides:
            inputs = ws.guides[row.path][0].get("inputs")
            if isinstance(inputs, str):
                paths.append(row.path + inputs.strip("/") + "/")
    return paths


def check_protected(ws) -> list:
    """E204: a tracked pool input or readonly file modified, deleted, renamed or type-changed."""
    paths = protected_paths(ws)
    if not paths:
        return []
    findings, entries = [], git_lines(ws.root, "status", "--porcelain=v1", "-z", "--", *paths)
    i = 0
    while i < len(entries):
        xy, path = entries[i][:2], entries[i][3:]
        if "R" in xy:
            i += 1  # the rename's source path follows
        if set(xy) & set("MDRT"):
            findings.append(error(path, "E204", "this file is permanent; add a new file instead "
                                  f"(git status: '{xy.strip()}')"))
        i += 1
    return findings


def pool_pending(ws, row) -> list:
    """Inputs not named (as an exact POSIX path token) in any entry of the pool's log,
    or, when the guide sets `pending`, the lines that command prints."""
    argv, problem = area_argv(ws, row, "pending")
    if argv:
        code, out = run_argv(ws, argv)
        return [line.strip() for line in out.splitlines() if line.strip()] if code == 0 else []
    g = ws.guides.get(row.path, ({}, ""))[0]
    inputs, log = g.get("inputs"), g.get("log")
    if not isinstance(inputs, str):
        return []
    base = ws.root / row.path
    log_text = read_text(base / log) if isinstance(log, str) and (base / log).is_file() else ""
    entries = parse_log(log_text, strict=False)[0] if log_text else ws.log
    named = set()
    for e in entries:
        named.update(t.strip("`") for t in e.summary.split())
    out = []
    for f in sorted((base / inputs).rglob("*")):
        if f.is_file() and f.name != ".gitkeep":
            rel_area = f.relative_to(base).as_posix()
            if rel_area not in named and ws.rel(f) not in named:
                out.append(ws.rel(f))
    return out


def all_log_dates(ws) -> list:
    dates = [e.date for e in ws.log]
    for row in ws.agents.map:
        log = ws.guides.get(row.path, ({}, ""))[0].get("log") if row.form == "pool" else None
        f = ws.root / row.path / log if isinstance(log, str) else None
        if f and f.is_file():
            dates += [e.date for e in parse_log(read_text(f), strict=False)[0]]
    return dates


def under(path: str, area: str) -> bool:
    return area == "" or path == area.rstrip("/") or path.startswith(area)


def check_now(ws) -> list:
    """W401: Now points outside the Map, names finished work as next, or wasn't updated after the last step."""
    if not ws.agents.has_now:
        return []  # E101 already says so
    now, findings = ws.agents.now, []
    areas = [r.path for r in ws.agents.map] + list(BUILT_IN_AREAS)
    for focus in now.get("focus", []):
        if focus.strip().lower() == "nothing":
            continue  # a new workspace with no areas yet
        p = focus.strip().strip("`").replace("\\", "/")
        p = p[2:] if p.startswith("./") else p
        if not any(under(p, a) for a in areas):
            findings.append(warning("AGENTS.md", "W401", f"focus '{focus}' is not at or under a Map path"))
    done = [st for st in pipeline_states(ws) if st.state == "done"]
    for nxt in now.get("next", []):
        # Only the first backticked path is "the file it will produce"; later ones may be inputs (dogfood D12, review R4).
        for p in re.findall(r"`([^`]+)`", nxt)[:1]:
            target = (ws.root / p).resolve()
            for st in done:
                if target == st.folder.resolve() or st.folder.resolve() in target.parents:
                    findings.append(warning("AGENTS.md", "W401", f"next names `{p}`, but stage "
                                            f"{(st.unit + '/' if st.unit else '') + st.name} is already done"))
    updated = (now.get("updated") or [""])[-1]
    newest = max(all_log_dates(ws), default="")
    if not DATE.fullmatch(updated):
        findings.append(warning("AGENTS.md", "W401", "Now has no 'updated: YYYY-MM-DD' line"))
    elif newest > updated:
        findings.append(warning("AGENTS.md", "W401", f"Now updated {updated}, but the log has an entry from {newest}"))
    return findings


CHECKS.extend([check_pipeline_gates, check_shelf_status, check_protected, check_now])


def state_lines(ws) -> list:
    """Derived state, printed after the findings so a cold agent sees where things stand."""
    lines = []
    for st in pipeline_states(ws):
        lines.append(f"  {(st.unit + '/') if st.unit else ''}{st.name}: {st.state}")
    for row in ws.agents.map:
        if row.form == "shelf" and row.path in ws.guides:
            counts = {}
            for _, rec, _ in shelf_records(ws, row):
                counts[rec.get("status", "?")] = counts.get(rec.get("status", "?"), 0) + 1
            lines.append(f"  {row.path}: " + (", ".join(f"{n} {s}" for s, n in counts.items()) or "no records"))
        elif row.form == "pool" and row.path in ws.guides:
            lines.append(f"  {row.path}: {len(pool_pending(ws, row))} inputs pending")
    return lines


# ---- templates and new (T4/T5)

TEMPLATES = {
    "AGENTS.md": (
        "# {name}\n"
        "{purpose}\n"
        "\n"
        "## Start here\n"
        "1. Read this file.\n"
        "2. Run `python tools/waymark.py check`. On Windows, if `python` opens the Microsoft Store or\n"
        "   isn't found, use `py -3` or `python3`. It prints the findings and then the last 5 `LOG.md` entries.\n"
        "   If you can't run it at all, read the last 5 entries of `LOG.md` yourself.\n"
        "3. Open the `GUIDE.md` of the area named in **Now**, and follow it.\n"
        "4. When you finish a step: append to `LOG.md`, update **Now**, run `check --fix`, commit.\n"
        "\n"
        "## Now\n"
        "- focus: nothing\n"
        "- next: add the first area with `python tools/waymark.py new area <path> --form <form>`\n"
        "- waiting: nothing\n"
        "- updated: {today}\n"
        "\n"
        "## Map\n"
        "| Path | Form | Holds | Delegate |\n"
        "|---|---|---|---|\n"
        "\n"
        "## Rules\n"
        "- Keep workspace-wide rules here (at most 10); put area rules in each area's `GUIDE.md`.\n"
        "\n"
        "## Open questions\n"
        "- None yet.\n"
    ),
    "CLAUDE.md": "@AGENTS.md\n",
    "LOG.md": (
        "# Log\n"
        "\n"
        "## {today} step | workspace created\n"
    ),
    "GUIDE:pipeline": (
        "---\n"
        "form: pipeline\n"
        "---\n"
        "# {title}\n"
        "{purpose}\n"
        "\n"
        "## Stages\n"
        "| Stage | Produces | Gate |\n"
        "|---|---|---|\n"
        "{stage_rows}\n"
        "\n"
        "## Procedures\n"
        "\n"
        "### Run a stage\n"
        "1. Create the next stage folder from `## Stages` when work enters it.\n"
        "2. Write each declared output file and check that it is complete.\n"
        "3. If the stage has a gate, record approval in `LOG.md` before starting the next stage.\n"
    ),
    "GUIDE:shelf": (
        "---\n"
        "form: shelf\n"
        'records: "*.md"\n'
        'statuses: ["todo", "doing", "done"]\n'
        'closed: ["done"]\n'
        "---\n"
        "# {title}\n"
        "{purpose}\n"
        "\n"
        "## Procedures\n"
        "\n"
        "### Add a record\n"
        "1. Create a markdown file matching `records` with frontmatter `status: todo`.\n"
        "2. Update `status:` as the record moves through `statuses`.\n"
        "3. Log any gated status approval in `LOG.md` before moving past that status.\n"
    ),
    "GUIDE:pool": (
        "---\n"
        "form: pool\n"
        "inputs: raw/\n"
        "derived: out/\n"
        "---\n"
        "# {title}\n"
        "{purpose}\n"
        "\n"
        "## Procedures\n"
        "\n"
        "### Process inputs\n"
        "1. Add new immutable inputs under `raw/` without modifying existing files.\n"
        "2. Turn pending inputs into derived files under `out/` from oldest to newest.\n"
        "3. Append a `LOG.md` entry naming each processed input's POSIX path.\n"
    ),
}


def _find_workspace(explicit):
    if explicit is not None:
        root = Path(explicit).resolve()
        return root if (root.is_dir() and (root / "AGENTS.md").is_file()) else None
    cur = Path.cwd().resolve()
    for candidate in (cur, *cur.parents):
        if (candidate / "AGENTS.md").is_file():
            return candidate
    return None


def _is_same_file(a: Path, b: Path) -> bool:
    if a.resolve() == b.resolve():
        return True
    try:
        return b.exists() and os.path.samefile(a, b)
    except OSError:
        return False


def _area_title(norm_path: str, workspace_title: str) -> str:
    if not norm_path:
        return workspace_title or "Workspace"
    seg = norm_path.rstrip("/").split("/")[-1]
    return seg.replace("-", " ").replace("_", " ").capitalize()


def _append_map_row(text: str, row_line: str) -> str:
    lines = text.split("\n")
    map_start = None
    map_end = len(lines)
    fenced = False
    for i, line in enumerate(lines):
        if FENCE.match(line):
            fenced = not fenced
            continue
        if not fenced and line.startswith("## "):
            heading = line[3:].strip()
            if map_start is None:
                if heading == "Map":
                    map_start = i
            else:
                map_end = i
                break
    if map_start is None:
        raise ValueError("AGENTS.md has no '## Map' section")

    last_table = None
    fenced = False
    for i in range(map_start + 1, map_end):
        line = lines[i]
        if FENCE.match(line):
            fenced = not fenced
            continue
        s = line.strip()
        if not fenced and s.startswith("|") and s.endswith("|"):
            last_table = i

    if last_table is not None:
        lines.insert(last_table + 1, row_line)
    else:
        insert_at = map_start + 1
        lines[insert_at:insert_at] = [
            "| Path | Form | Holds | Delegate |",
            "|---|---|---|---|",
            row_line,
        ]
    return "\n".join(lines)


def cmd_new(args, out=None, err=None) -> int:
    out = sys.stdout if out is None else out
    err = sys.stderr if err is None else err
    name = (args.name or "").strip()
    if not name:
        print("waymark: --name must not be empty", file=err)
        return 2
    target = Path(args.dir).resolve()
    if target.exists() and not target.is_dir():
        print(f"waymark: not a folder: {target}", file=err)
        return 2
    if (target / "AGENTS.md").exists():
        print(f"waymark: AGENTS.md already exists in {target}", file=err)
        return 2

    today = date.today().isoformat()
    purpose = (args.purpose or "").strip() or f"Workspace for {name}."

    target.mkdir(parents=True, exist_ok=True)
    created = []
    files = (
        ("AGENTS.md", TEMPLATES["AGENTS.md"].format(name=name, purpose=purpose, today=today)),
        ("CLAUDE.md", TEMPLATES["CLAUDE.md"]),
        ("LOG.md", TEMPLATES["LOG.md"].format(today=today)),
    )
    for rel, content in files:
        (target / rel).write_text(content, encoding="utf-8", newline="\n")
        created.append(rel)

    src = Path(__file__).resolve()
    dst = target / "tools" / "waymark.py"
    if not _is_same_file(src, dst):
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        created.append("tools/waymark.py")

    for rel in created:
        print(rel, file=out)
    return 0


def cmd_new_area(args, out=None, err=None) -> int:
    out = sys.stdout if out is None else out
    err = sys.stderr if err is None else err
    root = _find_workspace(args.workspace)
    if root is None:
        if args.workspace is not None:
            print(f"waymark: not a workspace (no AGENTS.md): {Path(args.workspace).resolve()}", file=err)
        else:
            print("waymark: not inside a workspace (no AGENTS.md found); pass --workspace DIR", file=err)
        return 2

    norm_path, instanced = normalise_map_path(args.path)
    if norm_path is None:
        print(f"waymark: invalid area path: {args.path}", file=err)
        return 2
    if norm_path == "" and instanced:
        print("waymark: root area './' cannot be instanced", file=err)
        return 2
    if norm_path == "" and args.form != "pipeline":
        print("waymark: only a pipeline area may sit at './'", file=err)
        return 2

    if args.stages is not None and args.form != "pipeline":
        print("waymark: --stages is only valid for pipeline areas", file=err)
        return 2

    stage_rows = ""
    if args.form == "pipeline":
        if args.stages is None:
            stages = ["01-work"]
        else:
            stages = [s.strip() for s in args.stages.split(",") if s.strip()]
            if not stages:
                print("waymark: --stages must name at least one stage", file=err)
                return 2
            seen_nums = set()
            for s in stages:
                if not STAGE_NAME.fullmatch(s):
                    print(f"waymark: stage '{s}' must match NN-name (lowercase kebab-case)", file=err)
                    return 2
                if s[:2] in seen_nums:
                    print(f"waymark: duplicate stage number '{s[:2]}'", file=err)
                    return 2
                seen_nums.add(s[:2])
        stage_rows = "\n".join(f"| `{s}` | `output.md` | |" for s in stages)

    holds = (args.holds or "").strip() if args.holds is not None else ""
    if "|" in holds or "\n" in holds or "\r" in holds:
        print("waymark: --holds cannot contain '|' or newlines", file=err)
        return 2
    holds_cell = holds or args.form

    agents_file = root / "AGENTS.md"
    agents_text = read_text(agents_file)
    agents = parse_agents(agents_text)
    if not agents.has_map:
        print("waymark: AGENTS.md has no '## Map' section", file=err)
        return 2

    display_path = "./" if norm_path == "" else (f"{norm_path}*/" if instanced else norm_path)
    if any(r.path.lower() == norm_path.lower() for r in agents.map):
        print(f"waymark: Map already has a row for '{display_path}'", file=err)
        return 2

    guide_path = root / norm_path / "GUIDE.md"
    guide_rel = guide_path.relative_to(root).as_posix()
    if guide_path.exists():
        print(f"waymark: {guide_rel} already exists", file=err)
        return 2
    if guide_path.parent.exists() and not guide_path.parent.is_dir():
        print(f"waymark: not a folder: {guide_path.parent}", file=err)
        return 2

    title = _area_title(norm_path, agents.title)
    purpose = holds or f"A {args.form} area."
    template = TEMPLATES[f"GUIDE:{args.form}"]
    if args.form == "pipeline":
        guide_content = template.format(title=title, purpose=purpose, stage_rows=stage_rows)
    else:
        guide_content = template.format(title=title, purpose=purpose)

    map_row = f"| `{display_path}` | {args.form} | {holds_cell} | yes |"
    updated_agents = _append_map_row(agents_text, map_row)

    guide_path.parent.mkdir(parents=True, exist_ok=True)
    guide_path.write_text(guide_content, encoding="utf-8", newline="\n")
    agents_file.write_text(updated_agents, encoding="utf-8", newline="\n")

    print(guide_rel, file=out)
    return 0


def _build_new_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="waymark new",
        description="create a new workspace (or use 'waymark new area' to add an area)",
    )
    p.add_argument("dir", nargs="?", default=".", help="target folder (default: current directory)")
    p.add_argument("--name", required=True, help="workspace name")
    p.add_argument("--purpose", default="", help="one-line workspace purpose")
    return p


def _build_new_area_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="waymark new area",
        description="add a managed area to a workspace",
    )
    p.add_argument("path", help="area path relative to workspace root (e.g. notes/, ./, work/*/)")
    p.add_argument("--form", required=True, choices=FORMS, help="area form")
    p.add_argument("--holds", default=None, help="short description for the Map Holds cell and GUIDE")
    p.add_argument("--stages", default=None, help="comma-separated pipeline stages (e.g. 00-brief,01-draft)")
    p.add_argument("--workspace", default=None, help="workspace root (default: search upward from cwd)")
    return p


# ---------------------------------------------------------------- hand-offs (T6)
# handoffs/YYYY-MM-DD-slug/BRIEF.md (lead) → RESULT.md (delegate) → REVIEW.md (lead).
# E302 diffs from the commit that added BRIEF.md, so the lead's own brief commit never counts
# (dogfood D2). Rule: while a hand-off is open, the lead commits nothing else.

RESULT_HEADINGS = ("Done", "Not done", "Could not verify", "Files changed")
RESULT_STATUSES = ("complete", "partial", "blocked")
BRIEF_STATUSES = ("open", "reviewed", "cancelled")

HANDOFFS_GUIDE = """\
# Hand-offs

One folder per delegation: `handoffs/YYYY-MM-DD-slug/`.

- `BRIEF.md`: written and committed by the lead before the delegate starts. The delegate never edits it.
- `RESULT.md`: written by the delegate, stub first, inside the brief's `may_write`.
- `REVIEW.md`: written by the lead: one row per point (ACCEPT/REJECT + reason) and the spot checks run.

Start one with `python tools/waymark.py handoff new <slug> --to <agent>`, check it with
`python tools/waymark.py handoff verify <folder>`. While a hand-off is open, the lead commits nothing else.
Raw run transcripts go in `<folder>/.runs/`, which git ignores.

Isolated hand-offs (`handoff new <slug> --to <agent> --isolate`) run in a snapshot without the Map's
`Delegate: no` paths: `handoff open <folder>` makes it, `handoff verify` checks it, `handoff land <folder>`
copies the `may_write` files back. For agy, use the launch line `open` prints: `--sandbox --mode accept-edits`
and its `--settings` file, never `--dangerously-skip-permissions` (it lets commands leave the sandbox).

## Delegates
For each agent you delegate to: how to launch it, and the quirks a brief should repeat.

### example-agent
- Launch: `<command> "Read AGENTS.md, then handoffs/<folder>/BRIEF.md, and do it. Write RESULT.md first as a stub and fill it in as you go."`
- Quirks: <tools it lacks, shell differences, how to tell a real success from an exit code>
"""

BRIEF_TEMPLATE = """\
---
from: {sender}
to: {agent}
status: open
base: {base}
may_read: ["AGENTS.md"]
may_write: ["{folder}/RESULT.md"]
tools_assumed: []
---
# {title}

## Goal
<What the delegate must achieve, in two or three sentences.>

## Inputs
<Files to read, in order. Everything here must also be in may_read.>

## Done when
<Checks the delegate can run itself.>

## Do not
- Edit anything outside may_write, including this brief.
- Run git commands that change the repository.

## Notes on your tools
- Write `{folder}/RESULT.md` first, as a stub, and fill it in as you go. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`.
<Copy the relevant quirks for this agent from handoffs/GUIDE.md, section Delegates.>
"""


@dataclass
class Handoff:
    folder: Path
    rel: str
    brief: dict
    brief_body: str
    problem: str = ""


def handoffs(ws) -> list:
    base = ws.root / "handoffs"
    out = []
    if not base.is_dir():
        return out
    for d in sorted(p for p in base.iterdir() if p.is_dir() and not p.name.startswith(".")):
        brief = d / "BRIEF.md"
        if not brief.is_file():
            continue
        fields, body, problem = parse_frontmatter(read_text(brief))
        out.append(Handoff(d, ws.rel(d), fields, body, problem or ""))
    return out


def path_list(value) -> list:
    return [norm_dir(v) for v in value if isinstance(v, str)] if isinstance(value, list) else []


def norm_dir(p: str) -> str:
    p = p.strip().strip("`").replace("\\", "/")
    return p[2:] if p.startswith("./") else p


def allowed(path: str, scopes: list) -> bool:
    """A file is in scope if it equals a scope entry or sits under a scope ending in '/'."""
    return any(path == s.rstrip("/") or (s.endswith("/") and path.startswith(s)) for s in scopes)


def overlaps(a: str, b: str) -> bool:
    a, b = a.rstrip("/") + "/", b.rstrip("/") + "/"
    return a.startswith(b) or b.startswith(a)


def brief_commit(ws, h):
    """The commit that added BRIEF.md, or None (never committed, or no git)."""
    added = [x.strip() for x in git_lines(ws.root, "log", "--diff-filter=A", "--format=%H%x00", "--",
                                          h.rel + "/BRIEF.md") if x.strip()]
    return added[-1] if added else None


def changes_since(root: Path, since: str) -> list:
    """Files changed (committed, staged, unstaged or untracked) since a commit."""
    changed = set(git_lines(root, "diff", "--name-only", "-z", since))
    changed |= set(git_lines(root, "ls-files", "--others", "--exclude-standard", "-z"))
    return sorted(changed)


def changed_since_brief(ws, h) -> list:
    since = brief_commit(ws, h)
    return None if since is None else changes_since(ws.root, since)


# ---- isolated hand-offs (v0.2): a history-free snapshot without the Map's Delegate: no paths

ISOLATED_MARKER = ".waymark-isolated"


def is_isolated(ws) -> bool:
    return (ws.root / ISOLATED_MARKER).is_file()


def private_paths(ws) -> list:
    return [r.path for r in ws.agents.map if not r.delegate]


def isolation_record(h):
    """The record `handoff open` wrote, or None."""
    p = h.folder / ".runs" / "isolate.json"
    try:
        return json.loads(p.read_text(encoding="utf-8")) if p.is_file() else None
    except (OSError, json.JSONDecodeError):
        return None


def check_snapshot(ws, h, rec) -> list:
    """E302 for snapshot changes outside may_write, E304 for a private path present in the snapshot."""
    snap = Path(rec["snapshot"])
    if not snap.is_dir():
        return []  # removed after landing
    findings, scopes = [], path_list(h.brief.get("may_write"))
    for path in changes_since(snap, rec["snapshot_base"]):
        if not allowed(path, scopes) and not path.startswith(h.rel + "/.runs/"):
            findings.append(error(path, "E302", f"changed in the snapshot outside the may_write of {h.rel}"))
    private = [p.lower() for p in private_paths(ws)]
    for f in snap.rglob("*"):
        rel = f.relative_to(snap).as_posix()
        if rel.split("/")[0] != ".git" and any((rel + "/").lower().startswith(p) for p in private):
            findings.append(error(rel, "E304", f"in the snapshot of {h.rel}, but the Map marks it Delegate: no"))
    return findings


def check_handoff(ws, h) -> list:
    findings = []
    if h.problem:
        return [error(h.rel + "/BRIEF.md", "E301", f"brief frontmatter: {h.problem}")]
    status = h.brief.get("status")
    if status not in BRIEF_STATUSES:
        findings.append(error(h.rel + "/BRIEF.md", "E301", f"brief status '{status}' is not one of {list(BRIEF_STATUSES)}"))
    result = h.folder / "RESULT.md"
    if result.is_file():
        fields, body, problem = parse_frontmatter(read_text(result))
        missing = [x for x in RESULT_HEADINGS if x not in sections(body)]
        if problem or fields.get("status") not in RESULT_STATUSES or missing:
            why = problem or (f"missing headings: {', '.join(missing)}" if missing else
                              f"status must be one of {list(RESULT_STATUSES)}")
            findings.append(error(h.rel + "/RESULT.md", "E301", why))
    elif status == "open":
        m = DATE.match(h.folder.name)
        import datetime
        if m and (datetime.date.today() - datetime.date.fromisoformat(m.group(0))).days > 7:
            findings.append(warning(h.rel, "W412", "open for more than 7 days with no RESULT.md"))
    private = [r.path for r in ws.agents.map if not r.delegate]
    named = path_list(h.brief.get("may_read")) + [norm_dir(p) for p in re.findall(r"`([^`\s]+/[^`\s]*)`", h.brief_body)]
    isolated_brief = h.brief.get("isolate") == "true"
    for p in named:
        for priv in private:
            # The snapshot of an isolated hand-off has no private paths, so granting their parent is safe (F7).
            if (norm_dir(p).rstrip("/") + "/").startswith(priv) if isolated_brief else overlaps(p, priv):
                findings.append(error(h.rel + "/BRIEF.md", "E303", f"'{p}' overlaps '{priv}', which the Map marks Delegate: no"))
    rec = isolation_record(h) if status == "open" else None
    if rec:
        findings.extend(check_snapshot(ws, h, rec))
    elif status == "open":
        changed = changed_since_brief(ws, h)
        if changed is None:
            findings.append(warning(h.rel, "W414", "write scope not verified: BRIEF.md is not committed, or there is no git"))
        else:
            scopes = path_list(h.brief.get("may_write"))
            for path in changed:
                if not allowed(path, scopes) and not path.startswith(h.rel + "/.runs/"):
                    findings.append(error(path, "E302", f"changed outside the may_write of {h.rel}"))
    return findings


def check_handoffs(ws) -> list:
    out = []
    for h in handoffs(ws):
        out.extend(check_handoff(ws, h))
    return out


CHECKS.append(check_handoffs)


def handoff_new(root: Path, slug: str, agent: str, sender: str, isolate: bool = False) -> int:
    import datetime
    if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", slug):
        print(f"waymark: slug must be lowercase kebab-case: {slug}", file=sys.stderr)
        return 2
    folder = root / "handoffs" / f"{datetime.date.today().isoformat()}-{slug}"
    if folder.exists():
        print(f"waymark: already exists: {folder}", file=sys.stderr)
        return 2
    created = []
    guide = root / "handoffs" / "GUIDE.md"
    if not guide.exists():
        guide.parent.mkdir(parents=True, exist_ok=True)
        guide.write_text(HANDOFFS_GUIDE, encoding="utf-8", newline="\n")
        created.append(guide)
    ignore = root / "handoffs" / ".gitignore"
    if not ignore.exists():
        ignore.write_text(".runs/\n", encoding="utf-8", newline="\n")
        created.append(ignore)
    folder.mkdir()
    head = git_lines(root, "rev-parse", "--short", "HEAD")
    rel = folder.relative_to(root).as_posix()
    (folder / "BRIEF.md").write_text(BRIEF_TEMPLATE.format(
        sender=sender, agent=agent, base=head[0].strip() if head else "none", folder=rel,
        title=slug.replace("-", " ").capitalize()).replace(
            "status: open\n", "status: open\nisolate: true\n" if isolate else "status: open\n"),
        encoding="utf-8", newline="\n")
    created.append(folder / "BRIEF.md")
    for p in created:
        print(p.relative_to(root).as_posix())
    then = f", then `handoff open {folder.name}`" if isolate else ""
    print(f"\nNext: fill in the brief, set Now's waiting to `{rel}/`, run check, and commit{then} before starting {agent}.")
    return 0


def find_handoff(ws, name: str):
    target = [h for h in handoffs(ws) if h.folder.name == Path(name).name or h.folder.name.endswith("-" + Path(name).name)]  # M5: slug alone works
    if not target:
        print(f"waymark: no hand-off named {name} under handoffs/", file=sys.stderr)
    return target[0] if target else None


def handoff_verify(root: Path, name: str) -> int:
    ws = Workspace(root)
    if ws.agents is None:
        return report(ws, ws.findings)
    h = find_handoff(ws, name)
    if h is None:
        return 2
    findings = check_handoff(ws, h)
    rec = isolation_record(h)
    if rec and Path(rec["snapshot"]).is_dir():
        changed = changes_since(Path(rec["snapshot"]), rec["snapshot_base"])
    else:
        changed = changed_since_brief(ws, h) or []
    for f in findings:
        print(f.line())
    errors = sum(f.level == "error" for f in findings)
    print(f"Hand-off {h.rel}: {errors} errors, {len(findings) - errors} warnings")
    if changed:
        print("Changed since the brief was committed:")
        for p in changed:
            print(f"  {p}")
    return 1 if errors else 0


def _refuse(msg: str) -> int:
    print(f"waymark: {msg}", file=sys.stderr)
    return 2


def _git(root: Path, *args, **kw):
    return subprocess.run(["git", "-C", str(root), "-c", "core.quotePath=false", *args],
                          capture_output=True, check=True, **kw).stdout


def handoff_open(root: Path, name: str, diff_base: str = None) -> int:
    """Make the snapshot an isolated hand-off runs in: the brief's commit, minus every Delegate: no path,
    as a new one-commit repo beside the workspace, so no private blob or file name reaches it."""
    ws = Workspace(root)
    if ws.agents is None:
        return report(ws, ws.findings)
    h = find_handoff(ws, name)
    if h is None:
        return 2
    if h.brief.get("isolate") != "true":
        return _refuse(f"{h.rel}/BRIEF.md does not set 'isolate: true'")
    if h.brief.get("status") != "open":
        return _refuse(f"{h.rel} is not open")
    commit = brief_commit(ws, h)
    if commit is None:
        return _refuse(f"commit {h.rel}/BRIEF.md first")
    if git_lines(root, "status", "--porcelain=v1", "-z"):
        return _refuse("the working tree has uncommitted changes; commit them first")
    private = private_paths(ws)
    if "" in private:
        return _refuse("the Map marks the whole workspace Delegate: no")
    if isolation_record(h):
        return _refuse(f"{h.rel} is already open; see {h.rel}/.runs/isolate.json")
    snap = root.parent / ".waymark-isolated" / f"{root.name}-{h.folder.name}"
    if snap.exists():
        return _refuse(f"already exists: {snap}")
    excludes = [f":(exclude,icase){p.rstrip('/')}" for p in private]
    try:
        tar = _git(root, "archive", "--format=tar", commit, "--", ".", *excludes)
        diff = _git(root, "diff", f"{diff_base}..{commit}", "--", ".", *excludes) if diff_base else None
    except (OSError, subprocess.CalledProcessError) as e:
        return _refuse(f"git failed: {getattr(e, 'stderr', b'').decode('utf-8', 'replace').strip() or e}")
    snap.mkdir(parents=True)
    with tarfile.open(fileobj=io.BytesIO(tar)) as t:
        t.extractall(snap, **({"filter": "data"} if hasattr(tarfile, "data_filter") else {}))
    if diff is not None:
        (snap / h.rel / "base.diff").write_bytes(diff)
    (snap / ISOLATED_MARKER).write_text(f"snapshot of {commit} for {h.rel}\n", encoding="utf-8", newline="\n")
    ident = ["-c", "user.name=waymark", "-c", "user.email=waymark@localhost", "-c", "commit.gpgsign=false"]
    _git(snap, "init", "-q")
    _git(snap, "add", "-A")
    _git(snap, *ident, "commit", "-q", "-m", f"waymark snapshot of {commit[:12]} for {h.rel}")
    base = _git(snap, "rev-parse", "HEAD").decode().strip()
    runs = h.folder / ".runs"
    runs.mkdir(exist_ok=True)
    rec = {"snapshot": str(snap), "brief_commit": commit, "snapshot_base": base, "diff_base": diff_base}
    (runs / "isolate.json").write_text(json.dumps(rec, indent=2) + "\n", encoding="utf-8", newline="\n")
    settings = runs / "agy-settings.json"
    # Commands run in agy's sandbox without asking; leaving it needs an approval a headless run can't give, so it
    # is denied (L1: under Auto mode or --dangerously-skip-permissions, BypassSandbox ignored every deny rule).
    agy = {"agentMode": "", "toolPermission": "proceed-in-sandbox",
           "permissions": {"deny": [f"read_file({root.as_posix()})"]}}
    settings.write_text(json.dumps(agy) + "\n", encoding="utf-8", newline="\n")
    print(f"Snapshot: {snap}")
    print(f"  one commit of {commit[:12]}, without: {', '.join(private) or 'nothing (no Delegate: no rows)'}")
    if diff is not None:
        print(f"  with {h.rel}/base.diff ({diff_base}..{commit[:12]})")
    print("Start the delegate with its working folder set to the snapshot.")
    print(f'For agy: agy --sandbox --mode accept-edits --settings "{settings}" ... (never --dangerously-skip-permissions).')
    print("  Check the run's result event: denied_actions lists anything it tried outside the sandbox.")
    print(f"Then: handoff verify {h.folder.name}, and handoff land {h.folder.name}.")
    return 0


def _force_remove(func, path, _exc):
    os.chmod(path, stat.S_IWRITE)  # git marks its object files read-only on Windows
    func(path)


def handoff_land(root: Path, name: str, remove: bool = False) -> int:
    """Copy the snapshot's changed files that are inside may_write back into this checkout."""
    ws = Workspace(root)
    if ws.agents is None:
        return report(ws, ws.findings)
    h = find_handoff(ws, name)
    if h is None:
        return 2
    rec = isolation_record(h)
    if not rec:
        return _refuse(f"{h.rel} was not opened with 'handoff open'")
    snap = Path(rec["snapshot"])
    if not snap.is_dir():
        return _refuse(f"snapshot not found: {snap}")
    scopes, landed, left = path_list(h.brief.get("may_write")), [], []
    for path in changes_since(snap, rec["snapshot_base"]):
        src = snap / path
        if allowed(path, scopes) and src.is_file():
            dst = root / path
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)
            landed.append(path)
        elif not path.startswith(h.rel + "/.runs/"):
            left.append((path, "outside may_write" if not allowed(path, scopes) else "deleted in the snapshot"))
    print(f"Landed {len(landed)} files from {snap}:")
    for p in landed:
        print(f"  {p}")
    for p, why in left:
        print(f"  not landed: {p} ({why})")
    if remove:
        shutil.rmtree(snap, **({"onexc": _force_remove} if sys.version_info >= (3, 12) else {"onerror": _force_remove}))
        print("Snapshot removed.")
    print("Review the landed files, then commit them.")
    return 0


# ---- fixes, upgrade, hook (N1)

GENERATED_MARKER = "<!-- waymark:generated -->"
HOOK_MARKER = "# waymark pre-commit"
URI_SCHEME = re.compile(r"^[A-Za-z][A-Za-z0-9+.-]*:")
VERSION_RE = re.compile(r'^VERSION\s*=\s*["\']([^"\']+)["\']', re.M)

PRE_COMMIT_HOOK = """\
#!/bin/sh
# waymark pre-commit
set -e
SCRIPT="tools/waymark.py"
if [ ! -f "$SCRIPT" ]; then
  echo "waymark pre-commit: $SCRIPT not found" >&2
  exit 1
fi
if python3 -c "import sys; sys.exit(0 if sys.version_info[0] >= 3 else 1)" >/dev/null 2>&1; then
  exec python3 "$SCRIPT" check
elif python -c "import sys; sys.exit(0 if sys.version_info[0] >= 3 else 1)" >/dev/null 2>&1; then
  exec python "$SCRIPT" check
elif py -3 -c "import sys; sys.exit(0 if sys.version_info[0] >= 3 else 1)" >/dev/null 2>&1; then
  exec py -3 "$SCRIPT" check
else
  echo "waymark pre-commit: no working Python 3 found (tried python3, python, py -3)" >&2
  exit 1
fi
"""


def _index_filename(fields: dict) -> str:
    raw = fields.get("index", "index.md")
    if isinstance(raw, str):
        clean = _norm_rel_segment(raw)
        if clean and ".." not in clean.split("/"):
            return clean
    return "index.md"


def _first_h1(body: str) -> str:
    fenced = False
    for line in body.split("\n"):
        if FENCE.match(line):
            fenced = not fenced
            continue
        if not fenced and line.startswith("# "):
            title = line[2:].strip()
            if title:
                return title
    return ""


def _render_shelf_index(ws: Workspace, row: MapRow):
    """Return (index_path, expected_text, has_items) or None if guide is invalid."""
    fields, _ = ws.guides[row.path]
    if fields.get("form") != "shelf":
        return None
    pattern = fields.get("records")
    statuses = fields.get("statuses")
    if not isinstance(pattern, str) or not pattern.strip():
        return None
    if not (isinstance(statuses, list) and statuses and all(isinstance(s, str) and s for s in statuses)):
        return None
    base = ws.root / row.path
    if not base.is_dir():
        return None
    index_name = _index_filename(fields)
    extra_set = set()
    if isinstance(fields.get("extra"), list):
        for e in fields["extra"]:
            if isinstance(e, str):
                clean = _norm_rel_segment(e)
                if clean:
                    extra_set.add(clean)

    by_status = {s: [] for s in statuses}
    closed = set(fields["closed"]) if isinstance(fields.get("closed"), list) else None
    first_open = None  # first record in file order whose status isn't closed (F5)
    has_items = False
    for f in sorted(base.glob(_norm_rel_segment(pattern))):
        if not f.is_file():
            continue
        rel_in_area = f.relative_to(base).as_posix()
        if any(seg.startswith(".") for seg in rel_in_area.split("/")):
            continue
        if rel_in_area in ("GUIDE.md", index_name) or rel_in_area in extra_set:
            continue
        has_items = True
        try:
            text = read_text(f)
        except (OSError, UnicodeDecodeError):
            continue
        rec, body, problem = parse_frontmatter(text)
        if problem:
            continue
        status = rec.get("status")
        if status not in by_status:
            continue
        title = _first_h1(body) or f.stem
        due_raw = rec.get("due")
        due = due_raw.strip() if isinstance(due_raw, str) and DATE.fullmatch(due_raw.strip()) else ""
        by_status[status].append((due, rel_in_area, title))
        if closed is not None and first_open is None and status not in closed:
            first_open = (rel_in_area, title)

    lines = [GENERATED_MARKER, "# Index"]
    if first_open:
        lines += ["", f"Next: [{first_open[1]}]({quote(first_open[0], safe='/')}) (first record in file order "
                      "that isn't closed)"]
    for status in statuses:
        items = by_status[status]
        if not items:
            continue
        items.sort(key=lambda item: (0 if item[0] else 1, item[0], item[1]))
        lines.append("")
        lines.append(f"## {status}")
        for due, rel_in_area, title in items:
            link_target = quote(rel_in_area, safe="/")
            suffix = f" (due {due})" if due else ""
            lines.append(f"- [{title}]({link_target}){suffix}")
    return base / index_name, "\n".join(lines) + "\n", has_items


def _render_instanced_pipeline_index(ws: Workspace, row: MapRow, states_by_unit: dict):
    """Return (index_path, expected_text, has_items) or None if guide is invalid."""
    fields, body = ws.guides[row.path]
    if fields.get("form") != "pipeline":
        return None
    _, problem = parse_stages(body)
    if problem:
        return None
    base = ws.root / row.path
    if not base.is_dir():
        return None
    index_name = _index_filename(fields)
    units = pipeline_units(ws, row)
    lines = [GENERATED_MARKER, "# Index"]
    if units:
        lines.append("")
        for unit in units:
            unit_rel = norm_rel(ws.rel(unit))
            states = states_by_unit.get(unit_rel, [])
            pending = next((st for st in states if st.state != "done"), None)
            summary = f"{pending.name} {pending.state}" if pending is not None else "all stages done"
            name = unit.name
            link_target = quote(name, safe="") + "/"
            lines.append(f"- [{name}]({link_target}): {summary}")
    return base / index_name, "\n".join(lines) + "\n", bool(units)


def _index_targets(ws: Workspace) -> list:
    """Return [(index_path, expected_text, has_items)] for all shelves and instanced pipelines."""
    states_by_unit = {}
    for st in pipeline_states(ws):
        states_by_unit.setdefault(st.unit, []).append(st)
    targets = []
    for row in ws.agents.map:
        if row.path not in ws.guides:
            continue
        if row.form == "shelf":
            item = _render_shelf_index(ws, row)
            if item is not None:
                targets.append(item)
        elif row.form == "pipeline" and row.instanced:
            item = _render_instanced_pipeline_index(ws, row, states_by_unit)
            if item is not None:
                targets.append(item)
    return targets


def check_w405(ws: Workspace) -> list[Finding]:
    """W405: generated index missing (when area has items) or out of date."""
    findings = []
    for index_path, expected, has_items in _index_targets(ws):
        rel = ws.rel(index_path)
        if index_path.is_file():
            try:
                current = read_text(index_path)
            except (OSError, UnicodeDecodeError):
                continue
            if current.split("\n", 1)[0] != GENERATED_MARKER:
                continue  # hand-written index: never warn or touch
            if current != expected:
                findings.append(warning(rel, "W405", "generated index is out of date (run 'check --fix')"))
        elif not index_path.exists() and has_items:
            findings.append(warning(rel, "W405", "generated index is missing (run 'check --fix')"))
    return findings


def fix_workspace(root: Path, out=None) -> list:
    """Apply safe fixes (generated indexes). Return workspace-relative paths fixed."""
    ws = Workspace(root)
    if ws.agents is None:
        return []
    fixed = []
    for index_path, expected, has_items in _index_targets(ws):
        if index_path.is_file():
            try:
                current = read_text(index_path)
            except (OSError, UnicodeDecodeError):
                continue
            if current.split("\n", 1)[0] != GENERATED_MARKER:
                continue  # hand-written: never touch
            if current == expected:
                continue
        elif index_path.exists() or not has_items:
            continue
        index_path.parent.mkdir(parents=True, exist_ok=True)
        index_path.write_text(expected, encoding="utf-8", newline="\n")
        rel = ws.rel(index_path)
        fixed.append(rel)
        if out is not None:
            print(f"fixed {rel}", file=out)
    return fixed


def check_w402(ws: Workspace) -> list[Finding]:
    """W402: a later pipeline stage is done while an earlier ungated stage isn't."""
    findings = []
    by_unit = {}
    for st in pipeline_states(ws):
        by_unit.setdefault(st.unit, []).append(st)
    for states in by_unit.values():
        for i, st in enumerate(states):
            if st.gate or st.state == "done":
                continue
            later_done = [s for s in states[i + 1:] if s.state == "done"]
            if later_done:
                findings.append(warning(
                    ws.rel(st.folder),
                    "W402",
                    f"stage is {st.state}, but later stage '{later_done[0].name}' is already done",
                ))
    return findings


def _strip_inline_code(line: str) -> str:
    out = []
    i, n = 0, len(line)
    while i < n:
        if line[i] == "`":
            j = i
            while j < n and line[j] == "`":
                j += 1
            ticks = line[i:j]
            end = line.find(ticks, j)
            while end != -1:
                before_ok = (end == j) or (line[end - 1] != "`")
                after_ok = (end + len(ticks) == n) or (line[end + len(ticks)] != "`")
                if before_ok and after_ok:
                    break
                end = line.find(ticks, end + 1)
            if end != -1:
                i = end + len(ticks)
                continue
            out.append(ticks)
            i = j
        else:
            out.append(line[i])
            i += 1
    return "".join(out)


def _extract_link_targets(line: str) -> list:
    """Return raw link targets from `[text](target)` on one line (outside inline code)."""
    clean = _strip_inline_code(line)
    targets = []
    i, n = 0, len(clean)
    while i < n:
        lb = clean.find("[", i)
        if lb == -1:
            break
        rb = clean.find("]", lb + 1)
        if rb == -1:
            break
        # If another '[' appears before ']', start from the inner '['.
        inner_lb = clean.find("[", lb + 1, rb)
        if inner_lb != -1:
            i = inner_lb
            continue
        if rb + 1 >= n or clean[rb + 1] != "(":
            i = rb + 1
            continue
        # Scan balanced parentheses for the link destination.
        pos = rb + 2
        depth = 1
        while pos < n and depth > 0:
            ch = clean[pos]
            if ch == "\\" and pos + 1 < n:
                pos += 2
                continue
            if ch == "(":
                depth += 1
            elif ch == ")":
                depth -= 1
            pos += 1
        if depth != 0:
            i = rb + 2
            continue
        raw = clean[rb + 2:pos - 1].strip()
        i = pos
        if not raw:
            continue
        if raw.startswith("<"):
            gt = raw.find(">")
            if gt != -1:
                raw = raw[1:gt].strip()
        else:
            m = re.match(r'^(\S+)\s+["\'\(]', raw)
            if m:
                raw = m.group(1)
        if raw:
            targets.append(raw)
    return targets


def _link_check_files(ws: Workspace) -> list:
    candidates = []
    for name in ("AGENTS.md", "LOG.md"):
        p = ws.root / name
        if p.is_file():
            candidates.append(p)
    candidates.extend(_managed_guides(ws))
    handoffs_dir = ws.root / "handoffs"
    if handoffs_dir.is_dir():
        handoff_files = []
        try:
            children = sorted(handoffs_dir.iterdir(), key=lambda p: p.name)
        except OSError:
            children = []
        for child in children:
            if child.is_dir() and not child.name.startswith("."):
                for fname in ("BRIEF.md", "RESULT.md", "REVIEW.md"):
                    p = child / fname
                    if p.is_file():
                        handoff_files.append(p)
        if handoff_files:
            rels = [ws.rel(p) for p in handoff_files]
            ignored = _git_ignored(ws.root, rels)
            candidates.extend(p for p, r in zip(handoff_files, rels) if r not in ignored)
    seen = set()
    out = []
    for p in sorted(candidates, key=lambda x: ws.rel(x)):
        rel = ws.rel(p)
        if rel not in seen:
            seen.add(rel)
            out.append(p)
    return out


def check_w406(ws: Workspace) -> list[Finding]:
    """W406: broken relative markdown link in a special file."""
    findings = []
    for path in _link_check_files(ws):
        rel = ws.rel(path)
        try:
            text = read_text(path)
        except (OSError, UnicodeDecodeError):
            continue
        fenced = False
        for lineno, line in enumerate(text.split("\n"), start=1):
            if FENCE.match(line):
                fenced = not fenced
                continue
            if fenced:
                continue
            for raw in _extract_link_targets(line):
                if raw.startswith("#") or raw.startswith("//") or URI_SCHEME.match(raw):
                    continue
                target = unquote(raw.split("#", 1)[0])
                if not target:
                    continue
                if not (path.parent / target).exists():
                    findings.append(warning(f"{rel}:{lineno}", "W406", f"broken link '{raw}'"))
    return findings


def check_w410(ws: Workspace) -> list[Finding]:
    """W410: a shelf record is past its due date and not closed."""
    findings = []
    today = date.today()
    for row in ws.agents.map:
        if row.form != "shelf" or row.path not in ws.guides:
            continue
        g = ws.guides[row.path][0]
        closed = set(g["closed"]) if isinstance(g.get("closed"), list) else set()
        for f, rec, problem in shelf_records(ws, row):
            if problem:
                continue
            status = rec.get("status")
            if status in closed:
                continue
            due_raw = rec.get("due")
            if not isinstance(due_raw, str):
                continue
            due_s = due_raw.strip()
            if not DATE.fullmatch(due_s):
                continue
            try:
                due_date = date.fromisoformat(due_s)
            except ValueError:
                continue
            if due_date < today:
                findings.append(warning(ws.rel(f), "W410", f"past due date {due_s} (status '{status}')"))
    return findings


CHECKS.extend([check_w402, check_w405, check_w406, check_w410])


def _version_key(ver: str):
    """Compare version strings by their integer parts (pre-releases sort before the matching release)."""
    m = re.match(r"^\s*(\d+(?:\.\d+)*)(.*)$", ver)
    if not m:
        return None
    nums = tuple(int(x) for x in m.group(1).split("."))
    rest = m.group(2).strip()
    if not rest:
        return (nums, 1, ())
    rest_nums = tuple(int(x) for x in re.findall(r"\d+", rest))
    return (nums, 0, rest_nums)


def _read_script_version(path: Path):
    try:
        text = read_text(path)
    except (OSError, UnicodeDecodeError):
        return None
    m = VERSION_RE.search(text)
    return m.group(1) if m else None


def cmd_upgrade(workspace=None, out=None, err=None) -> int:
    out = sys.stdout if out is None else out
    err = sys.stderr if err is None else err
    root = _find_workspace(workspace)
    if root is None:
        if workspace is not None:
            print(f"waymark: not a workspace (no AGENTS.md): {Path(workspace).resolve()}", file=err)
        else:
            print("waymark: not inside a workspace (no AGENTS.md found); pass --workspace DIR", file=err)
        return 2
    src = Path(__file__).resolve()
    dst = root / "tools" / "waymark.py"
    if not dst.is_file():
        print(f"waymark: no tools/waymark.py found in {root}", file=err)
        return 2
    if _is_same_file(src, dst):
        print("waymark: running script is already the workspace's tools/waymark.py", file=err)
        return 2
    ws_ver = _read_script_version(dst)
    if ws_ver is None:
        print("waymark: could not read VERSION from workspace tools/waymark.py", file=err)
        return 2
    run_key = _version_key(VERSION)
    ws_key = _version_key(ws_ver)
    if run_key is None or ws_key is None:
        print(f"waymark: could not compare versions '{ws_ver}' and '{VERSION}'", file=err)
        return 2
    if run_key > ws_key:
        shutil.copy2(src, dst)
        print(f"upgraded {ws_ver} -> {VERSION}", file=out)
        return 0
    if run_key == ws_key:
        print("up to date", file=out)
        return 0
    print(f"waymark: workspace tools/waymark.py ({ws_ver}) is newer than running script ({VERSION}); refusing to downgrade",
          file=err)
    return 2


def cmd_hook_install(workspace=None, out=None, err=None) -> int:
    out = sys.stdout if out is None else out
    err = sys.stderr if err is None else err
    root = _find_workspace(workspace)
    if root is None:
        if workspace is not None:
            print(f"waymark: not a workspace (no AGENTS.md): {Path(workspace).resolve()}", file=err)
        else:
            print("waymark: not inside a workspace (no AGENTS.md found); pass --workspace DIR", file=err)
        return 2
    if not _has_git(root):
        print(f"waymark: not a git repository: {root}", file=err)
        return 2
    try:
        hp = subprocess.run(
            ["git", "-C", str(root), "config", "--get", "core.hooksPath"],
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            check=False,
        )
    except OSError as exc:
        print(f"waymark: git is required to install hook ({exc})", file=err)
        return 2
    if hp.returncode == 0 and hp.stdout.decode("utf-8", "replace").strip():
        hooks_path = hp.stdout.decode("utf-8", "replace").strip()
        print(f"waymark: core.hooksPath is set ({hooks_path}); refusing to install .git/hooks/pre-commit", file=err)
        return 2

    git_dir = root / ".git"
    try:
        gd = subprocess.run(
            ["git", "-C", str(root), "rev-parse", "--git-dir"],
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            check=False,
        )
        if gd.returncode == 0:
            raw_gd = gd.stdout.decode("utf-8", "replace").strip()
            if raw_gd:
                p = Path(raw_gd)
                git_dir = p if p.is_absolute() else (root / p)
    except OSError:
        pass

    hook_path = git_dir / "hooks" / "pre-commit"
    if hook_path.exists():
        if not hook_path.is_file():
            print(f"waymark: {hook_path} exists and is not a file", file=err)
            return 2
        try:
            existing = read_text(hook_path)
        except (OSError, UnicodeDecodeError) as exc:
            print(f"waymark: cannot read existing pre-commit hook ({exc})", file=err)
            return 2
        if not any(line.strip() == HOOK_MARKER for line in existing.splitlines()):
            print("waymark: an existing pre-commit hook without '# waymark pre-commit' is present; refusing to overwrite",
                  file=err)
            return 2

    hook_path.parent.mkdir(parents=True, exist_ok=True)
    hook_path.write_text(PRE_COMMIT_HOOK, encoding="utf-8", newline="\n")
    try:
        hook_path.chmod(hook_path.stat().st_mode | 0o111)
    except OSError:
        pass
    try:
        display = hook_path.relative_to(root).as_posix()
    except ValueError:
        display = str(hook_path)
    print(f"installed {display}", file=out)
    return 0


# ---------------------------------------------------------------- plug-ins and launchers (T10)
# A guide's `check` and `pending` are argv lists; "{python}" is the interpreter running Waymark.
# Lantern's own lint plugs in as: check: ["{python}", "tools/lint_wiki.py"]

LAUNCHER = re.compile(r"`([^`]*GUIDE\.md)`,?\s+section\s+`#*\s*([^`]+)`")


def area_argv(ws, row, key):
    """(argv, problem) for a guide's command key; (None, None) when the key is absent."""
    value = ws.guides.get(row.path, ({}, ""))[0].get(key)
    if value is None or (is_isolated(ws) and any(p.startswith(row.path) for p in private_paths(ws))):
        return None, None  # in a snapshot, an area holding private paths can't run its own commands
    if isinstance(value, list) and value and all(isinstance(a, str) and a for a in value):
        return [sys.executable if a == "{python}" else a for a in value], None
    return None, f"'{key}' must be a JSON list of strings, e.g. [\"{{python}}\", \"tools/lint.py\"]"


def run_argv(ws, argv, timeout=300):
    """(exit code or None, combined output). Runs from the workspace root, never through a shell."""
    import subprocess
    try:
        p = subprocess.run(argv, cwd=ws.root, capture_output=True, text=True, timeout=timeout)
        return p.returncode, (p.stdout or "") + (p.stderr or "")
    except (OSError, subprocess.TimeoutExpired) as e:
        return None, str(e)


def check_area_commands(ws) -> list:
    """E208: an area's own check command exits non-zero (its last 20 output lines are shown)."""
    findings = []
    for row in ws.agents.map:
        if row.path not in ws.guides:
            continue
        guide = ws.rel(ws.root / row.path / "GUIDE.md")
        argv, problem = area_argv(ws, row, "check")
        if problem:
            findings.append(error(guide, "E205", problem))
        elif argv:
            code, out = run_argv(ws, argv)
            if code != 0:
                tail = "".join("\n    " + line for line in out.strip().splitlines()[-20:])
                findings.append(error(guide, "E208", f"area check exited {code}{tail}"))
    return findings


def check_launchers(ws) -> list:
    """W413: a skill launcher points at a GUIDE file or procedure section that doesn't exist."""
    findings = []
    for skills in (".claude/skills", ".agents/skills"):
        for launcher in sorted((ws.root / skills).glob("*/SKILL.md")):
            for path, section in LAUNCHER.findall(read_text(launcher)):
                guide = ws.root / norm_dir(path)
                headings = {h.strip().lower() for h in re.findall(r"^#{2,4} (.+)$", read_text(guide), re.M)} \
                    if guide.is_file() else set()
                if not guide.is_file():
                    findings.append(warning(ws.rel(launcher), "W413", f"points at `{path}`, which doesn't exist"))
                elif section.strip().lower() not in headings:
                    findings.append(warning(ws.rel(launcher), "W413", f"`{path}` has no section '{section.strip()}'"))
    return findings


CHECKS.extend([check_area_commands, check_launchers])


# ---- migrate plan (N2)

MIGRATE_STAGE_RE = re.compile(r"^\d\d-[A-Za-z0-9][A-Za-z0-9_-]*$")
MIGRATE_CODE_SUFFIXES = (".py", ".js", ".ts", ".rs", ".go", ".java")
MIGRATE_PACKAGE_FILES = frozenset({"package.json", "pyproject.toml"})
MIGRATE_POOL_INPUTS = frozenset({"raw", "inputs", "sources"})
CHECKLIST_ITEM = re.compile(r"^\s*[-*] \[[ xX]\] ", re.M)
MIGRATE_ENTRY_FILES = ("AGENTS.md", "CLAUDE.md", "GEMINI.md", "README.md")


def _classify_migrate_folder(folder: Path) -> tuple[str, str]:
    """Classify one top-level folder using first-match-wins migration rules."""
    # Rule 1: code or package file anywhere (excluding dot-folders)
    for dirpath, dirnames, filenames in os.walk(folder):
        dirnames[:] = [d for d in sorted(dirnames) if not d.startswith(".")]
        cur = Path(dirpath)
        for name in sorted(filenames):
            low = name.lower()
            if low in MIGRATE_PACKAGE_FILES or low.endswith(MIGRATE_CODE_SUFFIXES):
                rel = (cur / name).relative_to(folder).as_posix()
                return "-", f"contains code or package file ({rel})"

    # Rule 2: most direct non-dot children are NN-name folders
    try:
        direct = sorted((p for p in folder.iterdir() if not p.name.startswith(".")), key=lambda p: p.name)
    except OSError:
        direct = []
    stage_dirs = [p for p in direct if p.is_dir() and MIGRATE_STAGE_RE.fullmatch(p.name)]
    if direct and len(stage_dirs) * 2 > len(direct):
        return "pipeline", f"most direct children are NN-name folders ({len(stage_dirs)}/{len(direct)})"

    # Rule 3: holds a raw/, inputs/ or sources/ folder plus another folder
    subdirs = [p.name for p in direct if p.is_dir()]
    pool_inputs = [d for d in subdirs if d.lower() in MIGRATE_POOL_INPUTS]
    if pool_inputs and len(subdirs) >= 2:
        return "pool", f"holds `{pool_inputs[0]}/` plus another folder"

    # Rule 4: >= 3 .md files and at least half carry frontmatter with status:
    md_files = []
    for dirpath, dirnames, filenames in os.walk(folder):
        dirnames[:] = [d for d in sorted(dirnames) if not d.startswith(".")]
        cur = Path(dirpath)
        for name in sorted(filenames):
            if not name.startswith(".") and name.lower().endswith(".md"):
                md_files.append(cur / name)
    if len(md_files) >= 3:
        with_status = 0
        for p in md_files:
            try:
                text = read_text(p)
            except (OSError, UnicodeDecodeError):
                continue
            fields, _, problem = parse_frontmatter(text)
            if problem is None and "status" in fields and str(fields["status"]).strip() != "":
                with_status += 1
        if with_status * 2 >= len(md_files):
            return "shelf", f"{len(md_files)} .md files, {with_status} with status: frontmatter"

    # Rule 5: fallback; a markdown checklist hints at a shelf with one record per item (F1)
    for p in md_files:
        try:
            items = len(CHECKLIST_ITEM.findall(read_text(p)))
        except (OSError, UnicodeDecodeError):
            continue
        if items >= 3:
            return "-", (f"unclear: decide; `{p.relative_to(folder).as_posix()}` has a {items}-item checklist, "
                         "which could become a shelf with one record per item")
    return "-", "unclear: decide"


def _render_migration_plan(target: Path) -> str:
    try:
        top_dirs = sorted(
            (p for p in target.iterdir() if p.is_dir() and not p.name.startswith(".")),
            key=lambda p: p.name,
        )
    except OSError:
        top_dirs = []

    if top_dirs and _has_git(target):
        ignored = _git_ignored(target, [f"{p.name}/" for p in top_dirs])
        top_dirs = [p for p in top_dirs if p.name not in ignored]

    root_stages = [p for p in top_dirs if MIGRATE_STAGE_RE.fullmatch(p.name)]
    root_stage_names = {p.name for p in root_stages}

    rows = []
    if root_stages:
        listed = ", ".join(f"{p.name}/" for p in root_stages)
        rows.append(("./", "pipeline", f"root has NN-name folders ({listed})"))
    for d in top_dirs:
        if d.name in root_stage_names or f"{d.name}/" in BUILT_IN_AREAS:
            continue  # built-in areas (handoffs/, tools/) never get a Map row (dogfood D8)
        form, reason = _classify_migrate_folder(d)
        rows.append((f"{d.name}/", form, reason.replace("|", "/")))
        if form == "pool":  # inputs are usually the user's originals: propose keeping them from delegates (F1)
            for sub in sorted(c.name for c in d.iterdir() if c.is_dir() and c.name.lower() in MIGRATE_POOL_INPUTS):
                rows.append((f"{d.name}/{sub}/", "-", "pool inputs: readonly; Delegate no if they are private"))

    entry_lines = []
    for name in MIGRATE_ENTRY_FILES:
        p = target / name
        if p.is_file():
            try:
                nlines = len(read_text(p).splitlines())
            except (OSError, UnicodeDecodeError):
                nlines = 0
            entry_lines.append(f"- `{name}` ({nlines} lines)")
    if not entry_lines:
        entry_lines.append("- None.")

    today = date.today().isoformat()
    folder_name = target.name or "Workspace"
    draft_agents = TEMPLATES["AGENTS.md"].format(
        name=folder_name,
        purpose=f"Workspace for {folder_name}.",
        today=today,
    )
    for path, form, reason in rows:
        private = reason.startswith("pool inputs")
        draft_agents = _append_map_row(draft_agents, f"| `{path}` | {form} | "
                                       f"{'readonly: <what it holds>' if private else '<what it holds>'} | "
                                       f"{'no' if private else 'yes'} |")
    if rows:  # dogfood D9: a draft with areas shouldn't still say "add the first area"
        draft_agents = draft_agents.replace(
            "- next: add the first area with `python tools/waymark.py new area <path> --form <form>`",
            "- next: <the next step, naming the file it will produce>")

    lines = [
        f"# Migration plan: {folder_name}",
        "",
        "Generated by `waymark migrate plan`. Edit this plan and get user approval before moving files.",
        "",
        "## Folders",
        "| Path | Suggested form | Reason |",
        "|---|---|---|",
    ]
    for path, form, reason in rows:
        lines.append(f"| `{path}` | {form} | {reason} |")

    lines.extend([
        "",
        "## Entry files found",
        *entry_lines,
        "",
        "## Draft AGENTS.md",
        "```markdown",
        draft_agents.rstrip("\n"),
        "```",
        "",
        "## Moves",
        "Moves use `git mv` and need the user's approval before anything is changed.",
        "",
        "| Old path | New path | Why |",
        "|---|---|---|",
    ])
    return "\n".join(lines) + "\n"


def cmd_migrate_plan(directory=".", out=None, err=None) -> int:
    out = sys.stdout if out is None else out
    err = sys.stderr if err is None else err
    target = Path(directory).resolve()
    if not target.is_dir():
        print(f"waymark: not a folder: {target}", file=err)
        return 2
    plan_path = target / "migration-plan.md"
    if plan_path.exists():
        print(f"waymark: migration-plan.md already exists in {target}", file=err)
        return 2
    plan_text = _render_migration_plan(target)
    plan_path.write_text(plan_text, encoding="utf-8", newline="\n")
    print("migration-plan.md", file=out)
    return 0


# ---------------------------------------------------------------- CLI

def report(ws: Workspace, findings: list, out=sys.stdout) -> int:
    order = {"error": 0, "warning": 1}
    for f in sorted(findings, key=lambda f: (order[f.level], f.path, f.code)):
        print(f.line(), file=out)
    errors = sum(f.level == "error" for f in findings)
    print(f"Waymark: {errors} errors, {len(findings) - errors} warnings", file=out)
    state = state_lines(ws) if ws.agents is not None else []
    if state:
        print("\nState (derived):", file=out)
        for line in state:
            print(line, file=out)
    if ws.log:
        print("\nLast log entries (LOG.md):", file=out)
        for e in ws.log[-5:]:
            print(f"  {e.date} {e.kind} | {e.summary}", file=out)
    return 1 if errors else 0


def main(argv=None) -> int:
    raw = list(sys.argv[1:] if argv is None else argv)
    if raw and raw[0] == "new":
        rest = raw[1:]
        is_area = (
            bool(rest)
            and rest[0] == "area"
            and not (
                any(a == "--name" or a.startswith("--name=") for a in rest[1:])
                and not any(a == "--form" or a.startswith("--form=") for a in rest[1:])
            )
        )
        if is_area:
            return cmd_new_area(_build_new_area_parser().parse_args(rest[1:]))
        return cmd_new(_build_new_parser().parse_args(rest))

    parser = argparse.ArgumentParser(prog="waymark", description=__doc__.split("\n")[0])
    parser.add_argument("--version", action="version", version=f"waymark {VERSION}")
    sub = parser.add_subparsers(dest="command", required=True)
    p_check = sub.add_parser("check", help="check a workspace")
    p_check.add_argument("workspace", nargs="?", default=".")
    p_check.add_argument("--fix", action="store_true", help="regenerate missing or stale generated indexes before checking")
    sub.add_parser("new", help="create a workspace, or 'new area' to add an area")
    p_up = sub.add_parser("upgrade", help="copy this script over a workspace's older tools/waymark.py")
    p_up.add_argument("--workspace", default=None, help="workspace root (default: search upward from cwd)")
    p_hook = sub.add_parser("hook", help="manage git hooks for a workspace")
    hksub = p_hook.add_subparsers(dest="action", required=True)
    hk_inst = hksub.add_parser("install", help="install a git pre-commit hook that runs waymark check")
    hk_inst.add_argument("--workspace", default=None, help="workspace root (default: search upward from cwd)")
    p_mig = sub.add_parser("migrate", help="plan migrating an existing folder into a Waymark workspace")
    msub = p_mig.add_subparsers(dest="action", required=True)
    m_plan = msub.add_parser("plan", help="inventory a folder and write migration-plan.md (read-only)")
    m_plan.add_argument("dir", nargs="?", default=".", help="folder to inventory (default: current directory)")
    p_hand = sub.add_parser("handoff", help="start or verify a hand-off to another agent")
    hsub = p_hand.add_subparsers(dest="action", required=True)
    h_new = hsub.add_parser("new", help="create handoffs/<date>-<slug>/BRIEF.md")
    h_new.add_argument("slug")
    h_new.add_argument("--to", required=True, help="the delegate, e.g. neon")
    h_new.add_argument("--from", dest="sender", default="lead")
    h_new.add_argument("--isolate", action="store_true", help="run it in a snapshot without the Delegate: no paths")
    h_new.add_argument("--workspace", default=".")
    h_open = hsub.add_parser("open", help="make the snapshot an isolated hand-off runs in")
    h_open.add_argument("name", help="the hand-off folder name")
    h_open.add_argument("--diff-base", default=None, help="also write base.diff from this revision to the brief's commit")
    h_open.add_argument("--workspace", default=".")
    h_land = hsub.add_parser("land", help="copy an isolated hand-off's may_write files back into this checkout")
    h_land.add_argument("name", help="the hand-off folder name")
    h_land.add_argument("--remove", action="store_true", help="delete the snapshot afterwards")
    h_land.add_argument("--workspace", default=".")
    h_ver = hsub.add_parser("verify", help="check one hand-off: result shape, write scope, private paths")
    h_ver.add_argument("name", help="the hand-off folder name")
    h_ver.add_argument("--workspace", default=".")
    args = parser.parse_args(raw)
    if args.command == "upgrade":
        return cmd_upgrade(args.workspace)
    if args.command == "hook" and args.action == "install":
        return cmd_hook_install(args.workspace)
    if args.command == "migrate" and args.action == "plan":
        return cmd_migrate_plan(args.dir)
    root = Path(args.workspace).resolve()
    if not root.is_dir():
        print(f"waymark: not a folder: {root}", file=sys.stderr)
        return 2
    if args.command == "check":
        if args.fix:
            fix_workspace(root, out=sys.stdout)
        ws, findings = run_checks(root)
        return report(ws, findings, out=sys.stdout)
    if args.command == "handoff" and args.action == "new":
        return handoff_new(root, args.slug, args.to, args.sender, args.isolate)
    if args.command == "handoff" and args.action == "verify":
        return handoff_verify(root, args.name)
    if args.command == "handoff" and args.action == "open":
        return handoff_open(root, args.name, args.diff_base)
    if args.command == "handoff" and args.action == "land":
        return handoff_land(root, args.name, args.remove)
    return 2


if __name__ == "__main__":
    sys.exit(main())
