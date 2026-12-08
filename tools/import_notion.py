#!/usr/bin/env python3
"""Import a Notion "Markdown & CSV" export into vault/raw/notion/.

One document snapshot per page, database row page, and database CSV (rendered as a markdown table).
Design: docs/plans/phase-3b.md.

Usage: python tools/import_notion.py <export.zip|folder> [--dry-run] [--vault DIR] [--written FILE]
"""
import csv
import io
import posixpath
import re
import sys
import unicodedata
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import unquote, urlsplit

from importer_core import Entry, ExportError, Item, run

SOURCE = "notion-export"
FOLDER = "notion"

NAME_ID_RE = re.compile(r"^(?:(.+?)\s+)?([0-9a-fA-F]{32})$")
PART_ZIP_RE = re.compile(r"Part-\d+\.zip$", re.IGNORECASE)
NOTION_URL_ID_RE = re.compile(r"(?:^|[-/])([0-9a-fA-F]{32})$")
CODE_RE = re.compile(r"(```.*?```|`[^`\n]*`)", re.S)  # one capture group: split() keeps code at odd indexes
MD_LINK_RE = re.compile(r"(!?)\[([^\]]*)\]\(((?:[^()\n]|\([^()\n]*\))+)\)")


class _ZipChainStream:
    """Binary stream for a zip entry (including inside nested Part-N.zip), closing all handles."""

    def __init__(self, zip_path: Path, chain: tuple):
        self._handles = []
        try:
            zf = zipfile.ZipFile(zip_path)
            self._handles.append(zf)
            for part_name in chain[:-1]:
                part_stream = zf.open(part_name)
                self._handles.append(part_stream)
                zf = zipfile.ZipFile(part_stream)
                self._handles.append(zf)
            self._stream = zf.open(chain[-1])
            self._handles.append(self._stream)
        except Exception:
            self.close()
            raise

    def read(self, size=-1):
        return self._stream.read(size)

    def close(self):
        while self._handles:
            try:
                self._handles.pop().close()
            except Exception:
                pass

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()
        return False


def _normalize_path(raw: str) -> str:
    path = raw.replace("\\", "/")
    while path.startswith("./") or path.startswith("/"):
        path = path[2:] if path.startswith("./") else path[1:]
    return posixpath.normpath(path) if path else path


def _is_page_text(norm_path: str) -> bool:
    """A Notion page (.md) or database (.csv), as opposed to a .md or .csv file attached to a page.

    Pages and databases carry a 32-hex id; an attachment in a page's folder keeps its own name.
    Top-level files are always treated as pages, so an id-less one is still refused by read().
    """
    lower = norm_path.lower()
    if not lower.endswith((".md", ".csv")):
        return False
    stem = posixpath.basename(norm_path).rsplit(".", 1)[0]
    if lower.endswith(".csv") and stem.endswith("_all"):
        stem = stem[:-4]
    return bool(NAME_ID_RE.match(stem)) or "/" not in norm_path


def _add_entry(entries: dict, norm: str, value, where: str):
    if norm in entries:  # e.g. the same path in two Part-N.zip files
        raise ExportError(f"{where}: {norm} appears twice in the export")
    entries[norm] = value


def _ignored(norm_path: str) -> bool:
    if not norm_path:
        return True
    parts = norm_path.split("/")
    return "__MACOSX" in parts or parts[-1] == ".DS_Store"


def _zip_time(info: zipfile.ZipInfo, where: str) -> datetime:
    try:
        return datetime(*info.date_time, tzinfo=timezone.utc)
    except ValueError as e:
        raise ExportError(f"{where}: bad zip timestamp {info.date_time!r} ({e})") from None


def _is_part_zip(norm_path: str) -> bool:
    if not PART_ZIP_RE.search(posixpath.basename(norm_path)):
        return False
    # Never treat a file nested inside an ID-suffixed page folder as an export part.
    parent = posixpath.dirname(norm_path)
    if not parent:
        return True
    return all(not NAME_ID_RE.match(seg) for seg in parent.split("/") if seg)


def _decode_text(raw: bytes, where: str) -> str:
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError as e:
        raise ExportError(f"{where}: not valid UTF-8 ({e})") from None


