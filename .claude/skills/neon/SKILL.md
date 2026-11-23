---
name: neon
description: Delegate a self-contained task (UI component, boilerplate, second-opinion review) to Gemini 4 Neon via the Antigravity CLI, then review its work.
---
1. Check `git status` is clean; commit first if not, so Neon's changes can be reverted.
2. Write a brief that opens with "Read and follow AGENTS.md first.", then gives the goal, which files Neon may change, which it must not touch, and what "done" means.
3. Run with a 10-minute Bash timeout:
   agy -p "<brief> When finished, write a summary of what you changed and anything unfinished to .handoff/neon-result.md" --sandbox --dangerously-skip-permissions --print-timeout 10m
4. Ignore agy's terminal output. Read .handoff/neon-result.md and `git diff` instead.
5. Review it like a pull request: run the build and tests, then fix or revert anything wrong. Tell me what Neon did and what you changed.
