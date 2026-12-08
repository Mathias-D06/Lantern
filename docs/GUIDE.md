---
name: lantern-next
description: Run the next Lantern phase from docs/roadmap.md through grill, plan, Neon review, approval, build, verify and report.
---

N is the number of the first phase in `docs/roadmap.md` that isn't `done`.

1. **ORIENT**
   - Read `AGENTS.md`, `docs/roadmap.md`, `docs/decisions.md` and the last five entries of `vault/wiki/log.md`.
   - Check `git status` is clean; if it isn't, show me what's uncommitted and ask before going on.
   - Tell me which phase is next and its scope, in two lines.
2. **GRILL**
   - Invoke the `grilling` skill (Skill tool) and follow it, except: ask one question at a time, each with your recommended answer.
   - Stop when we agree.
3. **PLAN**
   - Write `docs/plans/phase-N.md`: scope, files to create, tests, what "done" means, and which parts Neon builds (if any). Commit it.
4. **NEON PLAN REVIEW**
   - Use the neon skill, review only: pass this brief as written, without the skill's `neon-result.md` instruction. "Read AGENTS.md and docs/plans/phase-N.md. Modify nothing except .handoff/neon-plan-review-N.md. Write a ranked critique: risks, missing pieces, what you'd do differently, open questions. Max 400 words."
   - Check `git status --ignored` to confirm Neon changed nothing else.
   - Mark each point ACCEPT or REJECT with a one-line reason, update the plan, and log the verdicts in `docs/decisions.md`.
5. **GATE 1**
   - Show me the final plan summary and any unresolved disagreements.
   - STOP and wait for my approval.
6. **BUILD**
   - Mark the phase `in-progress` in the roadmap.
   - Build in small commits, writing tests alongside the code.
   - Delegate the parts the plan assigns to Neon using the neon skill, and review its diff each time.
7. **VERIFY**
   - Run all tests and any dry runs.
   - Never import my real data or write to `vault/raw/` without showing me a dry run and getting a yes.
8. **NEON CODE REVIEW**
   - Use the neon skill, review only, on the phase's full diff: everything since the parent of the commit that added `docs/plans/phase-N.md`. Brief, without the `neon-result.md` instruction: "Read AGENTS.md and docs/plans/phase-N.md, then review `git diff <base>..HEAD`. Modify nothing except .handoff/neon-code-review-N.md. Write a ranked critique: bugs, risks, missing tests, deviations from the plan. Max 400 words."
   - Check `git status --ignored` to confirm Neon changed nothing else.
   - ACCEPT or REJECT each point, fix what you accept, re-run the tests, and log the verdicts in `docs/decisions.md`.
9. **REPORT AND GATE 2**
   - Mark the phase `done` with today's date in `docs/roadmap.md` (`done 2026-11-23`), and commit with the message `Complete Phase N: <name>`. `vault/wiki/log.md` is wiki history only; phase completion stays out of it.
   - Report three lists: what was built, what was checked, and what wasn't checked.
   - STOP. Don't start the next phase until I run `/lantern-next` again.

## Standing rules

- One phase at a time.
- Never push.
- At most two Neon review rounds per step.
- If you're stuck after two attempts at the same problem, stop and ask me.
- If my answer changes an earlier decision, record it in `docs/decisions.md`.