def _read_zip_entries(zf: zipfile.ZipFile, zip_path: Path, chain: tuple, entries: dict, times: list, label: str):
    for info in zf.infolist():
        if info.is_dir() or info.filename.endswith("/"):
            continue
        norm = _normalize_path(info.filename)
        if _ignored(norm):
            continue
        if _is_part_zip(norm):
            if len(chain) >= 3:
                raise ExportError(f"{label} ({info.filename}): nested zips too deep")
            try:
                with zf.open(info) as part_stream, zipfile.ZipFile(part_stream) as inner:
                    _read_zip_entries(inner, zip_path, (*chain, info.filename), entries, times,
                                      f"{label} -> {info.filename}")
            except (zipfile.BadZipFile, OSError, RuntimeError) as e:
                raise ExportError(f"{label} ({info.filename}): cannot read nested zip ({e})") from None
            continue

        times.append(_zip_time(info, f"{label} ({norm})"))
        if _is_page_text(norm):
            try:
                raw = zf.read(info)
            except (zipfile.BadZipFile, OSError, RuntimeError) as e:
                raise ExportError(f"{label} ({norm}): cannot read file ({e})") from None
            _add_entry(entries, norm, ("text", _decode_text(raw, f"{label} ({norm})")), label)
        else:
            full_chain = (*chain, info.filename)
            _add_entry(entries, norm, ("file", lambda p=zip_path, c=full_chain: _ZipChainStream(p, c)), label)


def _load_export(src: Path):
    """Return (entries, export_at).

    entries maps normalized POSIX path -> ("text", str) for .md/.csv or ("file", opener) otherwise.
    """
    if not src.exists():
        raise ExportError(f"{src}: not found")

    entries = {}
    times = []

    if src.is_dir():
        for path in sorted(src.rglob("*")):
            if not path.is_file():
                continue
            norm = _normalize_path(path.relative_to(src).as_posix())
            if _ignored(norm):
                continue
            if _is_part_zip(norm):
                try:
                    with zipfile.ZipFile(path) as zf:
                        _read_zip_entries(zf, path, (), entries, times, str(path))
                except (zipfile.BadZipFile, OSError, RuntimeError) as e:
                    raise ExportError(f"{path}: cannot read zip ({e})") from None
                continue
            times.append(datetime.fromtimestamp(path.stat().st_mtime, tz=timezone.utc))
            if _is_page_text(norm):
                try:
                    raw = path.read_bytes()
                except OSError as e:
                    raise ExportError(f"{path}: cannot read file ({e})") from None
                _add_entry(entries, norm, ("text", _decode_text(raw, norm)), str(src))
            else:
                _add_entry(entries, norm, ("file", lambda p=path: open(p, "rb")), str(src))
    elif src.is_file():
        try:
            with zipfile.ZipFile(src) as zf:
                _read_zip_entries(zf, src, (), entries, times, str(src))
        except (zipfile.BadZipFile, OSError, RuntimeError) as e:
            raise ExportError(f"{src}: cannot read zip ({e})") from None
    else:
        raise ExportError(f"{src}: not a file or directory")

    if not times:
        raise ExportError(f"{src}: export is empty")
    return entries, max(times)


def _split_name_id(stem: str, norm_path: str, kind: str):
    m = NAME_ID_RE.match(stem)
    if not m:
        raise ExportError(f"{norm_path}: {kind} name has no 32-hex Notion id")
    title = (m.group(1) or "").strip() or "Untitled"
    return title, m.group(2).lower()


def _notion_path(norm_path: str, title: str) -> str:
    parent = posixpath.dirname(norm_path)
    ancestors = []
    for seg in parent.split("/"):
        if not seg:
            continue
        m = NAME_ID_RE.match(seg)
        ancestors.append(((m.group(1) or "").strip() or "Untitled") if m else seg)
    return " / ".join([*ancestors, title])


def _csv_to_markdown(text: str) -> str:
    rows = [r for r in csv.reader(io.StringIO(text, newline="")) if r]
    if not rows:
        return ""
    width = max(len(r) for r in rows)
    if width == 0:
        return ""

    def fmt(row):
        padded = list(row) + [""] * (width - len(row))
        cells = [c.replace("\r\n", "\n").replace("\r", "\n").replace("\n", "<br>").replace("|", "\\|")
                 for c in padded]
        return "| " + " | ".join(cells) + " |"

    lines = [fmt(rows[0]), "| " + " | ".join(["---"] * width) + " |"]
    lines.extend(fmt(r) for r in rows[1:])
    return "\n".join(lines) + "\n"


def _lookup(mapping: dict, path: str):
    if path in mapping:
        return mapping[path]
    nfc = unicodedata.normalize("NFC", path)
    return mapping.get(nfc)


