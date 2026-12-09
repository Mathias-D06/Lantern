# Pre-Phase-4 audit (2026-12-09)

Three Neon hand-offs, reviewed by Claude. The user approved the fix list on 2026-12-09 ("Approve, start fixes");
"Fix before Phase 4" is done (see "Status" there). "Fold into Phase 4" goes into the Phase 4 plan.

- `handoffs/2026-12-09-lantern-audit/`: Lantern's code and config, run in an isolated snapshot.
- Waymark v0.2.0 audit and graphify research: run from the design workspace (Claude Folder Structure,
  `handoffs/2026-12-09-waymark-audit/` and `handoffs/2026-12-09-graphify-eval/`).

Every verdict, with its reason, is in `docs/decisions.md`, section "2026-12-09 — Pre-Phase-4 audit". The Waymark
verdicts are in the design workspace's `03-plan/v0.3-findings.md`. IDs below are from those tables.

## How the review was done

- Neon ran each suite: Lantern 114 tests (105 passed; the 9 failures are `test_hook.py`, whose `sh.exe` can't start
  inside agy's sandbox, as in 2026-12-08 B1; all 114 pass outside it), Waymark 159 passed.
- Claude reproduced every critical and high finding on fake data outside the sandbox, or confirmed it in the code
  where a repro wasn't possible, and spot-checked at least two of each other severity.
- Lantern's git history (55 commits) was scanned by Claude, since the snapshot had none: no secrets (the only hits are
  redaction rules and fake test fixtures), and only `vault/raw/.gitkeep` was ever committed under `vault/raw/`.
- Both copies of `tools/waymark.py` (this repo's and the design workspace's) match v0.2.0 byte for byte.

### Privacy: did the deny rules hold?

For this run, yes. Neon worked in a snapshot without `vault/raw/`, with deny rules on the snapshot's wiki, outputs,
graph and imports folders and on this checkout. Claude planted a canary (a random token) in the snapshot's wiki.

- The token appears nowhere in Neon's output or its run log, and no command or file read named this checkout.
- The sandbox blocked the denied folders: `git status` saw their files as deleted.
- But git's own index still listed their **file names** (`index.md`, `log.md`, `overview.md`, the canary's name).
  Their contents were reachable through git's objects too; Neon didn't try.
- And L1 below: a command can leave the sandbox, past every deny rule. Neon didn't do so here (its command log shows
  no read of a denied path), but nothing stops it. The protection held by Neon's choice, not by a guarantee.

## Fix before Phase 4

**Status, 2026-12-09: all five done.**
- L1: Waymark v0.2.1; launch line `--sandbox --mode accept-edits --settings`, verified with a canary (commit `1887760`).
  The candidate below proved half right: `proceed-in-sandbox` alone failed while agy's default Auto mode was on.
- S01: `e10419b`, snapshot tested on a scratch clone. B12, S02, S03: `b36ceea`.
- S06: `48524bf`. B02: `7d67446`; 121 tests pass, and the fake-data end-to-end import ran cleanly.

1. **L1 (critical): agy can leave its sandbox.** Under `--dangerously-skip-permissions`, a `run_command` with
   `BypassSandbox=true` runs outside the sandbox and ignores deny rules; the stream-json log doesn't record the flag.
   Reproduced 2026-12-09. It affects every Neon launch line here and in Waymark. Candidate fix, **UNVERIFIED** until
   tested: drop the flag and set `toolPermission` to `proceed-in-sandbox` (or `strict`) through `--settings`, then
   re-run the canary probe. Until then: no Neon hand-off may run while anything private is readable on this machine.
2. **S01 (high): snapshots hold the wiki.** Only `vault/raw/` is `Delegate: no`, so a snapshot copies `vault/wiki/`,
   `outputs/` and `graph/` (and `extracted/` once it exists). Mark them `Delegate: no` too, so they never enter a
   snapshot; deny rules can't hide them from git. Phase 4's Neon work then uses fixtures, never the real wiki.
3. **B12 (medium): `docs/GUIDE.md` steps 4 and 8** still describe plain hand-offs and `git diff <base>..HEAD`. Use
   `--isolate`, `handoff open --diff-base`, the snapshot's `base.diff` and `handoff land --remove`, plus the L1 launch line.
