---
form: shelf
records: "plans/*.md"
index: roadmap.md
statuses: ["todo", "planned", "approved", "building", "reviewing", "done"]
gates: {"approved": "user", "done": "user"}
closed: ["done"]
extra: ["decisions.md", "audits/", "ui-redesign/", "research/", "demo/", "releases/"]
---
# Lantern phases

One phase at a time, run with `/lantern-next`. Each phase is a record `docs/plans/phase-N.md` whose frontmatter `status:` is one of `todo`, `planned`, `approved`, `building`, `reviewing`, `done`. `docs/roadmap.md` is generated from the records by `python tools/waymark.py check --fix`; don't edit it by hand. Decisions in `docs/decisions.md`.

- `todo`: the record holds only its roadmap entry. `planned`: the plan is written (step 3).
- `approved` is Gate 1 and `done` is Gate 2. Before a record takes either status, the user's approval is in `LOG.md`:
  `## <date> gate | docs/plans/phase-N approved approved by user` (or `done approved by user`).
- `building` from step 6, `reviewing` from step 8.

## Procedures

### /lantern-next

N is the phase named in the `Next:` line at the top of `docs/roadmap.md`: the first record in file order whose status isn't `done`.

1. **ORIENT**
   - Read `AGENTS.md`, `docs/roadmap.md`, `docs/decisions.md` and the last five entries of `vault/wiki/log.md`.
   - Check `git status` is clean; if it isn't, show me what's uncommitted and ask before going on.
   - Tell me which phase is next and its scope, in two lines.
2. **GRILL**
   - Invoke the `grilling` skill (Skill tool) and follow it, except: ask one question at a time, each with your recommended answer.
   - Stop when we agree.
3. **PLAN**
   - Write `docs/plans/phase-N.md`: scope, files to create, tests, what "done" means, and which parts Neon builds (if any). Keep its `## Roadmap entry` and set `status: planned`. Commit it.
4. **NEON PLAN REVIEW**
   - Hand off to Neon, review only, as an isolated hand-off (`handoffs/GUIDE.md`): `python tools/waymark.py handoff new phase-N-plan-review --to neon --isolate`, `may_read` `AGENTS.md` and `docs/plans/phase-N.md`, `may_write` only the folder's `RESULT.md`. Goal: "Read AGENTS.md and docs/plans/phase-N.md. Write a ranked critique: risks, missing pieces, what you'd do differently, open questions. Max 400 words." Commit the brief, `handoff open <folder>`, and launch Neon from the snapshot with the `handoffs/GUIDE.md` line.
   - Check the run's `denied_actions`, then run `python tools/waymark.py handoff verify <folder>` to confirm Neon changed nothing else, and `handoff land <folder> --remove`.
   - Mark each point ACCEPT or REJECT with a one-line reason, update the plan, and log the verdicts in `docs/decisions.md`. The hand-off's `REVIEW.md` names that section; set the brief's `status: reviewed`.
5. **GATE 1**
   - Show me the final plan summary and any unresolved disagreements.
   - STOP and wait for my approval. When I approve, log the `approved` gate in `LOG.md` and set `status: approved`.
6. **BUILD**
   - Set the record's `status: building`.
   - Build in small commits, writing tests alongside the code.
   - Delegate the parts the plan assigns to Neon as isolated hand-offs (`handoffs/GUIDE.md`), working on fixtures, never the vault; land them and review the diff each time.
7. **VERIFY**
   - Run all tests and any dry runs.
   - Never import my real data or write to `vault/raw/` without showing me a dry run and getting a yes.
8. **NEON CODE REVIEW**
   - Set the record's `status: reviewing`.
   - Hand off to Neon, review only, on the phase's full diff: `<base>` is the parent of the commit that added `docs/plans/phase-N.md`. Slug `phase-N-code-review`, isolated, same scope as step 4. Open it with `handoff open <folder> --diff-base <base>`: the snapshot has one commit and no history, so the diff is written into it as `handoffs/<folder>/base.diff` (without the `Delegate: no` folders). Goal: "Read AGENTS.md and docs/plans/phase-N.md, then review handoffs/<folder>/base.diff. Write a ranked critique: bugs, risks, missing tests, deviations from the plan. Max 400 words."
   - Check the run's `denied_actions`, then run `python tools/waymark.py handoff verify <folder>` to confirm Neon changed nothing else, and `handoff land <folder> --remove`.
   - ACCEPT or REJECT each point, fix what you accept, re-run the tests, and log the verdicts in `docs/decisions.md`.
9. **REPORT AND GATE 2**
   - Report three lists: what was built, what was checked, and what wasn't checked.
   - STOP and wait for my approval. When I approve, log the `done` gate in `LOG.md`, set `status: done`, and commit with the message `Complete Phase N: <name>`. `vault/wiki/log.md` is wiki history only; phase completion stays out of it.
   - Don't start the next phase until I run `/lantern-next` again.

## Standing rules

- One phase at a time.
- Never push.
- At most two Neon review rounds per step.
- If you're stuck after two attempts at the same problem, stop and ask me.
- If my answer changes an earlier decision, record it in `docs/decisions.md`.