def _rewrite_links(text: str, page_dir: str, path_to_id: dict, files_map: dict):
    attachments = []
    seen_attachments = {}

    def replace(m):
        bang, label, raw_target = m.group(1), m.group(2), m.group(3)
        target = raw_target.strip()
        if target.startswith("<") and target.endswith(">"):
            target = target[1:-1].strip()
        if not target or target.startswith("#"):
            return m.group(0)

        parsed = urlsplit(target)
        if parsed.scheme:
            if parsed.scheme.lower() in ("http", "https"):
                host = (parsed.hostname or "").lower()
                if host == "notion.so" or host.endswith(".notion.so"):
                    url_path = unquote(parsed.path).rstrip("/")
                    m_id = NOTION_URL_ID_RE.search(url_path)
                    if m_id:
                        return f"[{label}](lantern:{m_id.group(1).lower()})"
            return m.group(0)

        rel = unquote(parsed.path).replace("\\", "/")
        if not rel:
            return m.group(0)
        if rel.startswith("/"):
            resolved = posixpath.normpath(rel.lstrip("/"))
        else:
            resolved = posixpath.normpath(posixpath.join(page_dir, rel))
        if resolved.startswith("./"):
            resolved = resolved[2:]

        target_id = _lookup(path_to_id, resolved)
        if target_id is not None:
            return f"[{label}](lantern:{target_id})"

        file_entry = _lookup(files_map, resolved)
        if file_entry is not None:
            key = unicodedata.normalize("NFC", resolved)
            if key not in seen_attachments:
                seen_attachments[key] = len(attachments)
                attachments.append(file_entry)
            return f"{bang}[{label}](lantern-file:{seen_attachments[key]})"

        # Relative link to a Notion page/database that wasn't included in this export.
        lower = resolved.lower()
        if lower.endswith((".md", ".csv")):
            stem = posixpath.basename(resolved)[:-4] if lower.endswith(".csv") else posixpath.basename(resolved)[:-3]
            if lower.endswith(".csv") and stem.endswith("_all"):
                stem = stem[:-4]
            m_id = NAME_ID_RE.match(stem)
            if m_id:
                return f"[{label}](lantern:{m_id.group(2).lower()})"

        return m.group(0)

    # Links inside code blocks and inline code are the page's text, not links: leave them as written.
    parts = CODE_RE.split(text)
    out = [part if i % 2 else MD_LINK_RE.sub(replace, part) for i, part in enumerate(parts)]
    return "".join(out), attachments


def read(export_path):
    """Read a Notion "Markdown & CSV" export zip or folder into document Items."""
    src = Path(export_path)
    entries, export_at = _load_export(src)

    pages = {}       # item_id -> (norm_path, title, text)
    databases = {}   # item_id -> {"regular": (norm_path, title, text), "all": (norm_path, title, text)}
    path_to_id = {}  # norm_path (and NFC) -> item_id
    files_map = {}   # norm_path (and NFC) -> (filename, opener)

    for norm_path in sorted(entries):
        kind, payload = entries[norm_path]
        lower = norm_path.lower()
        base = posixpath.basename(norm_path)
        nfc = unicodedata.normalize("NFC", norm_path)

        if kind == "text" and lower.endswith(".md"):
            title, item_id = _split_name_id(base[:-3], norm_path, "page")
            if item_id in pages:
                raise ExportError(f"{norm_path}: duplicate page id {item_id}")
            pages[item_id] = (norm_path, title, payload)
            path_to_id[norm_path] = item_id
            path_to_id[nfc] = item_id
        elif kind == "text" and lower.endswith(".csv"):
            stem = base[:-4]
            is_all = stem.endswith("_all")
            if is_all:
                stem = stem[:-4]
            title, item_id = _split_name_id(stem, norm_path, "database CSV")
            slot = "all" if is_all else "regular"
            bucket = databases.setdefault(item_id, {})
            if slot in bucket:
                raise ExportError(f"{norm_path}: duplicate database id {item_id}")
            bucket[slot] = (norm_path, title, payload)
            path_to_id[norm_path] = item_id
            path_to_id[nfc] = item_id
        else:
            files_map[norm_path] = (base, payload)
            files_map[nfc] = (base, payload)

    if not pages and not databases:
        raise ExportError(f"{src}: no Notion pages (.md) or databases (.csv) found")

    overlap = set(pages) & set(databases)
    if overlap:
        dup = sorted(overlap)[0]
        raise ExportError(f"{src}: id {dup} appears as both a page and a database")

    records = []
    for item_id, (norm_path, title, text) in pages.items():
        page_dir = posixpath.dirname(norm_path)
        body, attachments = _rewrite_links(text, page_dir, path_to_id, files_map)
        records.append((
            norm_path,
            Item(
                id=item_id,
                title=title,
                kind="document",
                entries=[Entry(item_id, export_at, None, body)],
                header={"notion_path": _notion_path(norm_path, title)},
                attachments=attachments,
            ),
        ))

    for item_id, bucket in databases.items():
        norm_path, title, raw_csv = bucket.get("all") or bucket["regular"]
        body = _csv_to_markdown(raw_csv)
        records.append((
            norm_path,
            Item(
                id=item_id,
                title=title,
                kind="document",
                entries=[Entry(item_id, export_at, None, body)],
                header={"notion_path": _notion_path(norm_path, title)},
            ),
        ))

    records.sort(key=lambda pair: pair[0])
    return [item for _, item in records]


def main(argv=None):
    return run(sys.modules[__name__], argv, 'Import a Notion "Markdown & CSV" export into vault/raw/notion/.')


if __name__ == "__main__":
    sys.exit(main())
