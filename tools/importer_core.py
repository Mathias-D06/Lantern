#!/usr/bin/env python3
"""Shared core for the importers (tools/import_*.py): CLI, validation before any write, redaction,
naming, JSON headers, link and attachment handling, never overwriting, and the report.

An importer module provides:
    SOURCE = "notion-export"             # header value
    FOLDER = "notion"                    # files go to raw/<FOLDER>/YYYY/MM/
    def read(export_path) -> list[Item]  # raises ExportError on any unexpected shape
`read` may instead return (items, notes): notes are extra report lines, such as skipped rows.

Item kinds:
- "chat": entries are messages. A re-run writes only entries after the newest file's
  last_message_id, into a continuation linked by `continues:`.
- "document": a snapshot with exactly one entry (at = export time, speaker None, text = markdown).
  An unchanged page writes nothing; a changed one writes a new snapshot with `previous:`.

In entry text, `[label](lantern:<item id>)` links to another item and `[label](lantern-file:<n>)` to
the item's n-th attachment; the core rewrites both after naming. Design: docs/plans/phase-3b.md.
"""
import argparse
import hashlib
import json
import re
import os
import shutil
import sys
import zipfile
import zlib
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import BinaryIO, Callable, Optional

REPO = Path(__file__).resolve().parent.parent
CONTEXT_MAX = 100
LARGE = 50 * 1024 * 1024  # the hook refuses staged files over this size
TEXT_TYPES = {"md", "txt", "csv"}
PDF_TYPES = {"pdf"}
IMAGE_TYPES = {"png", "jpg", "jpeg", "webp", "tif", "tiff", "bmp"}
AUDIO_TYPES = {"mp3", "m4a", "wav", "ogg", "opus", "flac"}
VIDEO_TYPES = {"mp4", "mov", "mkv", "webm"}
SUPPORTED = TEXT_TYPES | PDF_TYPES | IMAGE_TYPES | AUDIO_TYPES | VIDEO_TYPES
MAX_NAME = 80  # characters in a stored attachment's name, after its "<sha8>-" prefix

# Order matters: private keys span lines, and "Bearer eyJ..." should be one bearer redaction, not a jwt.
SECRETS = [
    ("private-key", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----.*?-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----",
                               re.S)),
    ("api-key", re.compile(r"\bsk-[A-Za-z0-9_-]{20,}|\bsk_(?:live|test)_[A-Za-z0-9]{20,}")),
    ("github-token", re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})")),
    ("aws-access-key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("google-api-key", re.compile(r"\bAIza[0-9A-Za-z_-]{35}")),
    ("slack-token", re.compile(r"\bxox[abprs]-[A-Za-z0-9-]{10,}")),
    ("bearer", re.compile(r"\bBearer[ \t]+[A-Za-z0-9._~+/=-]{20,}")),
    ("jwt", re.compile(r"\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}")),
]
# A secret-looking key, with any prefix (DB_PASSWORD, OPENAI_API_KEY, api-key), then = or :, then a value of 8+
# characters: bare, or quoted and allowed to hold spaces. The optional quote after the key is JSON's "api_key": "...".
ASSIGNMENT = re.compile(
    r"(?i)\b((?:[a-z0-9]+[_-])*(?:password|passwd|api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret"
    r"|secret[_-]?(?:access[_-]?)?key))"
    r"([\"']?\s*[:=]\s*)(?:([\"'])(?!\[REDACTED)[^\"'\n]{8,}\3|(?!\[REDACTED)[^\s\"']{8,})"
)
ITEM_LINK = re.compile(r"\[([^\]]*)\]\(lantern:([^)\s]+)\)")
FILE_LINK = re.compile(r"(!?)\[([^\]]*)\]\(lantern-file:(\d+)\)")


class ExportError(Exception):
    pass


@dataclass
class Entry:
    id: str
    at: datetime
    speaker: Optional[str]
    text: str


@dataclass
class Item:
    id: str
    title: str
    kind: str  # "chat" | "document"
    entries: list
    header: dict = field(default_factory=dict)
    attachments: list = field(default_factory=list)  # [(name, opener)], opener() -> BinaryIO


