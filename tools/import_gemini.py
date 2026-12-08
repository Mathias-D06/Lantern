#!/usr/bin/env python3
"""Import Google Takeout's "My Activity -> Gemini Apps" JSON export into vault/raw/gemini/.

One chat item per UTC day (id `gemini-YYYY-MM-DD`, title `gemini`), with `You` and `Gemini`
entries in chronological order. Append-only via tools/importer_core.py.
Design: docs/plans/phase-3b.md.

Usage: python tools/import_gemini.py <export.zip|folder|MyActivity.json> [--dry-run] [--vault DIR] [--written FILE]
"""
import hashlib
import json
import os
import posixpath
import re
import sys
import zipfile
from html.parser import HTMLParser
from pathlib import Path

from importer_core import Entry, ExportError, Item, parse_time, run, stamp

SOURCE = "gemini-takeout"
FOLDER = "gemini"

HTML_REEXPORT_MSG = (
    "found MyActivity.html instead of MyActivity.json; "
    "re-export from Google Takeout with the JSON format selected for My Activity"
)

_VOID_TAGS = {
    "area", "base", "br", "col", "embed", "hr", "img", "input",
    "link", "meta", "param", "source", "track", "wbr",
}
_BLOCK_TAGS = {
    "address", "article", "aside", "blockquote", "dd", "details", "div", "dl",
    "dt", "fieldset", "figcaption", "figure", "footer", "form", "h1", "h2",
    "h3", "h4", "h5", "h6", "header", "hr", "li", "main", "nav", "ol", "p",
    "pre", "section", "table", "ul",
}
_AUTO_CLOSE = {
    "p": {"p"},
    "li": {"li"},
    "tr": {"tr"},
    "td": {"td", "th"},
    "th": {"td", "th"},
}
_LANG_RE = re.compile(r"\blanguage-([A-Za-z0-9_+-]+)")
_WS_RE = re.compile(r"[ \t\r\n\xa0]+")


class _Node:
    __slots__ = ("tag", "attrs", "children")

    def __init__(self, tag: str, attrs: dict):
        self.tag = tag
        self.attrs = attrs
        self.children = []


