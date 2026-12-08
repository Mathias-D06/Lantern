#!/usr/bin/env python3
"""Import a Claude.ai data export into vault/raw/claude/, one file per conversation.

Append-only: re-runs write new files for new messages and never touch existing ones.
Design and decisions: docs/plans/phase-2.md.

Usage: python tools/import_claude.py <export.zip|folder|conversations.json> [--dry-run] [--vault DIR] [--written FILE]
"""
import json
import sys
import zipfile
from pathlib import Path

from importer_core import (REPO, Entry, ExportError, Item, parse_time, read_header, redact, run,  # noqa: F401
                           slugify, stamp)

SOURCE = "claude-export"
FOLDER = "claude"
LABELS = {"human": "You", "assistant": "Claude"}
DROPPED_BLOCKS = {"thinking", "redacted_thinking", "tool_result"}
TOOL_INPUT_MAX = 120


def shallowest(paths):
    """The conversations.json nearest the top, ignoring macOS zip metadata."""
    candidates = [p for p in paths if not p.startswith("__MACOSX/")]
    return min(candidates, key=lambda p: (p.count("/"), p), default=None)


def read_export(src):
    src = Path(src)
    try:
        if src.is_dir():
            found = shallowest(p.relative_to(src).as_posix() for p in src.rglob("conversations.json"))
            if found is None:
                raise ExportError(f"{src}: no conversations.json in this folder")
            raw = (src / found).read_bytes()
        elif zipfile.is_zipfile(src):
            with zipfile.ZipFile(src) as z:
                name = shallowest(n for n in z.namelist() if n.rsplit("/", 1)[-1] == "conversations.json")
                if name is None:
                    raise ExportError(f"{src}: no conversations.json in this zip")
                raw = z.read(name)
        elif src.is_file():
            raw = src.read_bytes()
        else:
            raise ExportError(f"{src}: not found")
        return json.loads(raw.decode("utf-8-sig"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError, zipfile.BadZipFile) as e:
        raise ExportError(f"{src}: cannot read export ({e})") from None


def load_conversations(src):
    """Parse and validate the whole export before anything is written."""
    data = read_export(src)
    if not isinstance(data, list):
        raise ExportError("conversations.json: expected a list of conversations")
    conversations = []
    for i, c in enumerate(data, 1):
        if not isinstance(c, dict) or not c.get("uuid"):
            raise ExportError(f"conversation #{i}: missing uuid")
        title = str(c.get("name") or "untitled")
        where = f"conversation {c['uuid']} ({title})"
        messages = c.get("chat_messages")
        if not isinstance(messages, list):
            raise ExportError(f"{where}: chat_messages is missing or not a list")
        ordered = []
        for j, m in enumerate(messages, 1):
            if not isinstance(m, dict) or not all(m.get(k) for k in ("uuid", "sender", "created_at")):
                raise ExportError(f"{where}: message #{j} lacks uuid, sender or created_at")
            ordered.append((parse_time(m["created_at"], where), j, m))
        ordered.sort(key=lambda t: (t[0], t[1]))  # time, then export order for same-second messages
        conversations.append({"id": str(c["uuid"]), "title": title, "messages": [(dt, m) for dt, _, m in ordered]})
    return conversations


def one_line(value):
    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    text = " ".join(redact(text).split())
    return text if len(text) <= TOOL_INPUT_MAX else text[:TOOL_INPUT_MAX - 1] + "…"


def quote(text):
    return "\n".join(f"> {line}" if line else ">" for line in text.splitlines())


def render_body(message):
    parts = []
    blocks = message.get("content") or []
    if blocks:
        for block in blocks:
            kind = block.get("type") if isinstance(block, dict) else None
            if kind == "text":
                parts.append(redact(block.get("text") or ""))
            elif kind == "tool_use":
                parts.append(f"> used {block.get('name') or 'tool'}: {one_line(block.get('input'))}")
            elif kind not in DROPPED_BLOCKS:
                parts.append(f"> [unsupported block: {kind}]")
    else:
        parts.append(redact(message.get("text") or ""))
    for attachment in message.get("attachments") or []:
        name = redact(attachment.get("file_name") or "attachment")
        text = redact(attachment.get("extracted_content") or "")
        if text.strip():
            parts.append(f"> **Attachment: {name}**\n>\n{quote(text)}")
        else:
            parts.append(f"> **Attachment: {name}** (no extracted text)")
    for upload in message.get("files") or []:
        parts.append(f"> **File: {redact(upload.get('file_name') or 'file')}** (no extracted text)")
    return "\n\n".join(p.strip("\n") for p in parts if p.strip())


def read(src):
    """Every conversation as a chat item, rendered and validated before anything is written."""
    items = []
    for c in load_conversations(src):
        try:
            entries = [Entry(m["uuid"], dt, LABELS.get(m["sender"], str(m["sender"])), render_body(m))
                       for dt, m in c["messages"]]
        except (AttributeError, TypeError, KeyError) as e:  # an export shape we don't know
            raise ExportError(f"conversation {c['id']}: unexpected structure ({e!r})") from None
        items.append(Item(c["id"], c["title"], "chat", entries))
    return items


def main(argv=None):
    return run(sys.modules[__name__], argv, "Import a Claude.ai data export into vault/raw/claude/.")


if __name__ == "__main__":
    sys.exit(main())
