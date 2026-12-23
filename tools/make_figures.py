#!/usr/bin/env python3
"""Convert d3-celestial 0.7.35 star and constellation GeoJSON files into compact TypeScript modules.

Writes figures.ts (real constellations) and figures-cn.ts (traditional Chinese star figures) into
the output folder. Design: docs/plans/phase-11.md ("The constellations" and "Data and licences").

Usage: python tools/make_figures.py <folder> [--out app/src/graph]
"""
import argparse
import json
import math
import os
import sys
import textwrap
from collections import defaultdict
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent

MATCH_DEG = 0.1
OVERLAP_DEG = 0.2
FALLBACK_MAG = 5.5
MIN_CN_STARS = 3

NOTICE_REAL = (
    "Constellation lines and star data from d3-celestial 0.7.35, "
    "Copyright (c) 2015, Olaf Frohn, BSD-3-Clause; full text in THIRD-PARTY.md. "
    "Line patterns after the IAU and Sky & Telescope charts "
    "(Alan MacRobert, Roger Sinnott, Rick Fienberg), CC BY 3.0. "
    "Changed: projected, scaled and packed."
)

NOTICE_CN = (
    "Traditional Chinese star figures from Stellarium's Chinese sky culture "
    "(Karrie Berglund, Sun Shuwei and the Stellarium team), CC BY-SA 4.0, "
    "by way of d3-celestial 0.7.35. Changed: projected, scaled and packed. "
    "This file stays under CC BY-SA 4.0."
)


class DataError(Exception):
    """Raised when an input file is missing, unreadable, or has an unexpected shape."""


def _is_number(val):
    return isinstance(val, (int, float)) and not isinstance(val, bool) and math.isfinite(val)


def _dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _cross(a, b):
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


def _norm(v):
    return math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])


def _normalize(v):
    length = _norm(v)
    if length == 0.0:
        return None
    return (v[0] / length, v[1] / length, v[2] / length)


def to_unit(lon_deg, lat_deg):
    """3D unit vector on the celestial sphere for [lon, lat] in degrees."""
    lon = math.radians(lon_deg)
    lat = math.radians(lat_deg)
    cos_lat = math.cos(lat)
    return (cos_lat * math.cos(lon), cos_lat * math.sin(lon), math.sin(lat))


def angle_deg(u, v):
    """True spherical angle in degrees between two unit vectors."""
    return 2.0 * math.degrees(math.asin(min(1.0, math.dist(u, v) * 0.5)))


def read_collection(path):
    """Read and validate a GeoJSON FeatureCollection."""
    if not path.is_file():
        raise DataError(f"missing file: {path}")
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise DataError(f"cannot read {path.name}: {exc}") from exc
    if not isinstance(data, dict) or data.get("type") != "FeatureCollection":
        raise DataError(f"{path.name}: expected a GeoJSON FeatureCollection")
    features = data.get("features")
    if not isinstance(features, list):
        raise DataError(f"{path.name}: missing 'features' list")
    for idx, feat in enumerate(features):
        if not isinstance(feat, dict):
            raise DataError(f"{path.name}: feature #{idx} is not an object")
        ftype = feat.get("type")
        if ftype is not None and ftype != "Feature":
            raise DataError(f"{path.name}: feature #{idx} has unexpected type {ftype!r}")
    return features


def _parse_point(coords, label):
    if not isinstance(coords, list) or len(coords) < 2 or not (_is_number(coords[0]) and _is_number(coords[1])):
        raise DataError(f"{label}: expected [lon, lat] numbers")
    return float(coords[0]), float(coords[1])


def load_stars(path):
    """Load stars.6.json into 1-degree declination buckets for exact nearest-star lookup."""
    features = read_collection(path)
    buckets = defaultdict(list)
    for idx, feat in enumerate(features):
        label = f"{path.name} feature #{idx}"
        geom = feat.get("geometry")
        if not isinstance(geom, dict) or geom.get("type") != "Point":
            raise DataError(f"{label}: expected Point geometry")
        lon, lat = _parse_point(geom.get("coordinates"), label)
        props = feat.get("properties")
        if not isinstance(props, dict) or not _is_number(props.get("mag")):
            raise DataError(f"{label}: missing numeric 'mag' property")
        star_id = str(feat.get("id", idx))
        buckets[math.floor(lat)].append((lat, to_unit(lon, lat), float(props["mag"]), star_id))
    return buckets


def match_mag(lat, unit_vec, star_buckets):
    """Return (mag, matched) for the nearest star within MATCH_DEG, else (FALLBACK_MAG, False)."""
    best = None
    lo = math.floor(lat - MATCH_DEG)
    hi = math.floor(lat + MATCH_DEG)
    for bucket in range(lo, hi + 1):
        for s_lat, s_vec, s_mag, s_id in star_buckets.get(bucket, ()):
            if abs(s_lat - lat) > MATCH_DEG:
                continue
            ang = angle_deg(unit_vec, s_vec)
            if ang <= MATCH_DEG:
                cand = (ang, s_mag, s_id)
                if best is None or cand < best:
                    best = cand
    if best is None:
        return FALLBACK_MAG, False
    return best[1], True


