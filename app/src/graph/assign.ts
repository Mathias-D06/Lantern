// Which cluster is which constellation (Y5, Y8). The pages are replayed oldest first, and a cluster changes its figure
// only at the moment it gains a page itself: so the sky somebody knows stays the way they know it.
import type { FigureRow } from "./figure-row";
import { REAL } from "./figures";
import { CHINESE } from "./figures-cn";
import { rng } from "./random";
import type { Whole } from "./types";

export type Kind = "real" | "chinese" | "invented";
export interface Figure {
  id: string;
  name: string;
  kind: Kind;
  /** Stars within a circle of radius 1, y up; their magnitudes; and the lines between them, as pairs of star numbers. */
  at: [number, number][];
  mag: number[];
  lines: [number, number][];
  /** Degrees from its middle to its furthest star. */
  span: number;
}

/** 0 to 3: figures of up to 4, 8 and 14 stars and larger ones, for clusters of as many pages. */
export const band = (stars: number) => (stars < 2 ? -1 : stars < 5 ? 0 : stars < 9 ? 1 : stars < 15 ? 2 : 3);

const FAMOUS = "Ori UMa Sco Cyg Leo Cas Cru Tau Gem Sgr Peg And Lyr Aql CMa Per Cen Vir Boo UMi Her Dra".split(" ");

function unpack(kind: Kind) {
  return ([id, name, rank, span, stars, ends]: FigureRow) => {
    const at: [number, number][] = [];
    const mag: number[] = [];
    for (let k = 0; k < stars.length; k += 3) {
      at.push([stars[k] / 1000, stars[k + 1] / 1000]);
      mag.push(stars[k + 2] / 100);
    }
    const lines: [number, number][] = [];
    for (let k = 0; k < ends.length; k += 2) lines.push([ends[k], ends[k + 1]]);
    const known = FAMOUS.indexOf(id);
    // After the famous ones by hand: by rank, then by how much light they give together.
    const fame = known >= 0 ? known - 100 : 100 * rank - 20 * mag.reduce((s, m) => s + 2.512 ** -m, 0);
    return { id, name, kind, at, mag, lines, span, fame };
  };
}
const byFame = (rows: readonly FigureRow[], kind: Kind) => rows.map(unpack(kind)).sort((a, b) => a.fame - b.fame || (a.id < b.id ? -1 : 1));
/** Most famous first, real ones before Chinese ones. */
export const CATALOGUE: readonly Figure[] = [...byFame(REAL, "real"), ...byFame(CHINESE, "chinese")];
const PLACE = new Map(CATALOGUE.map((f, i) => [f, i]));

/** Each cluster's figure, or null for a cluster of one page. `upTo`: as it was when there were only so many pages. */
export function assign(whole: Pick<Whole, "clusterOf" | "clusters" | "ids">, upTo = whole.clusterOf.length): (Figure | null)[] {
  const K = whole.clusters.length;
  const size = new Int32Array(K);
  const settled = new Int8Array(K).fill(-1); // the band it has the figure it aimed for in
  const worn: (Figure | null)[] = new Array(K).fill(null);
  const oldest: string[] = new Array(K);
  const free = new Set(CATALOGUE);
  /** The most famous free figure of band b, or else of the next smaller one, with at most so many stars. */
  const best = (b: number, most: number) => {
    for (const kind of ["real", "chinese"]) for (let k = b; k >= 0; k--) {
      for (const f of free) if (f.kind === kind && band(f.at.length) === k && f.at.length <= most) return f;
    }
    return null;
  };
  // A set keeps the order things were added in, so what comes back is put in its place by sorting.
  const wear = (c: number, f: Figure) => {
    const old = worn[c];
    free.delete(f);
    worn[c] = f;
    if (!old || old.kind === "invented") return;
    const all = [...free, old].sort((a, b) => PLACE.get(a)! - PLACE.get(b)!);
    free.clear();
    for (const g of all) free.add(g);
  };
  const better = (f: Figure, than: Figure) => band(f.at.length) > band(than.at.length) || (band(f.at.length) === band(than.at.length) && PLACE.get(f)! < PLACE.get(than)!);

  for (let i = 0; i < upTo; i++) {
    const c = whole.clusterOf[i];
    oldest[c] ??= whole.ids[i];
    const s = ++size[c];
    const b = band(s);
    if (b < 0) continue;
    const now = worn[c];
    const standIn = now?.kind !== "real";
    const small = !standIn && band(now!.at.length) < b; // it was all there was: it still wants one of its own size
    if (settled[c] === b && !standIn && !small) continue;
    // It aims for the most famous one there is, and takes it once it has a page for every star. Nothing is kept for it.
    const aim = best(b, Infinity);
    if ((settled[c] !== b || (small && aim && band(aim.at.length) > band(now!.at.length))) && aim && aim.at.length <= s && (standIn ? aim.kind === "real" || now?.kind !== "chinese" || better(aim, now) : aim.kind === "real" && better(aim, now))) {
      wear(c, aim);
      settled[c] = b;
    } else if (standIn) {
      const f = best(b, s);
      if (f && (!now || f.kind === "real" || now.kind === "invented")) wear(c, f);
      else if (!f && now?.kind !== "chinese") worn[c] = invent(oldest[c], s < 3 ? 2 : [3, 5, 9, 15][b]);
    }
  }
  return worn;
}

// --- Figures of our own, once the real ones have run out ---

const across = (a: number[], b: number[], c: number[], d: number[]) => {
  const side = (p: number[], q: number[], r: number[]) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
};

/** A chain of n stars that wanders, sometimes with a branch or a closed loop, and never crosses itself. */
export function invent(from: string, n: number): Figure {
  let h = 2166136261;
  for (const ch of from) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const { u } = rng(h);
  for (let k = 0; k < 9; k++) u();
  for (;;) {
    const at: [number, number][] = [[0, 0]];
    const lines: [number, number][] = [];
    let dir = 2 * Math.PI * u();
    for (let i = 1; i < n; i++) {
      for (let tries = 0; tries < 40 && at.length === i; tries++) {
        const on = u() < 0.78 ? i - 1 : Math.floor(u() * i);
        const a = dir + (u() - 0.5) * 2.1 + (on === i - 1 ? 0 : 1.6 * (u() < 0.5 ? 1 : -1));
        const l = 0.55 + 0.9 * u() * u();
        const p: [number, number] = [at[on][0] + l * Math.cos(a), at[on][1] + l * Math.sin(a)];
        if (at.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.42) || lines.some(([s, t]) => across(at[s], at[t], at[on], p))) continue;
        at.push(p);
        lines.push([on, i]);
        if (on === i - 1) dir = a;
      }
      if (at.length === i) break; // walled in
    }
    if (at.length < n) continue;
    if (n > 4 && u() < 0.4) {
      const a = Math.floor(u() * (n - 3));
      const b = [a + 2, a + 3].find((q) => Math.hypot(at[a][0] - at[q][0], at[a][1] - at[q][1]) < 1.5 && !lines.some(([s, t]) => across(at[s], at[t], at[a], at[q])));
      if (b !== undefined) lines.push([a, b]);
    }
    const [xs, ys] = [at.map((p) => p[0]), at.map((p) => p[1])];
    const [mx, my] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
    const far = Math.max(...at.map((p) => Math.hypot(p[0] - mx, p[1] - my)));
    return { id: `own ${from}`, name: "", kind: "invented", at: at.map(([x, y]) => [(x - mx) / far, (y - my) / far]), mag: at.map(() => 2 + 3 * u()), lines, span: 14 };
  }
}
