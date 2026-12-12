---
from: lead
to: neon
status: reviewed
isolate: true
base: e7cbe9d
may_read: ["AGENTS.md", "README.md", "docs/plans/phase-3b.md", "docs/decisions.md", "docs/roadmap.md", "tools/extract.py", "handoffs/2026-12-12-colab-plan-review/BRIEF.md"]
may_write: ["handoffs/2026-12-12-colab-plan-review/RESULT.md"]
tools_assumed: ["PowerShell 5.1", "python (read-only use)"]
---
# Colab plan review

## Goal
The user wants to use the Google Colab CLI (cloud GPUs on their Google AI Pro plan) with Lantern.
Claude drafted the plan below. Review it, review only: write a ranked critique (risks, missing pieces,
what you'd do differently, open questions) and answer the five questions at the end. Max 500 words.
You change no file except RESULT.md.

## Facts the plan rests on (checked by the lead on 2026-12-12; your sandbox has no network)
- Colab CLI (`google-colab-cli`, Apache-2.0, June 2026): `colab new -s <name> --gpu T4|L4|G4|A100|H100`,
  `colab install`, `colab upload`, `colab exec -s <name> -f script.py`, `colab download`, `colab run --gpu T4 x.py`
  (boot, run, tear down), `colab ssh`, `colab stop`, `colab usage`. Ships an agent skill file. **Linux and macOS only**:
  on this Windows laptop it has to run in WSL2.
- Google AI Pro: about 200 compute units a month, 90-day rollover, **no background execution** (a runtime needs the
  client alive), 24 h maximum per VM, `/content` wiped on stop. Measured burn: T4 ~1.15 CU/h, L4 ~1.94, G4 ~10.
- Lantern today: Phase 4 (graph builder) and Phase 5 (Tauri app) need no GPU. The one heavy job is whisper.cpp
  transcription of real audio and video, on this laptop's CPU (J1, J5), with `large-v3-turbo-q5_0`. Phase 3b says
  "Everything runs locally; nothing is uploaded." No real material has been imported yet.
- The user also has a desktop with an RX 9070 XT (AMD, no CUDA), not attached to Lantern (J1).

## Draft plan (v1)

**Position.** Colab is an optional, opt-in backend for one job: transcribing a large backlog of real audio and
video. Local stays the default. Nothing else in Lantern uses Colab, and nothing personal ever goes to Neon.

**Step 0, measure before building.** On fake fixtures: time `large-v3-turbo-q5_0` on this laptop's CPU, and try the
Vulkan build J5 already plans (Radeon 880M). Ask the user how many hours of audio and video they expect to import.
Build the Colab backend only if (hours × local time per hour) is more than the user will tolerate.

**Step 1, shared parser.** Split `extract_media` into: local WAV conversion (ffmpeg, unchanged), a transcriber
(`whisper-cli` locally), and `sections_from_whisper_json()`, so any backend's JSON goes through the same parser,
header and `render()`. Existing tests must still pass unchanged.

**Step 2, `tools/colab_transcribe.py`** (new; run from Windows, calls `wsl colab ...`):
- Takes the same candidates as `extract.py` (media only) and converts each to 16 kHz mono WAV locally, so only audio
  leaves the machine, never video frames or the original file.
- `--dry-run` lists files, total minutes, WAV megabytes and an estimated CU cost. A real run needs `--upload-ok`
  and prints what will be uploaded first.
- One session per batch: `colab new --gpu T4`; build whisper.cpp at the same pinned version with CUDA, fetch the same
  ggml model from Hugging Face on the VM (not uploaded); upload WAVs; run `whisper-cli` with the same flags
  (`-l auto -oj -np`); download the JSONs; delete the WAVs on the VM; `colab stop` in a `finally`.
- Writes extracted files through the shared parser, with `tool_version: "whisper.cpp <v> (cuda, colab)"`.
  Nothing goes to Google Drive.
- Uploading personal audio reverses Phase 3b's "nothing is uploaded" for opted-in batches: a decision in
  `docs/decisions.md`, approved by the user first.

**Step 3, tests.** A fake `colab` executable on PATH that records calls and returns canned whisper JSON. Tests:
dry-run estimate, refusal without `--upload-ok`, `stop` called on failure and on Ctrl+C, identical output to the
local path for the same JSON, no video bytes uploaded. One real smoke run on `tools/tests/fixtures/speech.wav`
(fake data) on a T4, by the lead.

**Who builds what.** Claude: step 1, the orchestration and the real smoke run (needs WSL and network). Neon: the
fake `colab` stub and its tests, as an isolated hand-off on fixtures.

**Where it goes.** Not Phase 4. A backlog item, or folded into Phase 6, so it doesn't jump ahead in the roadmap.

## Questions
1. Is a Colab backend worth building at all for Lantern, against the Vulkan build or running extraction on the
   desktop? Say which you'd do first and why.
2. Same whisper.cpp build on the VM, or faster-whisper? Consider citation stability (`#t=` within one second, J11)
   and setup time per session.
3. Is the WSL boundary (Windows Python calling `wsl colab ...`, paths, quoting, line endings) a real risk? How would
   you design around it?
4. What's missing from the privacy side?
5. Anything in the plan that conflicts with `AGENTS.md`, `docs/decisions.md` or the Phase 3b plan?

## Inputs
1. `AGENTS.md`
2. This brief
3. `docs/plans/phase-3b.md`, then `docs/decisions.md` (sections from 2026-12-07 on)
4. `tools/extract.py`
5. `README.md` and `docs/roadmap.md` if you need them

## Done when
RESULT.md has the ranked critique and an answer to each of the five questions, every point tied to a file and
section where it can be.

## Do not
- Edit anything outside may_write, including this brief.
- Run git commands that change the repository.
- Open, list or search anything under `vault/` except `vault/GUIDE.md`.

## Notes on your tools
- Write `handoffs/2026-12-12-colab-plan-review/RESULT.md` first, as a stub, and fill it in as you go. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`.
- Your shell is PowerShell 5.1. `python` and `py` fail in the sandbox; use
  `C:\Users\mathi\AppData\Local\Python\bin\python.exe` if you need Python (you shouldn't).
- The sandbox has no network. Don't try `search_web` or `curl.exe`: the facts you need are above.