def load_meta(path):
    """Load id -> properties map from constellations.json or constellations.cn.json."""
    features = read_collection(path)
    meta = {}
    for idx, feat in enumerate(features):
        fid = feat.get("id")
        props = feat.get("properties")
        if fid is None or not isinstance(props, dict):
            raise DataError(f"{path.name} feature #{idx}: missing id or properties")
        meta[str(fid)] = props
    return meta


def extract_stars_and_lines(feature, label):
    """Extract distinct stars (rounded to 4 decimals, first-seen order) and distinct non-zero line pairs."""
    geom = feature.get("geometry")
    if not isinstance(geom, dict) or geom.get("type") != "MultiLineString":
        raise DataError(f"{label}: expected MultiLineString geometry")
    coords = geom.get("coordinates")
    if not isinstance(coords, list):
        raise DataError(f"{label}: MultiLineString coordinates must be a list")

    stars = []
    index_by_key = {}
    lines = []
    seen_lines = set()

    for p_idx, polyline in enumerate(coords):
        if not isinstance(polyline, list):
            raise DataError(f"{label}: polyline #{p_idx} is not a list")
        prev = None
        for pt_idx, pt in enumerate(polyline):
            lon, lat = _parse_point(pt, f"{label} polyline #{p_idx} point #{pt_idx}")
            r_lon = round(lon, 4)
            if r_lon == -180.0:
                r_lon = 180.0
            key = (r_lon, round(lat, 4))
            idx = index_by_key.get(key)
            if idx is None:
                idx = len(stars)
                index_by_key[key] = idx
                stars.append((lon, lat))
            if prev is not None and prev != idx:
                pair = (prev, idx) if prev < idx else (idx, prev)
                if pair not in seen_lines:
                    seen_lines.add(pair)
                    lines.extend(pair)
            prev = idx

    return stars, lines


def _parse_rank(line_props, meta_props, label, required=True):
    raw = line_props.get("rank")
    if raw is None or raw == "":
        raw = meta_props.get("rank")
    if raw is None or raw == "":
        if required:
            raise DataError(f"{label}: missing 'rank'")
        return 3
    if isinstance(raw, bool):
        raise DataError(f"{label}: invalid 'rank' {raw!r}")
    if isinstance(raw, int):
        return raw
    if isinstance(raw, str):
        try:
            return int(raw.strip())
        except ValueError as exc:
            raise DataError(f"{label}: invalid 'rank' {raw!r}") from exc
    raise DataError(f"{label}: invalid 'rank' {raw!r}")


def _mean_center(vecs, label):
    sx = sum(v[0] for v in vecs)
    sy = sum(v[1] for v in vecs)
    sz = sum(v[2] for v in vecs)
    center = _normalize((sx, sy, sz))
    if center is None:
        raise DataError(f"{label}: degenerate star positions (zero mean vector)")
    return center


def project_figure(vecs, mags, label):
    """Project star unit vectors around their normalised mean: north +y, east -x, bbox-centred, unit radius."""
    center = _mean_center(vecs, label)
    pole = (0.0, 0.0, 1.0)
    dot_pc = _dot(pole, center)
    north_raw = (
        pole[0] - dot_pc * center[0],
        pole[1] - dot_pc * center[1],
        pole[2] - dot_pc * center[2],
    )
    if _norm(north_raw) < 1e-12:
        north = (-1.0, 0.0, 0.0) if center[2] > 0.0 else (1.0, 0.0, 0.0)
    else:
        north = _normalize(north_raw)
    # East is north x center; west (+x) is center x north so east lands on the left (-x).
    west = _normalize(_cross(center, north))

    projected = []
    for u in vecs:
        w = _dot(u, center)
        tx = _dot(u, west)
        ty = _dot(u, north)
        r = math.hypot(tx, ty)
        theta_deg = math.degrees(math.atan2(r, w))
        if r == 0.0:
            projected.append((theta_deg, 0.0) if w < 0.0 else (0.0, 0.0))
        else:
            scale = theta_deg / r
            projected.append((tx * scale, ty * scale))

    xs = [p[0] for p in projected]
    ys = [p[1] for p in projected]
    mx = 0.5 * (min(xs) + max(xs))
    my = 0.5 * (min(ys) + max(ys))
    shifted = [(x - mx, y - my) for x, y in projected]
    max_dist = max((math.hypot(x, y) for x, y in shifted), default=0.0)
    span = round(max_dist, 1)

    packed = []
    for (x, y), mag in zip(shifted, mags):
        if max_dist > 0.0:
            nx = round((x / max_dist) * 1000.0)
            ny = round((y / max_dist) * 1000.0)
        else:
            nx = 0
            ny = 0
        packed.extend((nx, ny, round(mag * 100.0)))

    return span, packed


