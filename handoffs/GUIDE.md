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
   a snapshot folder without `vault/raw/` and a `--settings` file that denies reads of this checkout.
3. Launch Neon from the snapshot folder, with `--settings "<that file>"` added to the line below.
4. `handoff verify <folder>`, then `handoff land <folder> --remove`, which copies back only `may_write`.

## Delegates
For each agent you delegate to: how to launch it, and the quirks a brief should repeat.

### neon
Gemini 4 Neon through the Antigravity CLI.
1. Check `git status` is clean; commit first if not, so Neon's changes can be reverted.
2. Run with a 10-minute Bash timeout, from the repo root:
   `agy -p "Read AGENTS.md, then handoffs/<folder>/BRIEF.md, and do it. Write RESULT.md first as a stub and fill it in as you go." --sandbox --dangerously-skip-permissions --print-timeout 10m`
3. Ignore agy's terminal output. Read the hand-off's RESULT.md and `git diff` instead.
4. Review it like a pull request: run the build and tests, then fix or revert anything wrong. Tell me what Neon did and what you changed.