class _TreeBuilder(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = _Node("root", {})
        self._stack = [self.root]

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        top = self._stack[-1].tag
        if tag in _AUTO_CLOSE and top in _AUTO_CLOSE[tag]:
            self._stack.pop()
        elif tag in _BLOCK_TAGS and top == "p":
            self._stack.pop()
        node = _Node(tag, {k.lower(): (v or "") for k, v in attrs})
        self._stack[-1].children.append(node)
        if tag not in _VOID_TAGS:
            self._stack.append(node)

    def handle_startendtag(self, tag, attrs):
        tag = tag.lower()
        if tag in _BLOCK_TAGS and self._stack[-1].tag == "p":
            self._stack.pop()
        node = _Node(tag, {k.lower(): (v or "") for k, v in attrs})
        self._stack[-1].children.append(node)

    def handle_endtag(self, tag):
        tag = tag.lower()
        for i in range(len(self._stack) - 1, 0, -1):
            if self._stack[i].tag == tag:
                del self._stack[i:]
                return

    def handle_data(self, data):
        self._stack[-1].children.append(data)


def _raw_text(node) -> str:
    if isinstance(node, str):
        return node
    if node.tag == "br":
        return "\n"
    if node.tag in ("script", "style"):
        return ""
    return "".join(_raw_text(child) for child in node.children)


def _wrap_inline(text: str, marker: str) -> str:
    if not text or not text.strip():
        return text
    lead = len(text) - len(text.lstrip(" "))
    trail = len(text) - len(text.rstrip(" "))
    core = text[lead:len(text) - trail if trail else len(text)]
    return f"{' ' * lead}{marker}{core}{marker}{' ' * trail}"


def _inline_code(text: str) -> str:
    code = text.replace("\r\n", "\n").replace("\r", "\n").replace("\n", " ")
    if not code:
        return ""
    runs = re.findall(r"`+", code)
    fence = "`" * (max((len(r) for r in runs), default=0) + 1)
    if code.startswith("`") or code.endswith("`") or (code.startswith(" ") and code.endswith(" ") and code.strip()):
        return f"{fence} {code} {fence}"
    return f"{fence}{code}{fence}"


def _render_inline_raw(children) -> str:
    parts = []
    for child in children:
        if isinstance(child, str):
            parts.append(_WS_RE.sub(" ", child))
            continue
        tag = child.tag
        if tag in ("script", "style"):
            continue
        if tag == "br":
            parts.append("\n")
        elif tag in ("b", "strong"):
            parts.append(_wrap_inline(_render_inline_raw(child.children), "**"))
        elif tag in ("i", "em"):
            parts.append(_wrap_inline(_render_inline_raw(child.children), "*"))
        elif tag in ("s", "del"):
            parts.append(_wrap_inline(_render_inline_raw(child.children), "~~"))
        elif tag == "code":
            parts.append(_inline_code(_raw_text(child)))
        elif tag == "a":
            inner = _render_inline_raw(child.children)
            href = child.attrs.get("href", "").strip()
            if href:
                lead = len(inner) - len(inner.lstrip(" "))
                trail = len(inner) - len(inner.rstrip(" "))
                label = inner.strip() or href
                parts.append(f"{' ' * lead}[{label}]({href}){' ' * trail}")
            else:
                parts.append(inner)
        elif tag == "img":
            alt = child.attrs.get("alt", "").strip()
            src = child.attrs.get("src", "").strip()
            parts.append(f"![{alt}]({src})" if src else alt)
        else:
            parts.append(_render_inline_raw(child.children))
    return "".join(parts)


def _render_inline(children) -> str:
    text = _render_inline_raw(children)
    lines = [re.sub(r" {2,}", " ", line).strip(" ") for line in text.split("\n")]
    return "\n".join(lines)


def _render_pre(node: _Node) -> str:
    lang = ""
    non_ws = [c for c in node.children if not (isinstance(c, str) and not c.strip())]
    if len(non_ws) == 1 and isinstance(non_ws[0], _Node) and non_ws[0].tag == "code":
        m = _LANG_RE.search(non_ws[0].attrs.get("class", ""))
        if m:
            lang = m.group(1)
    code = _raw_text(node).replace("\r\n", "\n").replace("\r", "\n")
    if code.startswith("\n"):
        code = code[1:]
    code = code.rstrip("\n")
    runs = re.findall(r"`+", code)
    fence = "`" * max(3, max((len(r) for r in runs), default=0) + 1)
    if code:
        return f"{fence}{lang}\n{code}\n{fence}"
    return f"{fence}{lang}\n{fence}"


def _render_list_item(li: _Node, prefix: str) -> str:
    indent = " " * len(prefix)
    segments = []  # (is_list, text)
    inline_buf = []

    def flush_inline():
        if inline_buf:
            text = _render_inline(inline_buf).strip()
            inline_buf.clear()
            if text:
                segments.append((False, text))

    for child in li.children:
        if isinstance(child, _Node) and child.tag in _BLOCK_TAGS:
            flush_inline()
            rendered = _render_block(child)
            if rendered:
                segments.append((child.tag in ("ul", "ol"), rendered))
        else:
            inline_buf.append(child)
    flush_inline()

    if not segments:
        return prefix.rstrip()

    out = []
    for idx, (is_list, seg) in enumerate(segments):
        lines = seg.split("\n")
        if idx == 0:
            out.append(prefix + lines[0])
            out.extend(indent + line if line else "" for line in lines[1:])
        else:
            if not is_list:
                out.append("")
            out.extend(indent + line if line else "" for line in lines)
    return "\n".join(out)


def _render_list(node: _Node) -> str:
    ordered = node.tag == "ol"
    try:
        counter = int(node.attrs.get("start", "1"))
    except ValueError:
        counter = 1
    items = []
    for child in node.children:
        if isinstance(child, str):
            text = _WS_RE.sub(" ", child).strip()
            if text:
                prefix = f"{counter}. " if ordered else "- "
                counter += 1
                items.append(prefix + text)
        elif child.tag == "li":
            prefix = f"{counter}. " if ordered else "- "
            counter += 1
            items.append(_render_list_item(child, prefix))
        elif child.tag in ("ul", "ol"):
            nested = _render_list(child)
            if nested:
                items.append("\n".join("  " + line if line else "" for line in nested.split("\n")))
        else:
            rendered = _render_block(child)
            if rendered:
                items.append(rendered)
    return "\n".join(items)


def _render_table(node: _Node) -> str:
    rows = []

    def collect_rows(n: _Node):
        for child in n.children:
            if not isinstance(child, _Node):
                continue
            if child.tag == "tr":
                cells = [
                    _render_blocks(c.children).strip().replace("\n", "<br>").replace("|", "\\|")
                    for c in child.children
                    if isinstance(c, _Node) and c.tag in ("td", "th")
                ]
                if cells:
                    rows.append(cells)
            elif child.tag in ("thead", "tbody", "tfoot"):
                collect_rows(child)

    collect_rows(node)
    if not rows:
        return ""
    width = max(len(r) for r in rows)

    def fmt(row):
        padded = row + [""] * (width - len(row))
        return "| " + " | ".join(padded) + " |"

    lines = [fmt(rows[0]), "| " + " | ".join(["---"] * width) + " |"]
    lines.extend(fmt(r) for r in rows[1:])
    return "\n".join(lines)


def _render_block(node: _Node) -> str:
    tag = node.tag
    if tag in ("script", "style"):
        return ""
    if tag == "pre":
        return _render_pre(node)
    if tag in ("ul", "ol"):
        return _render_list(node)
    if tag == "hr":
        return "---"
    if tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
        text = _render_inline(node.children).strip()
        return f"{'#' * int(tag[1])} {text}" if text else ""
    if tag == "blockquote":
        inner = _render_blocks(node.children)
        if not inner:
            return ""
        return "\n".join(f"> {line}" if line else ">" for line in inner.split("\n"))
    if tag == "table":
        return _render_table(node)
    return _render_blocks(node.children)


def _render_blocks(children) -> str:
    blocks = []
    inline_buf = []

    def flush_inline():
        if inline_buf:
            text = _render_inline(inline_buf).strip()
            inline_buf.clear()
            if text:
                blocks.append(text)

    for child in children:
        if isinstance(child, _Node) and child.tag in _BLOCK_TAGS:
            flush_inline()
            rendered = _render_block(child)
            if rendered:
                blocks.append(rendered)
        else:
            inline_buf.append(child)
    flush_inline()
    return "\n\n".join(blocks)


def html_to_markdown(html: str) -> str:
    """Convert a Gemini Takeout HTML reply to plain Markdown."""
    parser = _TreeBuilder()
    parser.feed(html)
    parser.close()
    return _render_blocks(parser.root.children).strip()


def _normalize_path(raw: str) -> str:
    path = raw.replace("\\", "/")
    while path.startswith("./") or path.startswith("/"):
        path = path[2:] if path.startswith("./") else path[1:]
    return path


def _is_ignored(norm_path: str) -> bool:
    if not norm_path:
        return True
    parts = norm_path.split("/")
    return "__MACOSX" in parts or parts[-1] == ".DS_Store"


def _parent_is_gemini(norm_path: str, root_name: str = "") -> bool:
    dirs = norm_path.split("/")[:-1]
    parent = dirs[-1] if dirs else root_name
    return "gemini" in parent.lower()


def _ancestor_is_gemini(norm_path: str, root_name: str = "") -> bool:
    dirs = norm_path.split("/")[:-1]
    if dirs:
        return any("gemini" in seg.lower() for seg in dirs)
    return "gemini" in root_name.lower()


def _shallowest(paths):
    return min(paths, key=lambda p: (p.count("/"), p), default=None)


def _pick_activity_file(rel_paths, root_name: str, src: Path):
    """Pick the shallowest MyActivity.json inside a Gemini folder, or raise if HTML-only or missing."""
    valid = [p for p in rel_paths if not _is_ignored(p)]
    for matcher in (_parent_is_gemini, _ancestor_is_gemini):
        in_gemini = [p for p in valid if matcher(p, root_name)]
        json_hit = _shallowest(p for p in in_gemini if posixpath.basename(p).lower() == "myactivity.json")
        if json_hit is not None:
            return json_hit
        html_hit = _shallowest(p for p in in_gemini if posixpath.basename(p).lower() == "myactivity.html")
        if html_hit is not None:
            raise ExportError(f"{src} ({html_hit}): {HTML_REEXPORT_MSG}")
    raise ExportError(f"{src}: no MyActivity.json found in a Gemini folder")


def _load_activity_json(src: Path):
    """Locate and parse Gemini MyActivity.json from a Takeout zip, folder, or JSON file."""
    if not src.exists():
        raise ExportError(f"{src}: not found")

    try:
        if src.is_dir():
            rel_files = [
                _normalize_path(p.relative_to(src).as_posix())
                for p in src.rglob("*")
                if p.is_file()
            ]
            json_hit = _pick_activity_file(rel_files, src.name, src)
            raw = (src / json_hit).read_bytes()
            label = f"{src} ({json_hit})"
        elif zipfile.is_zipfile(src) or src.suffix.lower() == ".zip":
            with zipfile.ZipFile(src) as zf:
                entries = {}
                for info in zf.infolist():
                    if info.is_dir() or info.filename.endswith("/"):
                        continue
                    norm = _normalize_path(info.filename)
                    entries[norm] = info.filename
                json_hit = _pick_activity_file(entries.keys(), "", src)
                raw = zf.read(entries[json_hit])
                label = f"{src} ({json_hit})"
        elif src.is_file():
            if src.suffix.lower() in (".html", ".htm"):
                raise ExportError(f"{src}: {HTML_REEXPORT_MSG}")
            raw = src.read_bytes()
            label = str(src)
        else:
            raise ExportError(f"{src}: not a file or directory")
        return json.loads(raw.decode("utf-8-sig")), label
    except ExportError:
        raise
    except (OSError, UnicodeDecodeError, json.JSONDecodeError, zipfile.BadZipFile, RuntimeError) as e:
        raise ExportError(f"{src}: cannot read export ({e})") from None


def _shared_title_prefix(titles: list) -> str:
    """The interface's prompt prefix ("Prompted "), found as the start of what every turn title shares.

    Returns "" when fewer than two distinct titles exist (a prefix can't be told from the prompt)
    or when the titles share no word.
    """
    unique = list(dict.fromkeys(titles))
    if len(unique) < 2:
        return ""
    lcp = os.path.commonprefix(unique)
    # The UI's prefix ends at its first colon ("Requête envoyée : ", "プロンプト："), or, with no colon,
    # after its first word ("Prompted "). Cutting there, not at the longest shared run, keeps words that
    # every prompt happens to start with ("Prompted Explain …") in the prompt. Added after Neon's code review.
    m = re.match(r"[^:：]*[:：]\s*", lcp) or re.match(r"\S+\s+", lcp)
    return lcp[:m.end()] if m else ""  # a title that is only the prefix is an empty prompt: "(no text prompt)"


def _turn_id(dt, prompt: str, position: int) -> str:
    payload = f"{stamp(dt)}\0{prompt}\0{position}"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:16]


