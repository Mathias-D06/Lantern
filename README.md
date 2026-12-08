# Lantern

Lantern is a personal second brain in the style of an LLM wiki: original material goes into `vault/raw/`, and an AI maintains a linked, fully cited wiki built from it in `vault/wiki/`. Agents start at `AGENTS.md`; the vault rules are in `vault/GUIDE.md`.

After cloning, run `sh tools/install-hooks.sh` once to turn on the hook that keeps `vault/raw/` files permanent and lints wiki commits.

## Folder Structure

```text
Lantern/
├── .claude/
│   ├── settings.json       # allows `agy`; denies Claude's file tools on vault/raw/
│   └── skills/
│       ├── ingest/         # /ingest launcher: vault/GUIDE.md
│       ├── lantern-next/   # launcher: docs/GUIDE.md, the phase steps
│       ├── lint/           # /lint launcher: vault/GUIDE.md
│       └── neon/           # launcher: handoffs/GUIDE.md, delegating to Gemini 4 Neon via `agy`
├── AGENTS.md               # entry: purpose, Now, Map, rules
├── CLAUDE.md               # imports AGENTS.md
├── LOG.md                  # build history: steps, gates, hand-offs
├── app/                    # the viewer (not built yet)
├── docs/
│   ├── GUIDE.md            # phase statuses, gates and the /lantern-next steps
│   ├── decisions.md        # review verdicts and decisions
│   ├── plans/              # one record per phase: status + roadmap entry + plan
│   └── roadmap.md          # phase index, generated from plans/
├── handoffs/               # delegate briefs, results and reviews
├── tools/
│   ├── hooks/pre-commit    # keeps vault/raw/ files permanent; lints wiki commits
│   ├── import_claude.py    # imports a Claude.ai export into vault/raw/claude/
│   ├── install-hooks.sh    # points git at tools/hooks/
│   ├── lint_wiki.py        # mechanical wiki checks from vault/GUIDE.md
│   ├── tests/              # run: python -m unittest discover tools/tests
│   └── waymark.py          # Waymark checker: python tools/waymark.py check
└── vault/
    ├── GUIDE.md            # vault rules and the ingest, edit, query and lint procedures
    ├── raw/                # your original material; read-only for the AI
    ├── wiki/               # AI-maintained pages
    │   ├── index.md        # catalogue of every page
    │   ├── log.md          # append-only log of ingests and edits
    │   └── overview.md     # living summary
    ├── outputs/            # saved query answers
    └── graph/              # reserved for the viewer
```

## Importing Claude conversations

```bash
python tools/import_claude.py path/to/claude-export.zip --dry-run
```

Check the report, then run it again without `--dry-run`. Re-runs only add files for new messages.

## Building the wiki

In Claude Code, `/ingest` turns the oldest un-ingested raw file into wiki pages (or `/ingest 5`, or `/ingest <path>`), and `/lint` reports problems and fixes the ones you approve. `python tools/lint_wiki.py` runs the checks directly.
