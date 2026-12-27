#!/usr/bin/env python3
"""Build the Phase 3b test fixtures in tools/tests/fixtures/ with local tools only.

Needs Windows PowerShell 5.1 (System.Drawing and System.Speech) and FFmpeg. The results are committed,
so this runs again only when a fixture changes. Everything here is synthetic.

Usage: python tools/tests/make_fixtures.py
"""
import io
import json
import shutil
import subprocess
import sys
import tempfile
import wave
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "fixtures"
sys.path.insert(0, str(HERE.parent))
from extract import find_tool  # noqa: E402

# Known words, checked by the tests (OCR and Whisper are fuzzy, so tests look for a few distinctive words).
PDF_PAGE1 = ["Harbour lantern inventory", "Copper wicks arrived on Tuesday", "Seventeen crates of paraffin"]
PDF_PAGE2 = ["SCANNED MARGIN NOTE", "Replace the cracked chimney glass"]
SIGN = ["OPEN DAILY", "NINE TO FIVE"]
SPEECH_SLOT = 5.0  # each sentence starts at the next multiple of this many seconds
SPEECH = ["The lighthouse keeper counts the boats every evening.",
          "Bring the blue umbrella to the market on Friday.",
          "Our garden produced eleven pumpkins this autumn."]
EXPORT_DAY = (2026, 11, 20, 10, 30, 0)


def powershell(script):
    """Windows PowerShell 5.1: it has System.Speech, which PowerShell 7 lacks."""
    subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script], check=True)


def ps_path(path):
    return str(path).replace("'", "''")


def draw_text(lines, path, fmt, width, height, size):
    script = f"""
Add-Type -AssemblyName System.Drawing
$bmp = New-Object System.Drawing.Bitmap {width}, {height}
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.Clear([System.Drawing.Color]::White)
$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
$font = New-Object System.Drawing.Font 'Arial', {size}, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
$y = 40
foreach ($line in @({", ".join("'" + l.replace("'", "''") + "'" for l in lines)})) {{
  $g.DrawString($line, $font, [System.Drawing.Brushes]::Black, 40, $y); $y += {int(size * 1.6)}
}}
$bmp.Save('{ps_path(path)}', [System.Drawing.Imaging.ImageFormat]::{fmt})
$g.Dispose(); $bmp.Dispose()
"""
    powershell(script)


def make_pdf(tmp):
    """Page 1 has a text layer; page 2 is only a JPEG of text, like a scan."""
    jpg = tmp / "scan.jpg"
    width, height = 1700, 400
    draw_text(PDF_PAGE2, jpg, "Jpeg", width, height, 64)
    image = jpg.read_bytes()
    text_ops = "BT /F1 18 Tf 72 720 Td 26 TL " + " ".join(f"({l}) Tj T*" for l in PDF_PAGE1) + " ET"
    draw_ops = f"q 540 0 0 127 36 600 cm /Im1 Do Q"
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /Font << /F1 7 0 R >> >> >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 6 0 R /Resources << /XObject << /Im1 8 0 R >> >> >>",
        b"<< /Length %d >>\nstream\n%s\nendstream" % (len(text_ops), text_ops.encode()),
        b"<< /Length %d >>\nstream\n%s\nendstream" % (len(draw_ops), draw_ops.encode()),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /DeviceRGB /BitsPerComponent 8 "
        b"/Filter /DCTDecode /Length %d >>\nstream\n" % (width, height, len(image)) + image + b"\nendstream",
    ]
    pdf, offsets = bytearray(b"%PDF-1.4\n"), []
    for n, body in enumerate(objects, 1):
        offsets.append(len(pdf))
        pdf += b"%d 0 obj\n" % n + body + b"\nendobj\n"
    xref = len(pdf)
    pdf += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1)
    pdf += b"".join(b"%010d 00000 n \n" % o for o in offsets)
    pdf += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objects) + 1, xref)
    (OUT / "doc.pdf").write_bytes(bytes(pdf))


