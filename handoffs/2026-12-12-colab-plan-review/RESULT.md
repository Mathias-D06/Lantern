---
status: complete
---

## Done

### Ranked critique
1. **Premature vs. zero-code local paths (risk/change):** No real media exists yet (`BRIEF.md`, Facts). `docs/plans/phase-3b.md` (Machine and tools; `docs/decisions.md` J1, J5) already makes a Radeon 880M Vulkan build—or running `tools/extract.py` on the RX 9070 XT desktop—a config-only `LANTERN_WHISPER` change, with zero uploads or CU burn.
2. **Per-session compile, no resume, orphan VMs (risk/missing):** Compiling CUDA `whisper.cpp` and fetching the 547 MiB model (`phase-3b.md`, Machine and tools) per session wastes CU and risks toolchain drift. Without background execution (`BRIEF.md`, Facts), disconnects lose the batch unless JSONs write per file; `Ctrl+C`/WSL hangs can orphan a VM unless `stop` is verified or prints a recovery command.
3. **Second writer breaks J3 and misses `extract.py` guards (missing/change):** `phase-3b.md` (Extracted text, J3) and `tools/extract.py` (docstring) limit `vault/extracted/` writes to `extract.py`. Standalone `tools/colab_transcribe.py` duplicates candidate selection, `--vault`, `--written` (`extract.py`, `main`), SHA-256 skipping, and the no-audio guard (`extract.py`, `extract_media`; `decisions.md` A7). Make Colab a `--backend` in `extract.py`.
4. **WAV upload bloat & filename leaks (risk/change):** 16 kHz PCM WAV is ~115 MB/h, risking slow uplinks and `/content` limits. Upload Opus/FLAC as opaque ASCII names (`0001.flac`, decoded on VM) to cut size 5-10x, hide personal filenames, and avoid path bugs (`decisions.md` B03, S08).
5. **Open questions:** Expected media hours? Do AI Pro terms exclude Colab CLI uploads from training/retention? Can the desktop run `extract.py` on OneDrive-synced media (`phase-3b.md`, Media storage)?

### Questions
1. **Worth building?** Not yet. First benchmark laptop CPU + Vulkan (J5, zero code); second run `extract.py` on the RX 9070 XT desktop over synced media (J2 assumes OneDrive; local, zero code); build Colab only if real backlog hours still exceed tolerance.
2. **whisper.cpp vs. faster-whisper?** Never compile per session. Prefer a prebuilt Linux CUDA `whisper.cpp` binary matching the pinned version (identical JSON/timestamps); otherwise use `faster-whisper` (fast pip install and T4 speed), since `phase-3b.md` (Citations, J4; `decisions.md` R1) already makes off-segment `#t=` only a warning.
3. **WSL boundary risk?** Real: path translation, slow `/mnt/c` I/O, Unicode/leading-`-` names (`decisions.md` B03, S08), CRLF scripts, non-login `PATH`, and `Ctrl+C` killing `wsl.exe` before `colab stop`. Fix: `shell=False`, stage ASCII files (`0001.flac`) via `wslpath -u`, write `\n` scripts, and run one WSL helper streaming per-file results with signal traps calling `colab stop`.
4. **Privacy gaps?** Anonymize filenames; suppress transcript stdout from Colab logs; verify AI Pro retention/training terms; require explicit paths (no full-vault default) and warn audio cannot be secret-redacted (`decisions.md` G6, F07); never install Colab CLI's agent skill unreviewed (`decisions.md` G).
5. **Conflicts?** `phase-3b.md` (Machine and tools), `README.md` (Adding each type), and `extract.py` say "nothing is uploaded" (all need updates if approved); standalone `colab_transcribe.py` breaks J3 ("only `extract.py` writes there", `README.md` Folder Structure); skipping Vulkan/desktop bypasses J1/J5; preserve A7 (no-audio check) and B12 (isolated Neon snapshot).

## Not done
- None.

## Could not verify
- Live Colab CLI, WSL2, or hardware benchmarks (sandboxed, review-only).

## Files changed
- `handoffs/2026-12-12-colab-plan-review/RESULT.md`
