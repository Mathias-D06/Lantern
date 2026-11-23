#!/usr/bin/env python3
"""Import a Claude.ai data export into vault/raw/claude/, one file per conversation.

Append-only: re-runs write new files for new messages and never touch existing ones.
Design and decisions: docs/plans/phase-2.md.

Usage: python tools/import_claude.py <export.zip|folder|conversations.json> [--dry-run] [--vault DIR] [--written FILE]
"""
import argparse
import json
import re
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
LABELS = {"human": "You", "assistant": "Claude"}
DROPPED_BLOCKS = {"thinking", "redacted_thinking", "tool_result"}
TOOL_INPUT_MAX = 120
CONTEXT_MAX = 100

# Order matters: private keys span lines, and "Bearer eyJ..." should be one bearer redaction, not a jwt.
SECRETS = [
    ("private-key", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?-----END [A-Z ]*PRIVATE KEY-----", re.S)),
    ("api-key", re.compile(r"\bsk-[A-Za-z0-9_-]{20,}|\bsk_(?:live|test)_[A-Za-z0-9]{20,}")),
    ("github-token", re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})")),
    ("aws-access-key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("google-api-key", re.compile(r"\bAIza[0-9A-Za-z_-]{35}")),
    ("slack-token", re.compile(r"\bxox[abprs]-[A-Za-z0-9-]{10,}")),
    ("bearer", re.compile(r"\bBearer[ \t]+[A-Za-z0-9._~+/=-]{20,}")),
    ("jwt", re.compile(r"\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}")),
]
ASSIGNMENT = re.compile(
    r"(?i)\b(password|passwd|api_key|apikey|access_token|secret_key|client_secret)"
    r"([\"']?\s*[:=]\s*)([\"']?)(?!\[REDACTED)[^\s\"']{8,}\3"  # optional quote after the key: JSON's "api_key": "..."
)


class ExportError(Exception):
    pass


def redact(text):
    for kind, pattern in SECRETS:
        text = pattern.sub(f"[REDACTED:{kind}]", text)
    return ASSIGNMENT.sub(lambda m: f"{m[1]}{m[2]}{m[3]}[REDACTED:assignment]{m[3]}", text)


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


def read_header(path):
    """Return the JSON-valued YAML header of an imported file, or None if it has none."""
    lines = path.read_text(encoding="utf-8").splitlines()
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


def existing_state(vault):
    """Newest imported file per conversation, read from the raw files themselves.

    The newest file is the end of the conversation's continues: chain, so files ending in the same
    second, or renamed chats whose names sort differently, can't be mistaken for it.
    """
    by_conversation = {}
    root = vault / "raw" / "claude"
    for path in sorted(root.rglob("*.md")) if root.is_dir() else []:
        header = read_header(path)
        if header and header.get("source") == "claude-export" and header.get("conversation_id"):
            by_conversation.setdefault(header["conversation_id"], []).append((path, header))
    newest = {}
    for conversation_id, files in by_conversation.items():
        continued = {header.get("continues") for _, header in files}
        tips = [(p, h) for p, h in files if p.relative_to(vault).as_posix() not in continued] or files
        path, header = max(tips, key=lambda f: parse_time(f[1].get("last_message_at"), str(f[0])))
        newest[conversation_id] = {
            "at": parse_time(header.get("last_message_at"), str(path)),
            "last_id": header.get("last_message_id"),
            "path": path,
        }
    return newest


def new_messages(conversation, previous):
    messages = conversation["messages"]
    if previous is None:
        return messages
    ids = [m["uuid"] for _, m in messages]
    if previous["last_id"] in ids:
        return messages[ids.index(previous["last_id"]) + 1:]
    return [(dt, m) for dt, m in messages if dt > previous["at"]]


def one_line(value):
    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    text = " ".join(redact(text).split())
    return text if len(text) <= TOOL_INPUT_MAX else text[:TOOL_INPUT_MAX - 1] + "…"


def quote(text):
    return "\n".join(f"> {line}" if line else ">" for line in text.splitlines())


def render_message(dt, message):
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
    label = LABELS.get(message["sender"], str(message["sender"]))
    body = "\n\n".join(p.strip("\n") for p in parts if p.strip())
    return f"## {label} · {dt:%Y-%m-%d %H:%M} UTC\n\n{body}\n"


def plan_file(conversation, messages, previous, vault, taken):
    title = redact(conversation["title"])
    first_dt = messages[0][0]
    folder = vault / "raw" / "claude" / f"{first_dt:%Y}" / f"{first_dt:%m}"
    id8 = re.sub(r"[^A-Za-z0-9]", "", conversation["id"])[:8] or "noid"  # the id comes from the export: keep it a plain name
    base = f"{first_dt:%Y-%m-%d}-{slugify(title)}-{id8}"
    path, n = folder / f"{base}.md", 1
    while path.exists() or path in taken:  # same-day continuation or id8 clash: suffix, never overwrite
        n += 1
        path = folder / f"{base}-{n}.md"
    taken.add(path)
    fields = {
        "source": "claude-export",
        "title": title,
        "conversation_id": conversation["id"],
        "first_message_id": messages[0][1]["uuid"],
        "last_message_id": messages[-1][1]["uuid"],
        "first_message_at": stamp(first_dt),
        "last_message_at": stamp(messages[-1][0]),
    }
    if previous:
        fields["continues"] = previous["path"].relative_to(vault).as_posix()
    header = "".join(f"{key}: {json.dumps(value, ensure_ascii=False)}\n" for key, value in fields.items())
    body = "\n".join(render_message(dt, m) for dt, m in messages)
    flagged = ([title] if "[REDACTED:" in title else []) + [l for l in body.splitlines() if "[REDACTED:" in l]
    return {
        "path": path,
        "text": f"---\n{header}---\n\n{body}",
        "kind": "continues" if previous else "new",
        "count": len(messages),
        "title": " ".join(title.split()),
        "redactions": [around_redaction(" ".join(line.split())) for line in flagged],
    }


def around_redaction(line):
    """Up to CONTEXT_MAX characters of the line, starting just before its first redaction."""
    start = max(0, line.index("[REDACTED:") - 30)
    return ("…" if start else "") + line[start:start + CONTEXT_MAX]


def main(argv=None):
    parser = argparse.ArgumentParser(description="Import a Claude.ai data export into vault/raw/claude/.")
    parser.add_argument("export", help="the export zip, its unzipped folder, or conversations.json")
    parser.add_argument("--dry-run", action="store_true", help="report what would be written; write nothing")
    parser.add_argument("--vault", type=Path, default=REPO / "vault", help="vault folder (default: the repo's vault/)")
    parser.add_argument("--written", type=Path, help="after a real run, list the written files here, one per line")
    args = parser.parse_args(argv)

    try:
        conversations = load_conversations(args.export)
        state = existing_state(args.vault)
    except ExportError as e:
        print(f"error: {e}", file=sys.stderr)
        return 1

    planned, unchanged, empty, taken = [], 0, 0, set()
    for conversation in conversations:
        previous = state.get(conversation["id"])
        messages = new_messages(conversation, previous)
        if messages:
            try:
                planned.append(plan_file(conversation, messages, previous, args.vault, taken))
            except (AttributeError, TypeError, KeyError) as e:  # an export shape we don't know; nothing is written yet
                print(f"error: conversation {conversation['id']}: unexpected structure ({e!r})", file=sys.stderr)
                return 1
        elif previous:
            unchanged += 1
        else:
            empty += 1
    planned.sort(key=lambda f: f["path"])

    for f in planned:
        print(f"{f['kind']:<10} {f['path'].relative_to(args.vault).as_posix()}  ({f['count']} messages)")
    for f in planned:
        for line in f["redactions"]:
            print(f'redacted   "{f["title"]}": {line}')
    new = sum(f["kind"] == "new" for f in planned)
    print(f"Totals: {new} new, {len(planned) - new} continuations, {unchanged} unchanged, {empty} empty skipped")

    if args.dry_run:
        print("Dry run: nothing written.")
        return 0
    for f in planned:
        f["path"].parent.mkdir(parents=True, exist_ok=True)
        with open(f["path"], "x", encoding="utf-8", newline="\n") as out:
            out.write(f["text"])
    if args.written:
        args.written.write_text("".join(f"{f['path'].resolve().as_posix()}\n" for f in planned), encoding="utf-8")
    print(f"Wrote {len(planned)} files.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
