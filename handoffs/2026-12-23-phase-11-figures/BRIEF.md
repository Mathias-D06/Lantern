---
from: lead
to: neon
status: reviewed
isolate: true
base: 9a52eef
may_read: ["AGENTS.md", "docs/plans/phase-11.md", "tools/", "app/src/graph/"]
may_write: ["handoffs/2026-12-23-phase-11-figures/RESULT.md", "tools/make_figures.py", "tools/tests/test_make_figures.py"]
tools_assumed: ["PowerShell 5.1", "Python 3"]
---
# Star data converter

## Goal
Write `tools/make_figures.py`, a standard-library Python script that turns d3-celestial 0.7.35's data files into two compact TypeScript modules, and its unit tests. The real files aren't in your snapshot; I run the script on them after you.

## Inputs
1. `docs/plans/phase-11.md`, "The constellations" and "Data and licences".
2. `tools/build_graph.py` and `tools/tests/test_build_graph.py` for the house style (docstring, argparse, unittest).

The files are GeoJSON FeatureCollections, positions `[lon, lat]` in degrees, lon -180..180 = right ascension:
- `constellations.lines.json`: 89 features, `{"id":"And","properties":{"rank":"1"},"geometry":{"type":"MultiLineString","coordinates":[[[30.97,42.33],[17.43,35.62]],[...]]}}`. `Ser` comes twice: the one further west (smaller lon) is Caput, the other Cauda.
- `constellations.json`: 89 features, `{"id":"And","properties":{"name":"Andromeda",...}}`.
- `stars.6.json`: 5,044 features, `{"id":88,"properties":{"mag":5.71,"bv":"0.911"},"geometry":{"type":"Point","coordinates":[0.2691,-48.8099]}}`.
- `constellations.lines.cn.json`: 312 features like the lines file, ids "1".."312". `constellations.cn.json`: same ids, properties `en` ("Net") and `pinyin` ("Bi Xiu").

## What it does
`python tools/make_figures.py <folder> [--out app/src/graph]` writes `figures.ts` (89 real) and `figures-cn.ts` (Chinese). For each feature:
1. Stars = the distinct points of its lines (equal after rounding to 4 decimals), in order of first appearance. Lines = distinct index pairs, no zero-length ones.
2. Brightness = `mag` of the nearest star in `stars.6.json` within 0.1 degrees (true angle on the sphere), else 5.5; print each point without a match.
3. Projection: centre = the normalised mean of the stars' unit vectors; azimuthal equidistant around it; north up (+y), **east on the left (-x)**. Work with vectors, so nothing breaks at lon ±180.
4. Then centre on the middle of the bounding box and scale so that the furthest star is at distance 1. `span` = that distance in degrees before scaling, one decimal.
5. Chinese only: leave out figures with fewer than 3 stars, and those where at least 60% of the stars lie within 0.2 degrees of stars of a single real figure that together are at least half of that real figure's stars. Print what was left out.

Output rows, one line each, integers for size: `[id, name, rank, span, [x,y,mag, x,y,mag, ...], [a,b, a,b, ...]]` with x, y in thousandths and mag in hundredths. Ids: `And`, `Ser1` "Serpens Caput", `Ser2` "Serpens Cauda", `cn1`. Chinese name: `Net (Bi Xiu)`. Each module: a header comment that it's generated and by what, then the notices below, then
`import type { FigureRow } from "./figure-row";` and `export const REAL: readonly FigureRow[] = [` or `export const CHINESE: ...`. Sort by id, so output is the same on every run. UTF-8, `\n` line ends. Strings through `json.dumps(..., ensure_ascii=False)`.

Notices (constants in the script, wrapped as comments):
- `figures.ts`: "Constellation lines and star data from d3-celestial 0.7.35, Copyright (c) 2015, Olaf Frohn, BSD-3-Clause; full text in THIRD-PARTY.md. Line patterns after the IAU and Sky & Telescope charts (Alan MacRobert, Roger Sinnott, Rick Fienberg), CC BY 3.0. Changed: projected, scaled and packed."
- `figures-cn.ts`: "Traditional Chinese star figures from Stellarium's Chinese sky culture (Karrie Berglund, Sun Shuwei and the Stellarium team), CC BY-SA 4.0, by way of d3-celestial 0.7.35. Changed: projected, scaled and packed. This file stays under CC BY-SA 4.0."

It never downloads. A missing file or an unknown shape ends with a clear message and exit code 1, and nothing is written unless both modules are ready.

## Done when
`C:\Users\mathi\AppData\Local\Python\bin\python.exe -m unittest tools.tests.test_make_figures` (or run by path) passes, on small made-up data in a temporary folder, covering: a figure across lon ±180 keeps its line lengths (compare with angles on the sphere); a figure near the pole isn't stretched; east is left and north is up, on an Orion-like pair (Betelgeuse 88.79, 7.41 ends upper left of Rigel 78.63, -8.20); two separate pieces; the unmatched star; Ser split; the Chinese filter keeps and drops the right ones; two runs give the same bytes; a missing file writes nothing. Put the real test output in RESULT.md.

## Do not
- Edit anything outside may_write, including this brief.
- Run git commands that change the repository.
- Add a dependency, or options nobody asked for.

## Notes on your tools
- Write `handoffs/2026-12-23-phase-11-figures/RESULT.md` first, as a stub, and fill it in as you go. Frontmatter
  `status: complete | partial | blocked`; headings `## Done`, `## Not done`, `## Could not verify`, `## Files changed`.
- Your shell is PowerShell 5.1. `python` and `py` fail in the sandbox; name `C:\Users\mathi\AppData\Local\Python\bin\python.exe`. No network.
