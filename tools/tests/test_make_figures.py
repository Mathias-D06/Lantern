"""Tests for tools/make_figures.py on synthetic d3-celestial data (docs/plans/phase-11.md)."""
import contextlib
import io
import json
import math
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import make_figures as mf  # noqa: E402


def fc(features):
    return {"type": "FeatureCollection", "features": features}


def line_feat(fid, polylines, rank="1"):
    props = {} if rank is None else {"rank": rank}
    return {
        "type": "Feature",
        "id": fid,
        "properties": props,
        "geometry": {"type": "MultiLineString", "coordinates": polylines},
    }


def meta_feat(fid, **props):
    return {"type": "Feature", "id": fid, "properties": props, "geometry": {"type": "Point", "coordinates": [0, 0]}}


def star_feat(sid, lon, lat, mag):
    return {
        "type": "Feature",
        "id": sid,
        "properties": {"mag": mag, "bv": "0.0"},
        "geometry": {"type": "Point", "coordinates": [lon, lat]},
    }


def parse_ts_rows(text, export_name):
    """Parse rows from a generated figures*.ts file and verify its envelope."""
    lines = text.splitlines()
    marker = f"export const {export_name}: readonly FigureRow[] = ["
    start = next(i for i, line in enumerate(lines) if line.startswith(marker))
    if lines[start] == f"{marker}];":
        return []
    rows = []
    for line in lines[start + 1 :]:
        if line == "];":
            break
        assert line.startswith("  ") and line.endswith(","), f"unexpected row line: {line!r}"
        rows.append(json.loads(line[2:-1]))
    return rows


def unpack_stars(packed):
    assert len(packed) % 3 == 0
    return [(packed[i], packed[i + 1], packed[i + 2]) for i in range(0, len(packed), 3)]


def unpack_lines(lines):
    assert len(lines) % 2 == 0
    return [(lines[i], lines[i + 1]) for i in range(0, len(lines), 2)]


def comment_text(ts_text):
    """Join comment lines from the top of a generated file with single spaces."""
    parts = []
    for line in ts_text.splitlines():
        if not line.startswith("//"):
            break
        body = line[2:].strip()
        if body:
            parts.append(body)
    return " ".join(parts)


class MakeFiguresTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.src = self.tmp / "data"
        self.out = self.tmp / "out"

    def write_dataset(self, *, real_lines=(), real_meta=(), stars=(), cn_lines=(), cn_meta=(), src=None):
        folder = src or self.src
        folder.mkdir(parents=True, exist_ok=True)
        files = {
            "constellations.lines.json": fc(list(real_lines)),
            "constellations.json": fc(list(real_meta)),
            "stars.6.json": fc(list(stars)),
            "constellations.lines.cn.json": fc(list(cn_lines)),
            "constellations.cn.json": fc(list(cn_meta)),
        }
        for name, data in files.items():
            (folder / name).write_text(json.dumps(data), encoding="utf-8", newline="\n")

    def run_cli(self, src=None, out=None):
        out_buf, err_buf = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out_buf), contextlib.redirect_stderr(err_buf):
            code = mf.main([str(src or self.src), "--out", str(out or self.out)])
        return code, out_buf.getvalue(), err_buf.getvalue()

    def test_wrap_around_antimeridian_keeps_line_lengths(self):
        pts = [(176.0, 10.0), (-178.0, 12.0), (-176.0, 4.0), (178.0, 3.0)]
        self.write_dataset(
            real_lines=[line_feat("Wrp", [[list(pts[0]), list(pts[1]), list(pts[2]), list(pts[3]), list(pts[0])]])],
            real_meta=[meta_feat("Wrp", name="Wrapped")],
            stars=[star_feat(i, lon, lat, 2.0 + i * 0.5) for i, (lon, lat) in enumerate(pts)],
        )
        code, _, err = self.run_cli()
        self.assertEqual(code, 0, err)
        rows = parse_ts_rows((self.out / "figures.ts").read_text(encoding="utf-8"), "REAL")
        self.assertEqual(len(rows), 1)
        fid, name, rank, span, packed, lines = rows[0]
        self.assertEqual((fid, name, rank), ("Wrp", "Wrapped", 1))
        stars = unpack_stars(packed)
        self.assertEqual(len(stars), 4)
        # Furthest star is scaled to distance 1 (1000 thousandths), centred on bbox middle.
        xs = [x for x, _, _ in stars]
        ys = [y for _, y, _ in stars]
        self.assertLessEqual(abs(min(xs) + max(xs)), 1)
        self.assertLessEqual(abs(min(ys) + max(ys)), 1)
        max_r = max(math.hypot(x, y) for x, y, _ in stars)
        self.assertAlmostEqual(max_r, 1000.0, delta=2.0)
        # Every line length in degrees (scaled by span) matches the true spherical angle.
        vecs = [mf.to_unit(lon, lat) for lon, lat in pts]
        for a, b in unpack_lines(lines):
            proj_deg = math.hypot(stars[a][0] - stars[b][0], stars[a][1] - stars[b][1]) / 1000.0 * span
            sphere_deg = mf.angle_deg(vecs[a], vecs[b])
            self.assertAlmostEqual(proj_deg, sphere_deg, delta=0.15)

    def test_near_pole_not_stretched(self):
        # Two polar figures: one symmetric around the North Pole (degenerate north vector),
        # and one off-pole at lat 87..89 where naive lon/lat would stretch x by ~20x.
        pole_square = [(0.0, 88.0), (90.0, 88.0), (180.0, 88.0), (-90.0, 88.0)]
        off_pole = [(10.0, 87.0), (70.0, 87.0), (40.0, 89.0)]
        self.write_dataset(
            real_lines=[
                line_feat("Pol", [[list(p) for p in pole_square + [pole_square[0]]]]),
                line_feat("Off", [[list(p) for p in off_pole + [off_pole[0]]]]),
            ],
            real_meta=[meta_feat("Pol", name="Pole Square"), meta_feat("Off", name="Off Pole")],
            stars=[
                *[star_feat(i, lon, lat, 3.0) for i, (lon, lat) in enumerate(pole_square)],
                *[star_feat(10 + i, lon, lat, 3.5) for i, (lon, lat) in enumerate(off_pole)],
            ],
        )
        code, _, err = self.run_cli()
        self.assertEqual(code, 0, err)
        rows = {r[0]: r for r in parse_ts_rows((self.out / "figures.ts").read_text(encoding="utf-8"), "REAL")}

        # Square centered right on the pole: all 4 sides must be equal and match ~2.83 degrees.
        _, _, _, span_p, packed_p, lines_p = rows["Pol"]
        stars_p = unpack_stars(packed_p)
        vecs_p = [mf.to_unit(lon, lat) for lon, lat in pole_square]
        for a, b in unpack_lines(lines_p):
            proj_deg = math.hypot(stars_p[a][0] - stars_p[b][0], stars_p[a][1] - stars_p[b][1]) / 1000.0 * span_p
            self.assertAlmostEqual(proj_deg, mf.angle_deg(vecs_p[a], vecs_p[b]), delta=0.1)
        self.assertAlmostEqual(span_p, 2.0, delta=0.1)

        # Off-pole triangle: side lengths match true spherical angles (no cos(lat) stretching).
        _, _, _, span_o, packed_o, lines_o = rows["Off"]
        stars_o = unpack_stars(packed_o)
        vecs_o = [mf.to_unit(lon, lat) for lon, lat in off_pole]
        for a, b in unpack_lines(lines_o):
            proj_deg = math.hypot(stars_o[a][0] - stars_o[b][0], stars_o[a][1] - stars_o[b][1]) / 1000.0 * span_o
            self.assertAlmostEqual(proj_deg, mf.angle_deg(vecs_o[a], vecs_o[b]), delta=0.15)

    def test_east_left_north_up_orion_pair(self):
        # Betelgeuse (88.79, 7.41) is further east (higher lon) and north (higher lat) than Rigel (78.63, -8.20).
        betelgeuse = (88.79, 7.41)
        rigel = (78.63, -8.20)
        self.write_dataset(
            real_lines=[line_feat("Ori", [[list(betelgeuse), list(rigel)]], rank="1")],
            real_meta=[meta_feat("Ori", name="Orion")],
            stars=[
                star_feat(1, 88.79, 7.41, 0.45),
                star_feat(2, 78.63, -8.20, -1.46),  # negative mag packs as negative integer
            ],
        )
        code, _, err = self.run_cli()
        self.assertEqual(code, 0, err)
        rows = parse_ts_rows((self.out / "figures.ts").read_text(encoding="utf-8"), "REAL")
        stars = unpack_stars(rows[0][4])
        bx, by, bmag = stars[0]
        rx, ry, rmag = stars[1]
        self.assertLess(bx, rx)  # east is on the left (-x)
        self.assertGreater(by, ry)  # north is up (+y)
        self.assertEqual((bmag, rmag), (45, -146))

    def test_two_separate_pieces_dedup_and_unmatched_star(self):
        # Two disconnected pieces, plus a 4-decimal duplicate point, a zero-length segment,
        # a reversed duplicate line, and one star with no match within 0.1 deg.
        self.write_dataset(
            real_lines=[
                line_feat(
                    "Pie",
                    [
                        [[10.0, 20.0], [10.00001, 20.00001], [15.0, 22.0]],
                        [[20.0, 25.0], [25.0, 21.0], [20.0, 25.0]],
                    ],
                    rank="2",
                )
            ],
            real_meta=[meta_feat("Pie", name="Pieces")],
            stars=[
                star_feat(1, 10.02, 20.01, 1.25),  # within 0.1 deg of (10, 20)
                star_feat(2, 15.0, 22.0, 2.5),
                star_feat(3, 20.0, 25.0, 3.75),
                star_feat(4, 25.25, 21.0, 0.5),  # 0.23 deg away from (25, 21) -> too far
            ],
        )
        code, out, err = self.run_cli()
        self.assertEqual(code, 0, err)
        rows = parse_ts_rows((self.out / "figures.ts").read_text(encoding="utf-8"), "REAL")
        _, _, rank, _, packed, lines = rows[0]
        self.assertEqual(rank, 2)
        stars = unpack_stars(packed)
        self.assertEqual(len(stars), 4)
        self.assertEqual([s[2] for s in stars], [125, 250, 375, 550])  # fallback 5.5 -> 550
        self.assertEqual(unpack_lines(lines), [(0, 1), (2, 3)])  # two separate pieces, no zero-len/dup
        self.assertIn("Pie", out)
        self.assertIn("25.0", out)

    def test_serpens_split_by_longitude(self):
        # Put Cauda (east, larger lon ~ -85) BEFORE Caput (west, smaller lon ~ -125) to prove
        # the split uses longitude rather than input order.
        cauda_pts = [[-88.0, -5.0], [-82.0, 2.0]]
        caput_pts = [[-128.0, 5.0], [-122.0, 15.0]]
        self.write_dataset(
            real_lines=[
                line_feat("Ser", [cauda_pts], rank="2"),
                line_feat("Ser", [caput_pts], rank="2"),
            ],
            real_meta=[
                meta_feat("Ser", name="Serpens"),
                meta_feat("Ser", name="Serpens"),
            ],
            stars=[
                star_feat(1, -88.0, -5.0, 3.0),
                star_feat(2, -82.0, 2.0, 4.0),
                star_feat(3, -128.0, 5.0, 2.63),
                star_feat(4, -122.0, 15.0, 3.5),
            ],
        )
        code, _, err = self.run_cli()
        self.assertEqual(code, 0, err)
        rows = parse_ts_rows((self.out / "figures.ts").read_text(encoding="utf-8"), "REAL")
        self.assertEqual([(r[0], r[1]) for r in rows], [("Ser1", "Serpens Caput"), ("Ser2", "Serpens Cauda")])
        # Caput has the 2.63 mag star (263), Cauda has the 3.00 and 4.00 mag stars.
        self.assertEqual([s[2] for s in unpack_stars(rows[0][4])], [263, 350])
        self.assertEqual([s[2] for s in unpack_stars(rows[1][4])], [300, 400])

    def test_chinese_filter_keeps_and_drops_right_ones(self):
        # Two real figures:
        # - Small (4 stars around lon 10..13)
        # - Big (8 stars around lon 50..57)
        small_pts = [(10.0, 10.0), (11.0, 10.0), (12.0, 11.0), (13.0, 10.0)]
        big_pts = [(50.0 + i, 20.0 + (i % 2)) for i in range(8)]
        all_stars = [
            *[star_feat(i, lon, lat, 2.0) for i, (lon, lat) in enumerate(small_pts)],
            *[star_feat(20 + i, lon, lat, 2.5) for i, (lon, lat) in enumerate(big_pts)],
            star_feat(100, 80.0, -10.0, 3.0),
            star_feat(101, 82.0, -11.0, 3.2),
            star_feat(102, 84.0, -9.0, 3.4),
        ]

        # Chinese figures:
        # 1: 2 stars -> DROP (< 3 stars)
        # 2: 5 stars, 3 within 0.2 deg of Small (3/5 = 60%) -> DROP
        # 3: 3 stars, all 3 within 0.2 deg of Big, a small part of it, as the Plough is of Ursa Major -> DROP
        # 4: 4 stars, 2 within 0.2 deg of Small (2/4 = 50% < 60%) -> KEEP
        # 5: 3 stars at 0.3 deg from Small (outside 0.2 deg) -> KEEP
        # 6: 4 stars: 2 match Small (2/4 = 50% of Small, 50% of CN) + 2 match Big (2/8 of Big, 50% of CN) -> KEEP
        # 7: 3 independent stars -> KEEP (also tests non-ASCII pinyin in JSON output); a 4th that no line reaches is left out
        cn_lines = [
            line_feat("1", [[[80.0, -10.0], [82.0, -11.0]]]),
            line_feat("2", [[[10.05, 10.0], [11.0, 10.05], [12.0, 10.95], [16.0, 14.0], [17.0, 15.0]]]),
            line_feat("3", [[[50.0, 20.0], [51.0, 21.0], [52.0, 20.0]]]),
            line_feat("4", [[[10.0, 10.0], [11.0, 10.0], [18.0, 12.0], [19.0, 13.0]]]),
            line_feat("5", [[[10.0, 10.3], [11.0, 10.3], [12.0, 11.3]]]),
            line_feat("6", [[[10.0, 10.0], [11.0, 10.0], [50.0, 20.0], [51.0, 21.0]]]),
            line_feat("7", [[[80.0, -10.0], [82.0, -11.0], [84.0, -9.0]], [[95.0, -9.0]]]),
        ]
        cn_meta = [
            meta_feat("1", en="Pair", pinyin="Dui"),
            meta_feat("2", en="Copy", pinyin="Fu"),
            meta_feat("3", en="SmallInBig", pinyin="Xiao"),
            meta_feat("4", en="HalfMatch", pinyin="Ban"),
            meta_feat("5", en="Offset", pinyin="Pian"),
            meta_feat("6", en="Bridge", pinyin="Qiao"),
            meta_feat("7", en="Net", pinyin="Bì Xiù"),
        ]
        self.write_dataset(
            real_lines=[
                line_feat("Sml", [[list(p) for p in small_pts]]),
                line_feat("Big", [[list(p) for p in big_pts]]),
            ],
            real_meta=[meta_feat("Sml", name="Small"), meta_feat("Big", name="Big")],
            stars=all_stars,
            cn_lines=cn_lines,
            cn_meta=cn_meta,
        )
        code, out, err = self.run_cli()
        self.assertEqual(code, 0, err)
        cn_text = (self.out / "figures-cn.ts").read_text(encoding="utf-8")
        rows = parse_ts_rows(cn_text, "CHINESE")
        self.assertEqual([r[0] for r in rows], ["cn4", "cn5", "cn6", "cn7"])
        by_id = {r[0]: r for r in rows}
        self.assertEqual(by_id["cn7"][1], "Net (Bì Xiù)")
        self.assertEqual(len(unpack_stars(by_id["cn7"][4])), 3)
        self.assertIn("Net (Bì Xiù)", cn_text)  # ensure_ascii=False preserves UTF-8
        self.assertIn("cn1", out)
        self.assertIn("cn2", out)
        self.assertIn("cn3", out)
        self.assertIn("Sml", out)

    def test_determinism_notices_and_line_endings(self):
        pts_a = [[10.0, 20.0], [12.0, 22.0], [14.0, 19.0]]
        pts_b = [[30.0, -10.0], [32.0, -12.0], [35.0, -8.0]]
        cn_pts_1 = [[100.0, 10.0], [102.0, 12.0], [104.0, 9.0]]
        cn_pts_2 = [[120.0, -10.0], [122.0, -12.0], [124.0, -8.0]]
        all_stars = [
            *[star_feat(i, lon, lat, 2.5) for i, (lon, lat) in enumerate(pts_a + pts_b)],
            *[star_feat(20 + i, lon, lat, 3.0) for i, (lon, lat) in enumerate(cn_pts_1 + cn_pts_2)],
        ]
        self.write_dataset(
            real_lines=[line_feat("Zet", [pts_b]), line_feat("Alp", [pts_a])],
            real_meta=[meta_feat("Zet", name="Zeta"), meta_feat("Alp", name="Alpha")],
            stars=all_stars,
            cn_lines=[line_feat("2", [cn_pts_2]), line_feat("1", [cn_pts_1])],
            cn_meta=[meta_feat("1", en="One", pinyin="Yi"), meta_feat("2", en="Two", pinyin="Er")],
        )
        code1, _, err1 = self.run_cli()
        self.assertEqual(code1, 0, err1)
        real_1 = (self.out / "figures.ts").read_bytes()
        cn_1 = (self.out / "figures-cn.ts").read_bytes()

        # Second run with reversed feature order must yield byte-identical output.
        src2 = self.tmp / "data2"
        out2 = self.tmp / "out2"
        self.write_dataset(
            real_lines=[line_feat("Alp", [pts_a]), line_feat("Zet", [pts_b])],
            real_meta=[meta_feat("Alp", name="Alpha"), meta_feat("Zet", name="Zeta")],
            stars=list(reversed(all_stars)),
            cn_lines=[line_feat("1", [cn_pts_1]), line_feat("2", [cn_pts_2])],
            cn_meta=[meta_feat("2", en="Two", pinyin="Er"), meta_feat("1", en="One", pinyin="Yi")],
            src=src2,
        )
        code2, _, err2 = self.run_cli(src=src2, out=out2)
        self.assertEqual(code2, 0, err2)
        self.assertEqual((out2 / "figures.ts").read_bytes(), real_1)
        self.assertEqual((out2 / "figures-cn.ts").read_bytes(), cn_1)

        # Verify LF line endings, header, notices, import and sorted ids.
        for raw, notice, export in (
            (real_1, mf.NOTICE_REAL, "REAL"),
            (cn_1, mf.NOTICE_CN, "CHINESE"),
        ):
            self.assertNotIn(b"\r\n", raw)
            self.assertTrue(raw.endswith(b"\n"))
            text = raw.decode("utf-8")
            self.assertIn("Generated by tools/make_figures.py", text)
            self.assertIn(notice, comment_text(text))
            self.assertIn('import type { FigureRow } from "./figure-row";', text)
            rows = parse_ts_rows(text, export)
            self.assertEqual([r[0] for r in rows], sorted(r[0] for r in rows))

    def test_missing_file_writes_nothing(self):
        self.write_dataset(
            real_lines=[line_feat("And", [[[10.0, 20.0], [12.0, 22.0]]])],
            real_meta=[meta_feat("And", name="Andromeda")],
            stars=[star_feat(1, 10.0, 20.0, 2.0), star_feat(2, 12.0, 22.0, 2.5)],
        )
        (self.src / "constellations.cn.json").unlink()
        code, _, err = self.run_cli()
        self.assertEqual(code, 1)
        self.assertIn("missing file", err)
        self.assertFalse(self.out.exists())

    def test_unknown_shape_writes_nothing(self):
        self.write_dataset(
            real_lines=[line_feat("And", [[[10.0, 20.0], [12.0, 22.0]]])],
            real_meta=[meta_feat("And", name="Andromeda")],
            stars=[star_feat(1, 10.0, 20.0, 2.0), star_feat(2, 12.0, 22.0, 2.5)],
            cn_lines=[
                {
                    "type": "Feature",
                    "id": "1",
                    "properties": {"rank": "1"},
                    "geometry": {"type": "Polygon", "coordinates": [[[[0, 0], [1, 0], [1, 1], [0, 0]]]]},
                }
            ],
            cn_meta=[meta_feat("1", en="Bad", pinyin="Huai")],
        )
        code, _, err = self.run_cli()
        self.assertEqual(code, 1)
        self.assertIn("MultiLineString", err)
        self.assertFalse(self.out.exists())

        # Non-Point geometry in stars.6.json also fails cleanly and writes nothing.
        src_bad_star = self.tmp / "bad_star"
        out_bad_star = self.tmp / "out_bad_star"
        self.write_dataset(
            stars=[{"type": "Feature", "id": 1, "properties": {"mag": 2.0}, "geometry": {"type": "LineString", "coordinates": [[0, 0], [1, 1]]}}],
            src=src_bad_star,
        )
        code2, _, err2 = self.run_cli(src=src_bad_star, out=out_bad_star)
        self.assertEqual(code2, 1)
        self.assertIn("Point", err2)
        self.assertFalse(out_bad_star.exists())


if __name__ == "__main__":
    unittest.main()