def _center_and_radius(vecs, label):
    center = _mean_center(vecs, label)
    radius = max((angle_deg(center, v) for v in vecs), default=0.0)
    return center, radius


def _cn_overlaps_real(cn_vecs, cn_center, cn_radius, real_index):
    """Return the first real figure id that this Chinese figure duplicates, or None."""
    n_cn = len(cn_vecs)
    for r_id, r_vecs, r_center, r_radius in real_index:
        if angle_deg(cn_center, r_center) > cn_radius + r_radius + OVERLAP_DEG:
            continue
        matched_cn = set()
        matched_real = set()
        for ci, cv in enumerate(cn_vecs):
            for ri, rv in enumerate(r_vecs):
                if angle_deg(cv, rv) <= OVERLAP_DEG:
                    matched_cn.add(ci)
                    matched_real.add(ri)
        if 5 * len(matched_cn) >= 3 * n_cn and 2 * len(matched_real) >= len(r_vecs):
            return r_id
    return None


def _chinese_name(props, label):
    en = props.get("en")
    pinyin = props.get("pinyin")
    en_s = en.strip() if isinstance(en, str) else ""
    py_s = pinyin.strip() if isinstance(pinyin, str) else ""
    if en_s and py_s:
        return f"{en_s} ({py_s})"
    if en_s:
        return en_s
    if py_s:
        return py_s
    raise DataError(f"{label}: missing 'en' and 'pinyin' names")


def format_module(export_name, notice, rows):
    """Format a generated TypeScript module with header, licence notice, import and sorted rows."""
    lines = [
        "// Generated by tools/make_figures.py — do not edit by hand.",
        "//",
    ]
    for wrapped in textwrap.wrap(notice, width=96, break_long_words=False, break_on_hyphens=False):
        lines.append(f"// {wrapped}")
    lines.append("")
    lines.append('import type { FigureRow } from "./figure-row";')
    lines.append("")
    if rows:
        lines.append(f"export const {export_name}: readonly FigureRow[] = [")
        for row in rows:
            lines.append(f"  {json.dumps(row, ensure_ascii=False, separators=(',', ':'))},")
        lines.append("];")
    else:
        lines.append(f"export const {export_name}: readonly FigureRow[] = [];")
    return "\n".join(lines) + "\n"