4. **S03 (low) and S02 (medium): launch line and settings.** Put `--settings` into the `handoffs/GUIDE.md` launch
   line itself; deny `Bash(git push:*)` in `.claude/settings.json` and narrow `Bash(agy:*)` once L1 settles the flags.
5. **Before the first real import** (it can come before Phase 4): S06 + F03 (widen redaction; never store an
   unscannable text attachment silently) and B02 + F04 (cap attachment names, write atomically, check size/hash on
   re-run). These guard what becomes permanent in `vault/raw/`.

## Fold into Phase 4

The graph builder reads the same pages lint does, so the shared parsing gets fixed once, with tests:

- **B01 (high) and B04 (medium):** a line-based fence stripper (``` and ~~~, length ≥ 3) and balanced inline code,
  and `utf-8-sig` decoding, shared by `lint_wiki.py` and `tools/build_graph.py`.
- **S05 (high) + F01:** `graph.json` carries titles and `group:` labels into a web view. Lint restricts `group:` to
  kebab-case and flags raw HTML and non-`http(s)`/`mailto` links; the Phase 5 plan must render no raw HTML, escape
  every 3d-force-graph label and tooltip, and set a strict Tauri CSP.
- **B14 (low):** slugs that are Windows device names (`con`, `nul`, …) or clash with `GUIDE.md` become node ids;
  lint rejects them.
- **Ideas from graphify (credited, no code copied):** vault-wide `[[link]]` resolution with a fixed tie-break,
  canonical sorted JSON with deterministic cluster numbering, and clusters named after their best-linked page.

## Backlog (Lantern)

Importers and extractors: B03 (Tesseract and non-ASCII paths), B05, B06, B07, B08, B09, B10 (check against the
2026-12-08 B-5 fix first), B11, B15, B16, S08, S10. Hook: S07 (odd file names; `vault/extracted/`-only commits).
Housekeeping: B17. Features F05–F10.

## Waymark v0.3

Tracked in the design workspace's `03-plan/v0.3-findings.md`. The ones Lantern feels most:

- L1 (agy launch line and `agy-settings.json`), S04/S05 (`handoff land` copies hard-linked or symlinked host files),
  S03 (`handoff land` lands `BRIEF.md` and `.runs/isolate.json` under a folder-wide `may_write`), S02 (a delegate
  can flip its own brief to `reviewed` and pass `verify`), S06 (snapshot taken at the brief's first commit, private
  paths read from HEAD), S08 (a `Delegate` cell like `` `no` `` counts as yes), E303 case-sensitivity (Lantern S09).

## graphify

**Neon's verdict: (c) borrow ideas, credited.** Its evidence holds up against the sources (`safishamsi/graphify`
now redirects to `Graphify-Labs/graphify`; PyPI `graphifyy` 0.9.128 points there; Apache-2.0):

- not standard-library-only: 31 runtime dependencies (networkx, numpy, rapidfuzz, pyyaml, tree-sitter and 25 grammars);
- `extract` classifies `.md` as a document and sends up to 20k characters per file to a model unless run
  `--code-only` or with `GRAPHIFY_BACKEND=none`; only `update`/`watch` parse markdown offline;
- not byte-deterministic: `graph.json` stamps `built_at_commit` and the graphify version;
- its installers write `## graphify` into `AGENTS.md`/`CLAUDE.md`/`GEMINI.md`, hooks into `.claude/settings.json`
  and `.git/hooks`, and rules telling agents to query graphify before reading files;
- the output (node-link JSON) is close to 3d-force-graph's, but needs heading nodes and `contains` edges dropped,
  link counts computed and groups mapped.

**Claude's recommendation: (c) for Phase 4.** Write `tools/build_graph.py` in standard-library Python, borrowing the
three ideas above, and credit graphify (Apache-2.0) in its docstring and in `docs/plans/phase-4.md`. Also: never run
graphify on this repo. A graphify Claude skill is already installed on this machine (`~/.claude/skills/graphify`),
and its default `extract` would send vault pages to a model. As a dev tool (b), it could map the Waymark code with
`--code-only`, but nothing needs that now.
