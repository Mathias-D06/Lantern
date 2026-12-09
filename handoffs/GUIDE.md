# Hand-offs

One folder per delegation: `handoffs/YYYY-MM-DD-slug/`.

- `BRIEF.md`: written and committed by the lead before the delegate starts. The delegate never edits it.
- `RESULT.md`: written by the delegate, stub first, inside the brief's `may_write`.
- `REVIEW.md`: written by the lead: one row per point (ACCEPT/REJECT + reason) and the spot checks run.
  In Lantern the verdict table goes in `docs/decisions.md`, and `REVIEW.md` names that section.

Start one with `python tools/waymark.py handoff new <slug> --to <agent>`, check it with
`python tools/waymark.py handoff verify <folder>`. While a hand-off is open, the lead commits nothing else.
Raw run transcripts go in `<folder>/.runs/`, which git ignores.

Folders dated up to 2026-12-07 were moved here from the old git-ignored `.handoff/` at the Waymark
migration. Their briefs are reconstructed, and the delegate's output keeps its original file name.

Privacy: a brief never names `vault/raw/` (the Map marks it Delegate: no; `check` reports E303).
While `vault/raw/` holds files, isolate every hand-off:
1. `python tools/waymark.py handoff new <slug> --to neon --isolate`, fill in the brief, commit.
2. `python tools/waymark.py handoff open <folder>` (add `--diff-base <rev>` for a code review). It prints
   a snapshot folder without the `Delegate: no` folders and a settings file (`<folder>/.runs/agy-settings.json`).
3. Launch Neon from the snapshot folder with the line below, `<settings>` being that file.
4. `handoff verify <folder>`, then `handoff land <folder> --remove`, which copies back only `may_write`.

## Delegates
For each agent you delegate to: how to launch it, and the quirks a brief should repeat.

### neon
Gemini 4 Neon through the Antigravity CLI.
1. Check `git status` is clean; commit first if not, so Neon's changes can be reverted.
2. Run in the background, from the snapshot folder (isolated) or the repo root (otherwise, with
   `<settings>` = `handoffs/agy-settings.json`):
   `agy --sandbox --mode accept-edits --settings "<settings>" --print-timeout 45m --output-format stream-json --print "Read AGENTS.md, then handoffs/<folder>/BRIEF.md, and do it. Write RESULT.md first as a stub and fill it in as you go." > <repo>/handoffs/<folder>/.runs/run1.jsonl`
   Never `--dangerously-skip-permissions`, and never Auto mode: both let a command leave the sandbox, past
   every deny rule (`docs/audits/2026-12-pre-phase-4.md`, L1). The settings keep every command sandboxed.
3. Read the stream-json `result` event: `status`, and `denied_actions` (a sandbox escape attempt shows there).
   Then read the hand-off's RESULT.md and `handoff verify`, not agy's exit code.
4. Review it like a pull request: run the build and tests, then fix or revert anything wrong. Tell me what Neon did and what you changed.
- Quirks for the brief: its shell is PowerShell 5.1 (use `curl.exe`); `python` and `py` are WindowsApps aliases that
  fail in the sandbox, so name `C:\Users\mathi\AppData\Local\Python\bin\python.exe`; the sandbox has no network
  (a brief that needs it adds `read_url(<domain>)` allow rules to its settings); `test_hook.py`'s `sh.exe` can't start in it.
