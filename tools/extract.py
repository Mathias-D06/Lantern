#!/usr/bin/env python3
"""Extract text from raw PDFs, images, audio and video into vault/extracted/, which mirrors raw/:
raw/docs/report.pdf -> extracted/docs/report.pdf.md. Everything runs locally; nothing is uploaded.

A raw file is extracted when its extracted file is missing or records a different SHA-256.
Extracted files are regenerable: only this tool writes them. Design: docs/plans/phase-3b.md.

Usage: python tools/extract.py [--vault DIR] [--dry-run] [--written FILE] [raw paths...]
Configuration: LANTERN_WHISPER (whisper-cli) and LANTERN_WHISPER_MODEL (a ggml model file).
"""
import argparse
import glob
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Union

from importer_core import AUDIO_TYPES, IMAGE_TYPES, VIDEO_TYPES

REPO = Path(__file__).resolve().parent.parent
LOCAL = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local"))
OCR_MIN_CHARS = 20  # a PDF page with fewer non-whitespace characters is treated as a scan
NON_SPEECH = re.compile(r"^\s*(\[[^\]]*\]|\([^)]*\))?\s*$")  # whisper's "[BLANK_AUDIO]", "(wind)", or nothing

# Where winget and the official installers put the tools, for shells started before PATH was updated.
TOOL_GLOBS = {
    "ffmpeg": [LOCAL / "Microsoft/WinGet/Packages/Gyan.FFmpeg*/*/bin/ffmpeg.exe"],
    "ffprobe": [LOCAL / "Microsoft/WinGet/Packages/Gyan.FFmpeg*/*/bin/ffprobe.exe"],
    "tesseract": [Path(os.environ.get("ProgramFiles", "C:/Program Files")) / "Tesseract-OCR/tesseract.exe",
                  LOCAL / "Programs/Tesseract-OCR/tesseract.exe"],
}
for _name in ("pdfinfo", "pdftotext", "pdftoppm"):
    TOOL_GLOBS[_name] = [LOCAL / f"Microsoft/WinGet/Packages/oschwartz10612.Poppler*/poppler-*/Library/bin/{_name}.exe"]


class ExtractError(Exception):
    pass


@dataclass
class Section:
    locator: Union[int, float, None]  # page number, start time in seconds, or None for an image
    text: str
    ocr: bool = False


def find_tool(name):
    """The tool's path. Poppler's PDF tools are found first next to its pdfinfo, since Git ships an older pdftotext."""
    if name in ("pdftotext", "pdftoppm"):
        info = find_tool("pdfinfo")
        sibling = Path(info).with_name(Path(info).name.replace("pdfinfo", name))
        if sibling.exists():
            return str(sibling)
    for pattern in TOOL_GLOBS.get(name, []):
        hits = sorted(glob.glob(str(pattern)))
        if hits:
            return hits[-1]
    found = shutil.which(name)
    if found:
        return found
    raise ExtractError(f"{name} not found; install it (docs/plans/phase-3b.md, Machine and tools)")


def whisper_paths():
    exe = os.environ.get("LANTERN_WHISPER") or str(LOCAL / "Lantern/whisper/Release/whisper-cli.exe")
    model = os.environ.get("LANTERN_WHISPER_MODEL") or str(LOCAL / "Lantern/models/ggml-large-v3-turbo-q5_0.bin")
    for what, path in (("LANTERN_WHISPER", exe), ("LANTERN_WHISPER_MODEL", model)):
        if not Path(path).is_file():
            raise ExtractError(f"{what}: {path} not found")
    return exe, model


def run(cmd, **kw):
    try:
        return subprocess.run([str(c) for c in cmd], capture_output=True, check=True, **kw)
    except subprocess.CalledProcessError as e:
        err = e.stderr.decode("utf-8", "replace") if isinstance(e.stderr, bytes) else e.stderr
        raise ExtractError(f"{Path(cmd[0]).stem} failed: {err.strip()[:300]}") from None


def version(tool, flag):
    r = subprocess.run([find_tool(tool), flag], capture_output=True, text=True, encoding="utf-8", errors="replace")
    line = (r.stdout or r.stderr).strip().splitlines()
    return line[0].strip() if line else tool


def ocr(image):
    """Tesseract's text for one image file."""
    return run([find_tool("tesseract"), image, "stdout"], text=True, encoding="utf-8").stdout