def make_speech(tmp):
    """Each sentence spoken by Windows' speech engine, placed at a known start time."""
    parts = []
    for i, sentence in enumerate(SPEECH):
        part = tmp / f"s{i}.wav"
        powershell(f"""
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo 16000, ([System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen), ([System.Speech.AudioFormat.AudioChannel]::Mono)
$s.SetOutputToWaveFile('{ps_path(part)}', $fmt)
$s.Speak('{sentence.replace("'", "''")}')
$s.Dispose()
""")
        with wave.open(str(part)) as w:
            parts.append(w.readframes(w.getnframes()))
    slot = int(SPEECH_SLOT * 16000) * 2
    if any(len(p) > slot for p in parts):
        raise SystemExit("a sentence is longer than its slot; raise SPEECH_SLOT")
    with wave.open(str(OUT / "speech.wav"), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        w.writeframes(b"".join(p.ljust(slot, b"\0") for p in parts))


def make_video():
    ffmpeg = find_tool("ffmpeg")
    subprocess.run([ffmpeg, "-y", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=0x1f3a5f:s=320x240:r=10",
                    "-i", str(OUT / "speech.wav"), "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p",
                    "-c:a", "aac", "-b:a", "64k", "-map_metadata", "-1", "-fflags", "+bitexact",
                    str(OUT / "talk.mp4")], check=True)


# Notion "Markdown & CSV" export: every page name ends in its 32-hex id; children sit in a folder
# named like the parent page; databases are a CSV (plus _all.csv) beside a folder of row pages.
HOME = "Home 0a1b2c3d4e5f60718293a4b5c6d7e8f9"
PROJECTS = "Projects 11112222333344445555666677778888"
READING = "Reading list 99990000aaaabbbbccccddddeeeeffff"
DEEP = "Deep Work 1234abcd1234abcd1234abcd1234abcd"
HABITS = "Atomic Habits 5678ef015678ef015678ef015678ef01"


def url(path):
    return path.replace(" ", "%20")


def notion_files(sign_png):
    csv_head = "Name,Author,Status,Rating\n"
    rows = "Deep Work,Cal Newport,Done,5\nAtomic Habits,James Clear,Reading,4\n"
    return {
        f"{HOME}.md": (
            "# Home\n\n"
            "Welcome to the lantern workshop notes.\n\n"
            f"- [Projects]({url(HOME)}/{url(PROJECTS)}.md)\n"
            f"- [Reading list]({url(HOME)}/{url(READING)}.csv)\n"
            "- [Old archive](https://www.notion.so/Old-archive-feedfacefeedfacefeedfacefeedface?pvs=21)\n"
            "- [Lantern history](https://en.wikipedia.org/wiki/Lantern)\n"),
        f"{HOME}/{PROJECTS}.md": (
            "# Projects\n\n"
            "Rebuild the brass lantern by spring. The budget is 140 euros.\n\n"
            f"![sign]({url(PROJECTS)}/sign.png)\n\n"
            f"[budget.xlsx]({url(PROJECTS)}/budget.xlsx)\n\n"
            f"Back to [Home](../{url(HOME)}.md). Also see [Deep Work]({url(READING)}/{url(DEEP)}.md).\n"),
        f"{HOME}/{PROJECTS}/sign.png": sign_png,
        f"{HOME}/{PROJECTS}/budget.xlsx": b"PK\x03\x04 fake spreadsheet",
        f"{HOME}/{READING}.csv": csv_head + rows.splitlines()[0] + "\n",  # the partial view; _all wins
        f"{HOME}/{READING}_all.csv": csv_head + rows,
        f"{HOME}/{READING}/{DEEP}.md": (
            "# Deep Work\n\nAuthor: Cal Newport\nStatus: Done\nRating: 5\n\n"
            "Focus blocks of ninety minutes worked best.\n"),
        f"{HOME}/{READING}/{HABITS}.md": (
            "# Atomic Habits\n\nAuthor: James Clear\nStatus: Reading\nRating: 4\n\n"
            "Habit stacking: tie a new habit to an old one.\n"),
    }


def make_notion():
    inner = io.BytesIO()
    with zipfile.ZipFile(inner, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in notion_files((OUT / "sign.png").read_bytes()).items():
            info = zipfile.ZipInfo(name, date_time=EXPORT_DAY)
            z.writestr(info, data, zipfile.ZIP_DEFLATED)
    with zipfile.ZipFile(OUT / "notion-export.zip", "w") as z:
        z.writestr(zipfile.ZipInfo("Export-5b1c7a2e-Part-1.zip", date_time=EXPORT_DAY), inner.getvalue())


def gemini_row(time, prompt, reply_html=None, title_prefix="Prompted "):
    row = {"header": "Gemini Apps", "title": title_prefix + prompt, "time": time,
           "products": ["Gemini Apps"], "activityControls": ["Gemini Apps Activity"]}
    if reply_html is not None:
        row["safeHtmlItem"] = [{"html": reply_html}]
    return row


def make_gemini():
    rows = [  # Takeout lists newest first
        gemini_row("2026-11-21T18:05:12.400Z", "Suggest a name for a lantern repair blog",
                   "<p>Try <b>Wick &amp; Glass</b> or <i>The Patient Flame</i>.</p>"),
        {"header": "Gemini Apps", "title": "Gave feedback: Good response", "time": "2026-11-21T18:05:40.000Z",
         "products": ["Gemini Apps"], "activityControls": ["Gemini Apps Activity"]},
        gemini_row("2026-11-21T09:00:00.000Z", "How long does lamp oil keep?",
                   "<p>Sealed lamp oil keeps for years.</p><ul><li>Store it cool</li><li>Keep it dark</li></ul>"
                   "<p>See <a href=\"https://example.org/oil\">this guide</a>.</p>"),
        gemini_row("2026-11-21T09:00:00.000Z", "How long does lamp oil keep?",
                   "<p>Usually several years if sealed.</p>"),
        {"header": "Gemini Apps", "title": "Used an extension", "time": "2026-11-20T22:10:00.000Z",
         "products": ["Gemini Apps"], "subtitles": [{"name": "Google Maps"}]},
        gemini_row("2026-11-20T21:59:30.000Z", "Write a haiku about a lighthouse",
                   "<p>Night sea, patient light<br>turning over the black waves<br>ships find their way home</p>"),
        gemini_row("2026-11-20T21:58:00.000Z", "Convert 140 euros to dollars",
                   "<pre><code>140 EUR ≈ 151 USD</code></pre><p>Rates change daily.</p>"),
    ]
    folder = OUT / "gemini-takeout" / "Takeout" / "My Activity" / "Gemini Apps"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "MyActivity.json").write_text(json.dumps(rows, indent=2, ensure_ascii=False), encoding="utf-8")


def main():
    OUT.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as t:
        tmp = Path(t)
        draw_text(SIGN, OUT / "sign.png", "Png", 900, 260, 72)
        make_pdf(tmp)
        make_speech(tmp)
    make_video()
    make_notion()
    if (OUT / "gemini-takeout").exists():
        shutil.rmtree(OUT / "gemini-takeout")
    make_gemini()
    for p in sorted(OUT.rglob("*")):
        if p.is_file():
            print(f"{p.relative_to(OUT).as_posix()}  {p.stat().st_size} bytes")


if __name__ == "__main__":
    main()