def convert(folder):
    """Convert all five d3-celestial files in folder; return (figures_ts, figures_cn_ts, messages)."""
    star_buckets = load_stars(folder / "stars.6.json")
    real_lines = read_collection(folder / "constellations.lines.json")
    real_meta = load_meta(folder / "constellations.json")
    cn_lines = read_collection(folder / "constellations.lines.cn.json")
    cn_meta = load_meta(folder / "constellations.cn.json")

    messages = []

    # 1. Real constellations (with Ser split into Ser1 Caput / Ser2 Cauda).
    real_entries = []
    ser_entries = []
    seen_real_ids = set()

    for idx, feat in enumerate(real_lines):
        raw_id = feat.get("id")
        props = feat.get("properties")
        if raw_id is None or not isinstance(props, dict):
            raise DataError(f"constellations.lines.json feature #{idx}: missing id or properties")
        fid = str(raw_id)
        label = f"constellations.lines.json ({fid})"
        stars, lines = extract_stars_and_lines(feat, label)
        if not stars:
            raise DataError(f"{label}: constellation has no stars")
        vecs = [to_unit(lon, lat) for lon, lat in stars]
        if fid == "Ser":
            ser_entries.append((props, stars, vecs, lines))
        else:
            if fid in seen_real_ids:
                raise DataError(f"{label}: duplicate id {fid!r}")
            seen_real_ids.add(fid)
            meta = real_meta.get(fid)
            if meta is None or not isinstance(meta.get("name"), str) or not meta["name"].strip():
                raise DataError(f"{label}: missing name in constellations.json")
            rank = _parse_rank(props, meta, label, required=True)
            real_entries.append((fid, meta["name"].strip(), rank, stars, vecs, lines))

    if len(ser_entries) == 2:
        def _ser_lon(entry):
            c = _mean_center(entry[2], "constellations.lines.json (Ser)")
            return math.degrees(math.atan2(c[1], c[0]))

        ser_entries.sort(key=_ser_lon)
        ser_meta = real_meta.get("Ser", {})
        for fid, name, (props, stars, vecs, lines) in zip(
            ("Ser1", "Ser2"), ("Serpens Caput", "Serpens Cauda"), ser_entries
        ):
            rank = _parse_rank(props, real_meta.get(fid, ser_meta), f"constellations.lines.json ({fid})", required=True)
            real_entries.append((fid, name, rank, stars, vecs, lines))
    elif len(ser_entries) == 1:
        props, stars, vecs, lines = ser_entries[0]
        meta = real_meta.get("Ser")
        if meta is None or not isinstance(meta.get("name"), str) or not meta["name"].strip():
            raise DataError("constellations.lines.json (Ser): missing name in constellations.json")
        rank = _parse_rank(props, meta, "constellations.lines.json (Ser)", required=True)
        real_entries.append(("Ser", meta["name"].strip(), rank, stars, vecs, lines))
    elif len(ser_entries) > 2:
        raise DataError(f"constellations.lines.json: expected at most 2 'Ser' features, got {len(ser_entries)}")

    real_entries.sort(key=lambda e: e[0])
    real_rows = []
    real_index = []

    for fid, name, rank, stars, vecs, lines in real_entries:
        mags = []
        for (lon, lat), vec in zip(stars, vecs):
            mag, matched = match_mag(lat, vec, star_buckets)
            if not matched:
                messages.append(f"unmatched star in {fid}: ({lon}, {lat}) -> {FALLBACK_MAG}")
            mags.append(mag)
        span, packed = project_figure(vecs, mags, f"real figure {fid}")
        real_rows.append([fid, name, rank, span, packed, lines])
        center, radius = _center_and_radius(vecs, f"real figure {fid}")
        real_index.append((fid, vecs, center, radius))

    # 2. Chinese star figures.
    cn_entries = []
    seen_cn_ids = set()

    for idx, feat in enumerate(cn_lines):
        raw_id = feat.get("id")
        props = feat.get("properties")
        if raw_id is None or not isinstance(props, dict):
            raise DataError(f"constellations.lines.cn.json feature #{idx}: missing id or properties")
        key = str(raw_id)
        fid = f"cn{key}"
        label = f"constellations.lines.cn.json ({key})"
        if fid in seen_cn_ids:
            raise DataError(f"{label}: duplicate id {key!r}")
        seen_cn_ids.add(fid)
        meta = cn_meta.get(key)
        if meta is None:
            raise DataError(f"{label}: missing entry in constellations.cn.json")
        name = _chinese_name(meta, label)
        rank = _parse_rank(props, meta, label, required=False)
        stars, lines = extract_stars_and_lines(feat, label)
        cn_entries.append((fid, name, rank, stars, lines))

    cn_entries.sort(key=lambda e: e[0])
    cn_rows = []

    for fid, name, rank, stars, lines in cn_entries:
        if len(stars) < MIN_CN_STARS:
            noun = "star" if len(stars) == 1 else "stars"
            messages.append(f"left out {fid} ({name}): only {len(stars)} {noun}")
            continue
        vecs = [to_unit(lon, lat) for lon, lat in stars]
        center, radius = _center_and_radius(vecs, f"Chinese figure {fid}")
        overlap = _cn_overlaps_real(vecs, center, radius, real_index)
        if overlap is not None:
            messages.append(f"left out {fid} ({name}): overlaps {overlap}")
            continue
        mags = []
        for (lon, lat), vec in zip(stars, vecs):
            mag, matched = match_mag(lat, vec, star_buckets)
            if not matched:
                messages.append(f"unmatched star in {fid}: ({lon}, {lat}) -> {FALLBACK_MAG}")
            mags.append(mag)
        span, packed = project_figure(vecs, mags, f"Chinese figure {fid}")
        cn_rows.append([fid, name, rank, span, packed, lines])

    real_ts = format_module("REAL", NOTICE_REAL, real_rows)
    cn_ts = format_module("CHINESE", NOTICE_CN, cn_rows)
    return real_ts, cn_ts, messages


def _write_atomic(path, text):
    part = path.with_name(path.name + ".part")
    part.write_bytes(text.encode("utf-8"))
    os.replace(part, path)


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="Convert d3-celestial 0.7.35 GeoJSON files into figures.ts and figures-cn.ts."
    )
    parser.add_argument("folder", type=Path, help="folder with the d3-celestial data files")
    parser.add_argument(
        "--out",
        type=Path,
        default=REPO / "app" / "src" / "graph",
        help="output folder (default: app/src/graph)",
    )
    args = parser.parse_args(argv)
    if not args.folder.is_dir():
        print(f"error: {args.folder} is not a folder", file=sys.stderr)
        return 1
    try:
        real_ts, cn_ts, messages = convert(args.folder)
    except DataError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1

    for msg in messages:
        print(msg)

    args.out.mkdir(parents=True, exist_ok=True)
    _write_atomic(args.out / "figures.ts", real_ts)
    _write_atomic(args.out / "figures-cn.ts", cn_ts)
    return 0


if __name__ == "__main__":
    sys.exit(main())