def extract_pdf(path):
    info = run([find_tool("pdfinfo"), path], text=True, encoding="utf-8", errors="replace").stdout
    m = re.search(r"^Pages:\s+(\d+)", info, re.M)
    if not m:
        raise ExtractError(f"{path}: pdfinfo reports no page count")
    pages, sections, used_ocr = int(m[1]), [], False
    with tempfile.TemporaryDirectory() as tmp:
        for n in range(1, pages + 1):
            text = run([find_tool("pdftotext"), "-f", n, "-l", n, "-enc", "UTF-8", path, "-"],
                       text=True, encoding="utf-8", errors="replace").stdout
            if len(re.sub(r"\s", "", text)) >= OCR_MIN_CHARS:
                sections.append(Section(n, text))
                continue
            prefix = Path(tmp) / f"p{n}"
            run([find_tool("pdftoppm"), "-f", n, "-l", n, "-r", 300, "-png", "-singlefile", path, prefix])
            sections.append(Section(n, ocr(f"{prefix}.png"), ocr=True))
            used_ocr = True
    tools = version("pdfinfo", "-v") + (f"; {version('tesseract', '--version')}" if used_ocr else "")
    return {"extractor": "pdf", "tool_version": tools, "pages": pages}, sections


def duration(path):
    out = run([find_tool("ffprobe"), "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
              text=True).stdout.strip()
    try:
        return round(float(out), 3)
    except ValueError:
        raise ExtractError(f"{path}: ffprobe reports no duration") from None


def extract_media(path):
    """Audio, or a video's soundtrack: 16 kHz mono WAV, then whisper.cpp; language detected, never translated."""
    exe, model = whisper_paths()
    meta = {"extractor": "whisper", "tool_version": version_whisper(exe), "model": Path(model).name,
            "language": None, "duration": duration(path)}
    streams = run([find_tool("ffprobe"), "-v", "error", "-select_streams", "a", "-show_entries", "stream=index",
                   "-of", "csv=p=0", path], text=True).stdout
    if not streams.strip():  # a video with no soundtrack has nothing to transcribe
        return meta, []
    with tempfile.TemporaryDirectory() as tmp:
        wav, out = Path(tmp) / "audio.wav", Path(tmp) / "transcript"
        run([find_tool("ffmpeg"), "-nostdin", "-v", "error", "-i", path, "-vn", "-ac", 1, "-ar", 16000,
             "-c:a", "pcm_s16le", wav])
        run([exe, "-m", model, "-f", wav, "-l", "auto", "-oj", "-of", out, "-np"])
        try:
            result = json.loads(Path(f"{out}.json").read_text(encoding="utf-8"))
            sections = [Section(round(seg["offsets"]["from"] / 1000, 3), " ".join(seg["text"].split()))
                        for seg in result.get("transcription", []) if not NON_SPEECH.match(seg["text"])]
        except (OSError, ValueError, KeyError, TypeError, AttributeError) as e:
            raise ExtractError(f"{path}: unreadable whisper output ({e!r})") from None
    meta["language"] = result.get("result", {}).get("language")
    return meta, sections


def version_whisper(exe):
    r = subprocess.run([exe, "--version"], capture_output=True, text=True, encoding="utf-8", errors="replace")
    m = re.search(r"version:?\s*(\S+)", r.stdout + r.stderr)
    return f"whisper.cpp {m[1]}" if m else "whisper.cpp"


def extract_image(path):
    text = ocr(path)
    return {"extractor": "tesseract", "tool_version": version("tesseract", "--version")}, [Section(None, text)]


EXTRACTORS = {"pdf": extract_pdf}
EXTRACTORS.update({ext: extract_image for ext in IMAGE_TYPES})
EXTRACTORS.update({ext: extract_media for ext in AUDIO_TYPES | VIDEO_TYPES})


def extract(path):
    """(meta, sections) for one raw file, by extension."""
    fn = EXTRACTORS.get(Path(path).suffix.lower().lstrip("."))
    if fn is None:
        raise ExtractError(f"{path}: no extractor for this file type")
    return fn(Path(path))


def hhmmss(seconds):
    s = int(seconds)
    return f"{s // 3600:02d}:{s % 3600 // 60:02d}:{s % 60:02d}"


def render(meta, sections):
    if "duration" in meta:
        lines = [f"[{hhmmss(s.locator)}] {s.text}" for s in sections]
        return "\n".join(lines) + "\n" if lines else "(no speech detected)\n"
    blocks = []
    for s in sections:
        heading = "## Text" if s.locator is None else f"## Page {s.locator}" + (" (OCR)" if s.ocr else "")
        blocks.append(f"{heading}\n\n{s.text.strip()}\n" if s.text.strip() else f"{heading}\n\n(no text)\n")
    return "\n".join(blocks)


def file_sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def read_header(path):
    """The JSON-valued header of an extracted file, or None."""
    try:
        lines = Path(path).read_text(encoding="utf-8").splitlines()
    except OSError:
        return None
    if not lines or lines[0] != "---":
        return None
    header = {}
    for line in lines[1:]:
        if line == "---":
            return header
        key, sep, value = line.partition(": ")
        try:
            header[key] = json.loads(value) if sep else None
        except json.JSONDecodeError:
            return None
    return None


def extracted_path(vault, raw):
    """vault/raw/a/b.pdf -> vault/extracted/a/b.pdf.md"""
    rel = Path(raw).resolve().relative_to((vault / "raw").resolve())
    return vault / "extracted" / rel.parent / f"{rel.name}.md"


def candidates(vault, paths):
    if paths:  # a path the user named must be extractable: a typo shouldn't pass silently
        for p in paths:
            if Path(p).suffix.lower().lstrip(".") not in EXTRACTORS:
                raise ExtractError(f"{p}: no extractor for this file type")
        return [Path(p) for p in paths]
    root = vault / "raw"
    files = sorted(p for p in root.rglob("*") if p.is_file()) if root.is_dir() else []
    return [p for p in files if p.suffix.lower().lstrip(".") in EXTRACTORS
            and not any(part.startswith(".") for part in p.relative_to(root).parts)]


def main(argv=None):
    parser = argparse.ArgumentParser(description="Extract text from raw PDFs, images, audio and video.")
    parser.add_argument("paths", nargs="*", type=Path, help="raw files (default: every supported file in raw/)")
    parser.add_argument("--vault", type=Path, default=REPO / "vault", help="vault folder (default: the repo's vault/)")
    parser.add_argument("--dry-run", action="store_true", help="list what would be extracted; run nothing")
    parser.add_argument("--written", type=Path, help="after a real run, list the written files here, one per line")
    args = parser.parse_args(argv)
    vault = args.vault

    todo, current = [], 0
    try:
        for raw in candidates(vault, args.paths):
            if not raw.is_file():
                raise ExtractError(f"{raw}: not found")
            try:
                target = extracted_path(vault, raw)
            except ValueError:
                raise ExtractError(f"{raw}: not inside {vault / 'raw'}") from None
            digest = file_sha256(raw)
            header = read_header(target)
            if header and header.get("sha256") == digest:
                current += 1
                continue
            todo.append((raw, target, digest, "changed" if target.exists() else "new"))
    except ExtractError as e:
        print(f"error: {e}", file=sys.stderr)
        return 1

    for raw, target, _, kind in todo:
        print(f"{kind:<8} {target.relative_to(vault).as_posix()}  <- {raw.resolve().relative_to(vault.resolve()).as_posix()}")
    print(f"Totals: {len(todo)} to extract, {current} up to date")
    if args.dry_run:
        print("Dry run: nothing extracted.")
        return 0

    written, failed = [], 0
    for raw, target, digest, _ in todo:
        try:
            meta, sections = extract(raw)
        except ExtractError as e:
            print(f"error: {e}", file=sys.stderr)
            failed += 1
            continue
        fields = {"source": raw.resolve().relative_to(vault.resolve()).as_posix(), "sha256": digest,
                  "size": raw.stat().st_size, "extractor": meta.pop("extractor"),
                  "tool_version": meta.pop("tool_version")}
        for key in ("model", "language"):
            if key in meta:
                fields[key] = meta.pop(key)
        fields["extracted_at"] = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
        fields.update(meta)  # pages or duration
        header = "".join(f"{k}: {json.dumps(v, ensure_ascii=False)}\n" for k, v in fields.items())
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(f"---\n{header}---\n\n{render(fields, sections)}", encoding="utf-8", newline="\n")
        written.append(target)
        print(f"wrote    {target.relative_to(vault).as_posix()}")
    if args.written:
        args.written.write_text("".join(f"{w.resolve().as_posix()}\n" for w in written), encoding="utf-8")
    print(f"Extracted {len(written)} files" + (f", {failed} failed." if failed else "."))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
