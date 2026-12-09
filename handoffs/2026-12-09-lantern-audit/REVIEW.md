# Review: pre-Phase-4 audit of Lantern

Verdicts: `docs/decisions.md`, section "2026-12-09 — Pre-Phase-4 audit", rows L1, S01–S11, B01–B17, F01–F10, G.
Grouped list of accepted findings: `docs/audits/2026-12-pre-phase-4.md`.

Spot checks run by Claude, outside the sandbox, on fake data: S04, S05, S06, B01 (with a control), B03, B04, B08, B14;
read in the code: S01, S02, S09, B02, B09, B12, B17, F10. Privacy: canary token absent from all output; no command
named the real checkout; L1 (sandbox bypass) reproduced separately.
