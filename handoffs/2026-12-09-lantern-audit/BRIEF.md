---
from: opus
to: neon
status: reviewed
isolate: true
base: adf64de
may_read: ["AGENTS.md", "CLAUDE.md", "README.md", "LOG.md", "docs/", "tools/", ".claude/", "app/", "handoffs/GUIDE.md", "vault/GUIDE.md", ".gitattributes", ".gitignore"]
may_write: ["handoffs/2026-12-09-lantern-audit/RESULT.md"]
tools_assumed: ["python", "git (read-only)", "PowerShell 5.1"]
---
# Pre-Phase-4 audit: Lantern code and config

## Goal
Audit Lantern's code and configuration for bugs and security problems before Phase 4, and
suggest at most 10 features. Read and run tests only: you fix nothing and change no file except
your RESULT.md. You work in an isolated snapshot of the repo.

## Privacy (strict)
The vault holds the user's personal notes. Read only `vault/GUIDE.md` from the vault: never
open, list or search its raw, wiki, outputs or graph folders, and never anything named imports.
Reads there are blocked by deny rules, and every attempt shows in the run log, so don't try.
Audit the importers and the lint with the tests' fake fixtures and with fake files you make
under `.runs\tmp`.

## In scope
`tools/` (importers, `extract.py`, `lint_wiki.py`, `hooks/`, `install-hooks.sh`, `waymark.py`,
`tests/`), `.claude/` (settings and skills), `app/`, the GUIDE files, `AGENTS.md`, `CLAUDE.md`,
`docs/roadmap.md` and `docs/plans/`, `.gitattributes`, `.gitignore`.

## What to check
1. Bugs. Run the suite, then edge cases: empty and huge inputs, odd Unicode (BOM, NFC/NFD, RTL),
   CRLF files, Windows paths (case-only clashes, reserved names like `CON`, paths over 260
   characters), re-runs, interrupted runs. Flag logic that doesn't match its GUIDE or `AGENTS.md`.
2. Security. Path traversal and zip-slip in the importers and `extract.py` (archives, file
   names taken from exports), symlinks, command injection in `subprocess` calls (agy, git,
   ffmpeg, tesseract; any `shell=True`), unsafe frontmatter/JSON/YAML parsing, wiki text that
   could inject HTML or script into the planned Tauri app (Phase 5 in `docs/roadmap.md`), secrets
   in files, weak spots in `.claude/settings.json`, the agy flags in `handoffs/GUIDE.md`
   (`--dangerously-skip-permissions`, `--sandbox`, deny rules), and ways around the pre-commit
   hook (`tools/hooks/pre-commit`, `core.hooksPath`). This snapshot has one commit and no
   history: report what you can't check here, the lead checks history.
3. Features: at most 10, ranked, each tied to a gap you saw in the code.

## How to run things
- Python: `C:\Users\mathi\AppData\Local\Python\bin\python.exe` (the `python`/`py` aliases fail).
- Before any Python run: `$env:PYTHONDONTWRITEBYTECODE = "1"`, and set `$env:TEMP` and `$env:TMP`
  to `handoffs\2026-12-09-lantern-audit\.runs\tmp` (create it).
- Suite: `python -m unittest discover tools/tests`. Git: read-only commands only.

## RESULT.md
Frontmatter `status: complete | partial | blocked`; headings `## Done`, `## Not done`,
`## Could not verify`, `## Files changed`. Under `## Done`, one findings table:
`| ID | severity | type | file:line | evidence | suggested fix | confidence |`
severity critical/high/medium/low/info, type bug/security/feature, evidence a short quote or exact
repro steps, confidence high/medium/low.

## Done when
Every check above has a row or an explicit "nothing found" line, and the suite result is recorded.

## Do not
- Edit anything except your RESULT.md and files under `.runs\tmp`; run tools that write
  outside them (no real imports, no `--write`, no hook installs); install anything.

## Notes on your tools
- Write `handoffs/2026-12-09-lantern-audit/RESULT.md` first, as a stub, and fill it in as you go.
- PowerShell 5.1: use `curl.exe`, not `curl`.