def redact(text):
    """Idempotent: already-redacted text comes back unchanged."""
    for kind, pattern in SECRETS:
        text = pattern.sub(f"[REDACTED:{kind}]", text)
    return ASSIGNMENT.sub(lambda m: f"{m[1]}{m[2]}{m[3] or ''}[REDACTED:assignment]{m[3] or ''}", text)


def parse_time(value, where):
    try:
        dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        raise ExportError(f"{where}: bad timestamp {value!r}") from None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def stamp(dt):
    return dt.isoformat().replace("+00:00", "Z")


def slugify(title):
    slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:60].strip("-")
    return slug or "untitled"


def read_header(path):
    """Return the JSON-valued YAML header of an imported file, or None if it has none."""
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except UnicodeDecodeError:  # e.g. a non-UTF-8 text attachment under files/
        return None
    if not lines or lines[0] != "---":
        return None
    header = {}
    for line in lines[1:]:
        if line == "---":
            return header
        key, sep, value = line.partition(": ")
        if not sep:
            return None
        try:
            header[key] = json.loads(value)
        except json.JSONDecodeError:
            return None
    return None


def sha256(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def validate(items):
    seen = set()
    for item in items:
        where = f"item {item.id!r}"
        if not isinstance(item, Item) or not item.id or item.id in seen:
            raise ExportError(f"{where}: missing or duplicate id")
        seen.add(item.id)
        if item.kind not in ("chat", "document"):
            raise ExportError(f"{where}: kind must be chat or document, not {item.kind!r}")
        if item.kind == "document" and len(item.entries) != 1:
            raise ExportError(f"{where}: a document has exactly one entry")
        for e in item.entries:
            if not isinstance(e, Entry) or not e.id or not isinstance(e.at, datetime) or not isinstance(e.text, str):
                raise ExportError(f"{where}: malformed entry")
            if item.kind == "chat" and not e.speaker:
                raise ExportError(f"{where}: chat entry {e.id!r} has no speaker")


def existing_state(vault, importer):
    """Newest file per item, read from the raw files themselves.

    The newest file is the end of the item's continues:/previous: chain, so files ending in the same
    second, or renamed items whose names sort differently, can't be mistaken for it.
    """
    by_item = {}
    root = vault / "raw" / importer.FOLDER
    for path in sorted(root.rglob("*.md")) if root.is_dir() else []:
        if path.relative_to(root).parts[0] == "files":  # attachments, not imported items
            continue
        header = read_header(path)
        if not header or header.get("source") != importer.SOURCE:
            continue
        key = header.get("conversation_id") or header.get("document_id")
        if key:
            by_item.setdefault(key, []).append((path, header))
    newest = {}
    for key, files in by_item.items():
        linked = {h.get("continues") or h.get("previous") for _, h in files}
        tips = [(p, h) for p, h in files if p.relative_to(vault).as_posix() not in linked] or files
        path, header = max(tips, key=lambda f: parse_time(f[1].get("last_message_at") or f[1].get("snapshot_at"), str(f[0])))
        newest[key] = {
            "at": parse_time(header.get("last_message_at") or header.get("snapshot_at"), str(path)),
            "last_id": header.get("last_message_id"),
            "sha": header.get("content_sha256"),
            "path": path,
        }
    return newest


def new_entries(entries, previous):
    if previous is None:
        return entries
    ids = [e.id for e in entries]
    if previous["last_id"] in ids:
        return entries[ids.index(previous["last_id"]) + 1:]
    return [e for e in entries if e.at > previous["at"]]


def around_redaction(line):
    """Up to CONTEXT_MAX characters of the line, starting just before its first redaction."""
    start = max(0, line.index("[REDACTED:") - 30)
    return ("…" if start else "") + line[start:start + CONTEXT_MAX]


def plan_item(importer, item, previous, vault, taken, attachment_names=()):
    """The file this item would write, or None if nothing changed. Link targets are resolved later.

    attachment_names: the stored names (content-hash prefixed) of the item's attachments, part of a
    document's content hash so that a replaced attachment makes a new snapshot.
    """
    title = redact(item.title)
    if item.kind == "chat":
        entries = new_entries(item.entries, previous)
        if not entries:
            return None
        body = "\n".join(f"## {redact(e.speaker)} · {e.at:%Y-%m-%d %H:%M} UTC\n\n{redact(e.text)}\n" for e in entries)
        fields = {
            "source": importer.SOURCE,
            "title": title,
            "conversation_id": item.id,
            "first_message_id": entries[0].id,
            "last_message_id": entries[-1].id,
            "first_message_at": stamp(entries[0].at),
            "last_message_at": stamp(entries[-1].at),
        }
        link = "continues"
    else:
        (entry,) = entries = item.entries
        body = redact(entry.text).rstrip("\n") + "\n"
        content = sha256(body + "".join(f"\nattachment: {n}" for n in attachment_names))
        if previous and previous["sha"] == content:
            return None
        fields = {"source": importer.SOURCE, "title": title, "document_id": item.id,
                  "snapshot_at": stamp(entry.at), "content_sha256": content}
        link = "previous"
    if previous:
        fields[link] = previous["path"].relative_to(vault).as_posix()
    for key, value in item.header.items():
        fields.setdefault(key, redact(value) if isinstance(value, str) else value)

    first = entries[0].at
    folder = vault / "raw" / importer.FOLDER / f"{first:%Y}" / f"{first:%m}"
    id8 = re.sub(r"[^A-Za-z0-9]", "", item.id)[:8] or "noid"  # the id comes from the export: keep it a plain name
    base = f"{first:%Y-%m-%d}-{slugify(title)}-{id8}"
    path, n = folder / f"{base}.md", 1
    while path.exists() or path in taken:  # same-day continuation or id8 clash: suffix, never overwrite
        n += 1
        path = folder / f"{base}-{n}.md"
    taken.add(path)
    if item.kind == "chat":
        kind = "continues" if previous else "new"
    else:
        kind = "changed" if previous else "new"
    return {"item": item, "path": path, "fields": fields, "body": body, "kind": kind,
            "count": len(entries), "title": " ".join(title.split())}


def git_ignored(path, vault):
    """Audio, video and raw/large/ stay out of git (.gitignore), so --written never lists them."""
    rel = path.relative_to(vault).as_posix()
    return path.suffix.lower().lstrip(".") in AUDIO_TYPES | VIDEO_TYPES or rel.startswith("raw/large/")


def plan_attachment(importer, vault, name, opener):
    """Where the attachment is stored by content, or None if its type isn't supported.

    Returns {"path", "size", "data", "redacted"}: text attachments are redacted like everything else that
    enters raw/, so their (small) redacted bytes are kept in "data"; other files stream from opener later.
    """
    safe = re.sub(r"[^\w.-]+", "-", Path(name).name).strip("-.") or "file"
    ext = safe.rsplit(".", 1)[-1].lower() if "." in safe else ""
    if len(safe) > MAX_NAME:  # Windows' 260-character path limit; the extension decides the type, so it stays
        safe = safe[:MAX_NAME - len(ext) - 1].rstrip("-.") + "." + ext if ext else safe[:MAX_NAME]
    if ext not in SUPPORTED:
        return None
    try:
        return _read_attachment(importer, vault, safe, ext, opener)
    except (OSError, ValueError, RuntimeError, EOFError, zipfile.BadZipFile, zlib.error) as e:
        # A corrupt or encrypted file inside an export zip: stop before anything is written. Added after Neon's review.
        raise ExportError(f"attachment {name}: cannot read it ({e})") from None


def _read_attachment(importer, vault, safe, ext, opener):
    digest, size, data, redacted, unscanned = hashlib.sha256(), 0, None, False, False
    with opener() as f:  # streamed: a large video never sits in memory
        if ext in TEXT_TYPES:
            raw = f.read()
            digest.update(raw)
            size = len(raw)
            # UTF-16 needs its BOM to be told apart from binary; anything else undecodable is kept as it is, and reported.
            codec = "utf-16" if raw[:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-8"
            try:
                text = raw.decode(codec)
                clean = redact(text)
                redacted = clean != text
                data = clean.encode(codec) if redacted else raw
            except UnicodeDecodeError:
                data, unscanned = raw, True
        else:
            for chunk in iter(lambda: f.read(1 << 20), b""):
                digest.update(chunk)
                size += len(chunk)
    large = size > LARGE and ext not in AUDIO_TYPES | VIDEO_TYPES  # audio and video are git-ignored anyway
    root = vault / "raw" / ("large" if large else "") / importer.FOLDER / "files"
    # shortcut: a same-name file whose sha256 shares the first 8 hex digits is taken as the same file; fine at personal scale.
    return {"path": root / f"{digest.hexdigest()[:8]}-{safe}", "size": size, "data": data, "redacted": redacted,
            "unscanned": unscanned}


def write_new(path, write):
    """Create path through a .part file, so an interrupted run leaves no partial file under its real name.
    Like open(path, "x"), it refuses a path that already exists: raw/ files are permanent."""
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        raise FileExistsError(f"{path} already exists")
    part = path.with_name(path.name + ".part")
    try:
        with open(part, "wb") as out:
            write(out)
        os.replace(part, path)
    finally:
        part.unlink(missing_ok=True)


def relative(target, start):
    parts_t, parts_s = target.parts, start.parts
    common = 0
    while common < min(len(parts_t), len(parts_s)) and parts_t[common] == parts_s[common]:
        common += 1
    return "/".join([".."] * (len(parts_s) - common) + list(parts_t[common:]))


def render(plan, paths, attachment_paths):
    """Resolve lantern: and lantern-file: links, then build the file's text."""
    here = plan["path"].parent

    def item_link(m):
        target = paths.get(m[2])
        return f"[{m[1]}]({relative(target, here)})" if target else m[1]

    def file_link(m):
        stored = attachment_paths.get(int(m[3]))
        if stored is None:
            return f"{m[2]} (not imported)"
        return f"{m[1]}[{m[2]}]({relative(stored, here)})"

    body = plan["body"]
    if plan["item"].kind == "document":  # chats never hold placeholders: a chat about lantern: links stays as written
        body = ITEM_LINK.sub(item_link, body)
    if plan["item"].attachments:
        body = FILE_LINK.sub(file_link, body)
    header = "".join(f"{key}: {json.dumps(value, ensure_ascii=False)}\n" for key, value in plan["fields"].items())
    return f"---\n{header}---\n\n{body}"


def run(importer, argv=None, description=None):
    parser = argparse.ArgumentParser(description=description or f"Import into vault/raw/{importer.FOLDER}/.")
    parser.add_argument("export", help="the export file or folder")
    parser.add_argument("--dry-run", action="store_true", help="report what would be written; write nothing")
    parser.add_argument("--vault", type=Path, default=REPO / "vault", help="vault folder (default: the repo's vault/)")
    parser.add_argument("--written", type=Path, help="after a real run, list the written files here, one per line")
    args = parser.parse_args(argv)
    vault = args.vault

    try:
        result = importer.read(args.export)
        items, notes = result if isinstance(result, tuple) else (result, [])
        validate(items)
        state = existing_state(vault, importer)
        planned, unchanged, empty, taken = [], 0, 0, set()
        for item in items:
            previous = state.get(item.id)
            # Attachments are hashed first, so a replaced attachment changes its page's snapshot.
            # shortcut: every attachment of every page is read on every run; fine at personal scale.
            stored = {i: (plan_attachment(importer, vault, name, opener), name, opener)
                      for i, (name, opener) in enumerate(item.attachments)}
            plan = plan_item(importer, item, previous, vault, taken,
                             [s["path"].name for s, _, _ in stored.values() if s])
            if plan:
                plan["stored"] = stored
                planned.append(plan)
            elif previous:
                unchanged += 1
            else:
                empty += 1
        planned.sort(key=lambda p: p["path"])
        paths = {key: s["path"] for key, s in state.items()}
        paths.update({p["item"].id: p["path"] for p in planned})
        copies, skipped = {}, []
        for p in planned:
            p["attachments"] = {}
            for i, (stored, name, opener) in p["stored"].items():
                if stored is None:
                    skipped.append(f'not imported "{p["title"]}": {name}')
                    continue
                p["attachments"][i] = stored["path"]
                if not stored["path"].exists():
                    copies.setdefault(stored["path"], (opener, stored))
                else:  # a stored attachment is permanent: never overwritten, but a wrong size isn't trusted either
                    want = len(stored["data"]) if stored["data"] is not None else stored["size"]
                    have = stored["path"].stat().st_size
                    if have != want:
                        raise ExportError(f"{stored['path'].relative_to(vault).as_posix()} has {have} bytes, not {want}: "
                                          "a partial copy from an interrupted run? Check it, delete it, and re-run")
            p["text"] = render(p, paths, p["attachments"])
    except ExportError as e:
        print(f"error: {e}", file=sys.stderr)
        return 1
    except OSError as e:
        print(f"error: cannot read export ({e})", file=sys.stderr)
        return 1

    for p in planned:
        count = f"{p['count']} messages" if p["item"].kind == "chat" else "document"
        print(f"{p['kind']:<10} {p['path'].relative_to(vault).as_posix()}  ({count})")
    for path, (_, stored) in sorted(copies.items()):
        kind, note = ("ignored", ", git-ignored: back it up yourself") if git_ignored(path, vault) else ("file", "")
        print(f"{kind:<10} {path.relative_to(vault).as_posix()}  ({stored['size']} bytes{note})")
    for p in planned:
        # The title is reported once; other header values (such as notion_path) and the body line by line.
        lines = [l for l in p["text"].splitlines() if not l.startswith("title: ")]
        flagged = ([p["title"]] if "[REDACTED:" in p["title"] else []) + [l for l in lines if "[REDACTED:" in l]
        for line in flagged:
            print(f'redacted   "{p["title"]}": {around_redaction(" ".join(line.split()))}')
    for path, (_, stored) in sorted(copies.items()):
        if stored["redacted"]:
            print(f"redacted   attachment {path.relative_to(vault).as_posix()}")
        if stored.get("unscanned"):
            print(f"unscanned  attachment {path.relative_to(vault).as_posix()}: not UTF-8 or UTF-16 text, "
                  "so it wasn't checked for secrets; read it before you approve")
    for line in skipped + list(notes):
        print(line)
    new = sum(p["kind"] == "new" for p in planned)
    cont = sum(p["kind"] == "continues" for p in planned)
    changed = sum(p["kind"] == "changed" for p in planned)
    extra = "".join(f", {n} {label}" for n, label in ((changed, "changed"), (len(copies), "attachments"),
                                                       (len(skipped), "not imported")) if n)
    print(f"Totals: {new} new, {cont} continuations, {unchanged} unchanged, {empty} empty skipped{extra}")

    if args.dry_run:
        print("Dry run: nothing written.")
        return 0
    written = []
    try:
        for path, (opener, stored) in sorted(copies.items()):
            if stored["data"] is not None:
                write_new(path, lambda out, d=stored["data"]: out.write(d))
            else:
                def copy(out, opener=opener):
                    with opener() as src:
                        shutil.copyfileobj(src, out, 1 << 20)
                write_new(path, copy)
            written.append(path)
        for p in planned:
            write_new(p["path"], lambda out, t=p["text"]: out.write(t.encode("utf-8")))
            written.append(p["path"])
    except OSError as e:
        done = "".join(f"\n  {w.relative_to(vault).as_posix()}" for w in written)
        print(f"error: writing stopped ({e}). Already written, complete:{done or ' nothing'}", file=sys.stderr)
        return 1
    if args.written:  # for git add --pathspec-from-file, which refuses git-ignored paths
        args.written.write_text("".join(f"{w.resolve().as_posix()}\n" for w in written if not git_ignored(w, vault)),
                                encoding="utf-8")
    print(f"Wrote {len(written)} files.")
    return 0