def read(export_path):
    """Read a Google Takeout Gemini Apps export into per-UTC-day chat Items and report notes."""
    src = Path(export_path)
    data, label = _load_activity_json(src)
    if not isinstance(data, list):
        raise ExportError(f"{label}: expected a JSON array of activity rows")

    turns = []  # (dt, orig_idx, title, reply_md)
    skipped = 0

    for idx, row in enumerate(data, 1):
        where = f"row #{idx}"
        if not isinstance(row, dict):
            raise ExportError(f"{where}: expected an object, got {type(row).__name__}")
        raw_time = row.get("time")
        if not isinstance(raw_time, str) or not raw_time.strip():
            raise ExportError(f"{where}: missing or non-string time")
        dt = parse_time(raw_time, where)
        title = row.get("title")
        if not isinstance(title, str):
            raise ExportError(f"{where}: missing or non-string title")

        if "safeHtmlItem" not in row:
            skipped += 1
            continue
        html_items = row["safeHtmlItem"]
        if not isinstance(html_items, list):
            raise ExportError(f"{where}: malformed safeHtmlItem (expected a list)")
        if not html_items:
            skipped += 1
            continue
        html_parts = []
        for j, part in enumerate(html_items, 1):
            if not isinstance(part, dict) or not isinstance(part.get("html"), str):
                raise ExportError(f"{where}: malformed safeHtmlItem[{j - 1}] (expected object with string html)")
            rendered = html_to_markdown(part["html"])
            if rendered:
                html_parts.append(rendered)
        reply_md = "\n\n".join(html_parts) or "(empty reply)"
        turns.append((dt, idx, title, reply_md))

    if data and not turns:  # e.g. another product's MyActivity.json, or a reply field Takeout renamed
        raise ExportError(f"{label}: no Gemini prompt with a reply in {len(data)} rows; is this the Gemini Apps activity?")

    # Takeout lists newest first; sorting by (dt, -idx) puts turns oldest first and keeps
    # earlier same-second rows ahead of newer ones when later exports prepend new rows.
    turns.sort(key=lambda t: (t[0], -t[1]))

    prefix = _shared_title_prefix([t[2] for t in turns])

    by_day = {}
    counts = {}
    for dt, _, title, reply_md in turns:
        prompt = (title[len(prefix):].strip() if prefix else title.strip()) or "(no text prompt)"
        # Hash the raw title, not the prompt: the stripped prefix can differ between exports, the title can't.
        key = (stamp(dt), title)
        pos = counts.get(key, 0)
        counts[key] = pos + 1
        tid = _turn_id(dt, title, pos)
        day = f"{dt:%Y-%m-%d}"
        by_day.setdefault(day, []).extend([
            Entry(f"{tid}-p", dt, "You", prompt),
            Entry(f"{tid}-r", dt, "Gemini", reply_md),
        ])

    items = [Item(f"gemini-{day}", "gemini", "chat", by_day[day]) for day in sorted(by_day)]
    notes = []
    if skipped:
        noun = "row" if skipped == 1 else "rows"
        notes.append(f"skipped {skipped} Gemini activity {noun} (not a prompt with a reply)")
    return items, notes


def main(argv=None):
    return run(sys.modules[__name__], argv, "Import Google Takeout Gemini Apps activity into vault/raw/gemini/.")


if __name__ == "__main__":
    sys.exit(main())
