---
status: complete
---
# Star data converter — Result

## Done
- Implemented `tools/make_figures.py` using only the Python standard library, following `tools/build_graph.py`'s style (`argparse`, atomic writes, UTF-8 LF output, clear error reporting with exit code 1):
  - Validates all five GeoJSON `FeatureCollection` files (`stars.6.json`, `constellations.lines.json`, `constellations.json`, `constellations.lines.cn.json`, `constellations.cn.json`), rejecting missing files or unexpected geometry/JSON shapes before creating or writing any output.
  - Deduplicates stars per figure after rounding to 4 decimals in order of first appearance (normalising `-180.0` to `180.0`), and deduplicates undirected non-zero-length line pairs.
  - Splits `Ser` into `Ser1` (`"Serpens Caput"`, smaller centre longitude) and `Ser2` (`"Serpens Cauda"`).
  - Matches each star's `mag` to the nearest `stars.6.json` entry within `0.1°` true spherical angle (via 1° declination buckets for exact lookup), falling back to `5.5` and printing every unmatched point.
  - Projects star unit vectors with azimuthal equidistant projection around their normalised mean vector, north up (`+y`) and east on the left (`-x`), handling polar degeneracy smoothly; centres on the bounding-box midpoint, scales the furthest star to radius `1`, records `span` in degrees to one decimal, and packs `x`, `y` in thousandths and `mag` in hundredths.
  - Filters Chinese figures with fewer than 3 stars or overlapping a single real figure (`>= 60%` of the Chinese figure's stars within `0.2°` of stars comprising `>= 50%` of that real figure's stars, checked in exact integer arithmetic), printing every figure left out.
  - Emits `figures.ts` (`REAL`) and `figures-cn.ts` (`CHINESE`) sorted by `id`, one compact row per line through `json.dumps(..., ensure_ascii=False, separators=(",", ":"))`, with the generated-file header, wrapped licence notices (`NOTICE_REAL`, `NOTICE_CN`), `import type { FigureRow } from "./figure-row";`, UTF-8 encoding, and `\n` line endings.
- Wrote `tools/tests/test_make_figures.py` covering antimeridian wrap-around line lengths, near-pole (on-pole and off-pole) aspect preservation, east-left / north-up orientation on Betelgeuse/Rigel (and negative magnitudes), two separate pieces with deduplication and an unmatched star, `Ser` split by longitude regardless of input order, Chinese filter keep/drop boundaries, byte-identical determinism + notices + LF endings, missing files, and unknown geometry shapes.

### Real test output
Command:
`C:\Users\mathi\AppData\Local\Python\bin\python.exe -m unittest -v tools.tests.test_make_figures`

```text
test_chinese_filter_keeps_and_drops_right_ones (tools.tests.test_make_figures.MakeFiguresTest.test_chinese_filter_keeps_and_drops_right_ones) ... ok
test_determinism_notices_and_line_endings (tools.tests.test_make_figures.MakeFiguresTest.test_determinism_notices_and_line_endings) ... ok
test_east_left_north_up_orion_pair (tools.tests.test_make_figures.MakeFiguresTest.test_east_left_north_up_orion_pair) ... ok
test_missing_file_writes_nothing (tools.tests.test_make_figures.MakeFiguresTest.test_missing_file_writes_nothing) ... ok
test_near_pole_not_stretched (tools.tests.test_make_figures.MakeFiguresTest.test_near_pole_not_stretched) ... ok
test_serpens_split_by_longitude (tools.tests.test_make_figures.MakeFiguresTest.test_serpens_split_by_longitude) ... ok
test_two_separate_pieces_dedup_and_unmatched_star (tools.tests.test_make_figures.MakeFiguresTest.test_two_separate_pieces_dedup_and_unmatched_star) ... ok
test_unknown_shape_writes_nothing (tools.tests.test_make_figures.MakeFiguresTest.test_unknown_shape_writes_nothing) ... ok
test_wrap_around_antimeridian_keeps_line_lengths (tools.tests.test_make_figures.MakeFiguresTest.test_wrap_around_antimeridian_keeps_line_lengths) ... ok

----------------------------------------------------------------------
Ran 9 tests in 0.149s

OK
```

Also verified by path (`C:\Users\mathi\AppData\Local\Python\bin\python.exe tools/tests/test_make_figures.py`):
```text
.........
----------------------------------------------------------------------
Ran 9 tests in 0.124s

OK
```

## Not done
- None.

## Could not verify
- Running `tools/make_figures.py` against the actual d3-celestial 0.7.35 files (as noted in `BRIEF.md`, those files are not in this isolated snapshot and will be run by the lead afterward).
- TypeScript compilation against `app/src/graph/figure-row.ts` (does not exist in the repo yet).

## Files changed
- `handoffs/2026-12-23-phase-11-figures/RESULT.md`
- `tools/make_figures.py`
- `tools/tests/test_make_figures.py`
