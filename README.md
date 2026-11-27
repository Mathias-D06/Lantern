# Lantern

Lantern is a personal second brain in the style of an LLM wiki: original material goes into `vault/raw/`, and an AI maintains a linked, fully cited wiki built from it in `vault/wiki/`. The rules the AI follows are in `AGENTS.md`.

After cloning, run `sh tools/install-hooks.sh` once to turn on the hook that keeps `vault/raw/` files permanent and lints wiki commits.

## Folder Structure

```text
Lantern/
├── .claude/
│   ├── settings.json       # allows `agy`; denies Claude's file tools on vault/raw/
│   └── skills/
│       ├── ingest/         # /ingest: raw files into wiki pages, one commit each
│       ├── lantern-next/   # runs the next roadmap phase end to end
│       ├── lint/           # /lint: report and fix wiki problems
│       └── neon/           # delegates tasks to Gemini 4 Neon via `agy`
├── AGENTS.md               # the vault rulebook
├── CLAUDE.md               # imports AGENTS.md
├── app/                    # the viewer (not built yet)
├── docs/
│   ├── plan-phase1.md      # Phase 1 plan
│   ├── decisions.md        # review verdicts and decisions
│   ├── plans/              # one plan per phase
│   └── roadmap.md          # phase checklist
├── tools/
│   ├── hooks/pre-commit    # keeps vault/raw/ files permanent; lints wiki commits
│   ├── import_claude.py    # imports a Claude.ai export into vault/raw/claude/
│   ├── install-hooks.sh    # points git at tools/hooks/
│   ├── lint_wiki.py        # mechanical wiki checks from AGENTS.md
│   └── tests/              # run: python -m unittest discover tools/tests
└── vault/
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
