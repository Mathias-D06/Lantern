// Phase 11: the brain's shape and who lives where on it, and which cluster is which constellation.
import { describe, expect, it } from "vitest";
import { assign, band, CATALOGUE, invent } from "./assign";
import { brain, places } from "./brain";
import { cellRadius, makeBrain } from "./brain.worker";
import { wholeOf } from "./data";
import { makeSky } from "./figure-layout";
import { demoSize, demoVault, inventGraph } from "./invent";
import { spotFor } from "./lettering";
import { Regions } from "./regions";
import { styleInfo } from "./registry";
import { bezier, tracts } from "./tracts";
import type { Whole } from "./types";

const whole = (pages: number, clusters: number | number[]) => wholeOf(inventGraph(pages, clusters));

describe("invented graphs", () => {
  it("come out the same every time, with the sizes asked for", () => {
    expect(inventGraph(300, 7)).toEqual(inventGraph(300, 7));
    const g = inventGraph(0, [1209, 1, 2, 40]);
    expect(g.clusters.map((c) => c.size)).toEqual([1209, 1, 2, 40]);
    expect(whole(400, 400).clusters).toHaveLength(400);
  });
  it.each([["1500", 1500, 19], ["1500,120", 1500, 120], ["99999,999", 10_000, 400], ["3,50", 3, 3], ["", 1500, 19], ["-5,-2", 1, 1], ["x,y", 1500, 19], ["0", 1, 1]])("--demo %j is kept within limits", (text, pages, clusters) => {
    expect(demoSize(text)).toEqual({ pages, clusters });
  });
  it("make a vault with a text for every page", () => {
    const v = demoVault("50,3");
    expect(v.pages.map((p) => p.slug)).toEqual(v.graph.nodes.map((n) => n.id));
    expect(v.rawFiles).toEqual([]);
  });
});

describe("the whole graph", () => {
  it("numbers clusters by their oldest page, whatever order the file has", () => {
    const g = inventGraph(200, 6);
    const mixed = { ...g, nodes: [...g.nodes].reverse(), links: [...g.links].reverse() };
    expect(wholeOf(mixed)).toEqual(wholeOf(g));
    const seen: number[] = [];
    for (const c of wholeOf(g).clusterOf) if (!seen.includes(c)) seen.push(c);
    expect(seen).toEqual([0, 1, 2, 3, 4, 5]);
  });
});

// --- The brain ---

type Shape = (x: number, y: number, z: number) => number;
/** Where a line that comes in from outside meets the shape: how far from the start. */
function meet(shape: Shape, from: number[], way: number[]) {
  for (let t = 0; t < 200; t += 0.5) if (shape(from[0] + way[0] * t, from[1] + way[1] * t, from[2] + way[2] * t) < 0) return t;
  return 200;
}
/** How much deeper a groove at `at` is than what's above and below it, along lines of one direction. */
const dent = (shape: Shape, way: number[], at: number[], up: number[], down: number[]) => meet(shape, at, way) - Math.max(meet(shape, up, way), meet(shape, down, way));
const marks = (shape: Shape) => ({
  gap: dent(shape, [0, -1, 0], [0, 100, 0], [12, 100, 0], [-12, 100, 0]) > 20,
  "groove above the temporal lobe": Math.max(...[-10, -8, -6, -4, -2, 0].map((y) => dent(shape, [-1, 0, 0], [120, y, 10], [120, 16, 10], [120, -24, 10]))) > 2.5,
  "notch above the cerebellum": Math.max(...[-28, -24, -20, -16].map((y) => dent(shape, [0, 0, 1], [20, y, -130], [20, 4, -130], [20, -42, -130]))) > 5,
  "longer than wide": 260 - meet(shape, [25, 5, 130], [0, 0, -1]) - meet(shape, [25, 5, -130], [0, 0, 1]) > 1.15 * (260 - 2 * meet(shape, [130, 5, 0], [-1, 0, 0])),
  stem: shape(0, -60, -20) < 0 && shape(0, -60, 25) > 0,
});

describe("the brain", () => {
  it("has the marks that make it one, and a ball has none of them", () => {
    expect(marks((x, y, z) => brain(x, y, z, false))).toEqual({ gap: true, "groove above the temporal lobe": true, "notch above the cerebellum": true, "longer than wide": true, stem: true });
    expect(Object.values(marks((x, y, z) => Math.hypot(x, y, z) - 65))).toEqual([false, false, false, false, false]);
  });
  it("has folds a few millimetres deep, different on both sides", () => {
    const land = places(600);
    const by: number[] = [];
    let same = 0;
    let upper = 0;
    for (let i = 0; i < 600; i++) {
      const [x, y, z] = land.at.subarray(3 * i, 3 * i + 3);
      if (y < 0) continue;
      upper++;
      by.push(brain(x, y, z, false));
      if (Math.abs(brain(x, y, z) - brain(-x, y, z)) < 0.05) same++;
    }
    expect(Math.max(...by) - Math.min(...by)).toBeGreaterThan(3.5);
    expect(same / upper).toBeLessThan(0.2);
  });
});

describe("regions on the brain", () => {
  const land = places(5000);
  const regions = (w: Whole) => new Regions(land, { clusterOf: w.clusterOf, clusters: w.clusters.length, pairs: w.pairs });

  it.each([[200, 7], [1500, 1], [1500, 60], [400, 120]])("%i pages in %i clusters: one patch each, and a place of its own for every page", (n, k) => {
    const w = whole(n, k);
    const r = regions(w).upTo();
    for (let c = 0; c < k; c++) expect(r.pieces(c)).toBe(r.isTwoSided(c) ? 2 : 1);
    expect(new Set(r.spot).size).toBe(n);
    expect(Math.min(...r.spot)).toBeGreaterThanOrEqual(0);
  });
  it("grows by a page without moving the others, 95 times in 100, and never more than a fifth of them", () => {
    const r = regions(whole(1500, 60)).upTo(199);
    let was = r.spot.slice(0, 199);
    let quiet = 0;
    let worst = 0;
    for (let n = 200; n <= 1500; n++) {
      r.upTo(n);
      const moved = was.filter((s, i) => s !== r.spot[i]).length / was.length;
      if (!moved) quiet++;
      worst = Math.max(worst, moved);
      was = r.spot.slice(0, n);
    }
    expect(quiet / 1301).toBeGreaterThan(0.95);
    expect(worst).toBeLessThan(0.2);
  });
  it("gives a cluster with most of the pages both halves, and the others a patch", () => {
    const w = whole(0, [900, 60, 40]);
    const r = regions(w).upTo();
    const big = w.clusters.findIndex((c) => c.size === 900);
    expect(w.clusters.map((_, c) => r.isTwoSided(c))).toEqual(w.clusters.map((_, c) => c === big));
  });
  it("has room for more pages than it has places", () => {
    const w = whole(10_000, 60);
    const r = regions(w).upTo();
    expect(Math.min(...r.spot)).toBeGreaterThanOrEqual(0);
    expect(new Set(r.spot).size).toBeGreaterThan(5000);
    expect(new Set(Array.from({ length: 10_000 }, (_, i) => r.placeOf(i).join())).size).toBe(10_000);
  }, 20_000);
  it("is the same every time, and no two cells' bodies overlap", () => {
    const w = whole(1500, 19);
    const [a, b] = [makeBrain(w), makeBrain(w)];
    expect(a.home).toEqual(b.home);
    expect(a.out).toEqual(b.out);
    let touching = 0;
    for (let i = 0; i < 1500; i++) for (let j = 0; j < i; j++) {
      if (Math.hypot(...[0, 1, 2].map((k) => a.home[3 * i + k] - a.home[3 * j + k])) < 0.7 * (cellRadius(w.linksIn[i]) + cellRadius(w.linksIn[j]))) touching++;
    }
    expect(touching).toBe(0);
  });
  it("comes back from the worker as numbers, close to the surface and facing out of it", () => {
    const w = whole(250, 8);
    const b = makeBrain(w);
    expect([...b.home, ...b.out].every(Number.isFinite)).toBe(true);
    let near = 0;
    for (let i = 0; i < 250; i++) {
      const [x, y, z] = b.home.subarray(3 * i, 3 * i + 3).map((v) => v / b.scale);
      if (Math.abs(brain(x, y, z)) < 4) near++;
      expect(Math.hypot(...b.out.subarray(3 * i, 3 * i + 3))).toBeCloseTo(1, 3);
    }
    expect(near / 250).toBeGreaterThan(0.95);
  });
});

describe("links through the brain", () => {
  const w = whole(1500, 19);
  const b = makeBrain(w);
  const slot = Int32Array.from({ length: 1500 }, (_, i) => i);
  const t = tracts(b, { pairs: w.pairs, slot, whole: w });
  const mm = (i: number) => [...b.home.subarray(3 * i, 3 * i + 3)].map((v) => v / b.scale);
  const links = Array.from({ length: w.pairs.length / 2 }, (_, k) => {
    const [i, j] = [w.pairs[2 * k], w.pairs[2 * k + 1]];
    const curve = [mm(i), [...t.out.subarray(4 * k, 4 * k + 3)].map((v) => v / b.scale), [...t.back.subarray(3 * k, 3 * k + 3)].map((v) => v / b.scale), mm(j)];
    return { i, j, curve, at: (s: number) => bezier(curve[0], curve[1], curve[2], curve[3], s), deep: t.out[4 * k + 3], over: curve[0][0] * curve[3][0] < 0 };
  });

  it("have something for the GPU when there are none", () => {
    const none = tracts(b, { pairs: new Uint32Array(0) as typeof w.pairs, slot, whole: w });
    expect([none.out.length, none.back.length, none.long.length]).toEqual([4, 3, 1]);
  });
  it("stay inside it, but for the gaps between its parts", () => {
    for (const l of links) for (const s of [0.25, 0.5, 0.75]) expect(brain(...(l.at(s) as [number, number, number]), false)).toBeLessThan(9);
  });
  it("cross from half to half in one place", () => {
    const over = links.filter((l) => l.over);
    expect(over.length).toBeGreaterThan(50);
    for (const l of over) l.at(0.5).forEach((v, a) => expect(v).toBeCloseTo([0, 9, -4][a], 2));
  });
  it("share a path between the same two regions when they're long", () => {
    const paths = new Map<string, Set<string>>();
    for (const l of links) {
      if (l.over || l.deep < 1) continue;
      const side = l.curve[0][0] > 0;
      const ends = [[w.clusterOf[l.i], l.curve[1]], [w.clusterOf[l.j], l.curve[2]]] as [number, number[]][];
      for (const [c, p] of ends) {
        const key = `${c} ${side}`;
        paths.set(key, (paths.get(key) ?? new Set()).add(p.map((v) => v.toFixed(2)).join()));
      }
    }
    expect(paths.size).toBeGreaterThan(5);
    for (const p of paths.values()) expect(p.size).toBe(1);
  });
  it("keep to the surface when they're short", () => {
    const short = links.filter((l) => !l.over && l.deep === 0);
    expect(short.length).toBeGreaterThan(100);
    const under = short.map((l) => -brain(...(l.at(0.5) as [number, number, number]), false)).sort((x, y) => x - y);
    expect(under[Math.floor(under.length * 0.9)]).toBeLessThan(8);
  });
});

// --- Constellations ---

const one = (size: number) => assign(whole(0, [size]))[0];
const crossing = (f: { at: [number, number][]; lines: [number, number][] }) => {
  const side = (p: number[], q: number[], r: number[]) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return f.lines.some(([a, b], i) => f.lines.slice(0, i).some(([c, d]) => {
    const [p, q, r, s] = [a, b, c, d].map((k) => f.at[k]);
    return side(p, q, r) * side(p, q, s) < -1e-9 && side(r, s, p) * side(r, s, q) < -1e-9;
  }));
};

describe("which cluster is which constellation", () => {
  it("lets one cluster grow from a small figure to Orion, and changes it only four times", () => {
    const ids = Array.from({ length: 60 }, (_, i) => one(i + 1)?.id);
    expect(ids.slice(0, 5)).toEqual([undefined, "CMi", "CMi", "Cru", "Cas"]);
    expect(ids.at(-1)).toBe("Ori");
    expect(ids.filter((id, i) => i && id !== ids[i - 1])).toHaveLength(5); // the first one too
  });
  it.each([1, 2, 19, 50, 88, 89, 90, 120, 400])("%i clusters: real figures first, none twice, none with more stars than pages", (k) => {
    const w = whole(Math.max(1500, 9 * k), k);
    const f = assign(w);
    f.forEach((g, c) => g && expect(g.at.length).toBeLessThanOrEqual(w.clusters[c].size));
    const real = f.filter((g) => g?.kind === "real");
    if (k <= 50) expect(real).toHaveLength(k);
    if (k === 400) expect(f.filter((g) => g?.kind === "invented").length).toBeGreaterThan(50);
    expect(new Set(f.map((g) => g?.id)).size).toBe(k);
  });
  it("takes a Chinese figure before it invents one", () => {
    const f = assign(whole(1500, 120));
    expect(f.filter((g) => g?.kind === "chinese").length).toBeGreaterThan(20);
    expect(f.filter((g) => g?.kind === "invented")).toHaveLength(0);
  });
  it("doesn't keep a cluster on a small real figure that came free", () => {
    // Clusters of 8 pages wear every real figure of up to 8 stars; one more, of 5, gets a Chinese one.
    const clusterOf: number[] = [];
    const add = (c: number, n: number) => clusterOf.push(...new Array<number>(n).fill(c));
    const last = CATALOGUE.filter((f) => f.kind === "real" && band(f.at.length) < 2).length;
    const now = () => assign({ clusterOf, clusters: Array.from({ length: last + 1 }), ids: clusterOf.map(String) } as unknown as Whole);
    for (let c = 0; c < last; c++) add(c, 8);
    add(last, 5);
    expect(now()[last]!.kind).toBe("chinese");
    // A cluster grows out of a figure of 2 to 4 stars, then another one out of a figure of 5 to 8.
    for (const size of [0, 1]) {
      add(now().findIndex((f) => f!.kind === "real" && band(f!.at.length) === size && f!.at.length < 7), 6);
      add(last, 1);
      expect([now()[last]!.kind, band(now()[last]!.at.length)]).toEqual(["real", size]);
    }
  });
  it("never changes a cluster's figure unless that cluster gained the page", () => {
    const w = whole(900, 120);
    let was = assign(w, 299);
    for (let n = 300; n <= 900; n += 1) {
      const now = assign(w, n);
      now.forEach((f, c) => c !== w.clusterOf[n - 1] && expect(f?.id).toBe(was[c]?.id));
      was = now;
    }
  });
  it("invents figures that differ and don't cross themselves", () => {
    const all = Array.from({ length: 150 }, (_, i) => invent(`page-${i}`, 2 + (i % 14)));
    expect(all.some(crossing)).toBe(false);
    expect(new Set(all.map((f) => JSON.stringify(f.at))).size).toBe(150);
    expect(invent("page-3", 9)).toEqual(invent("page-3", 9));
  });
  it("has no Chinese figure of a real one's stars, and no star without a line", () => {
    expect(CATALOGUE.some((f) => f.name.includes("Bei Dou"))).toBe(false); // the Plough
    for (const f of CATALOGUE) expect(new Set(f.lines.flat()).size).toBe(f.at.length);
  });
  it("knows the sky: Orion right way round, whole figures, bands that hold them", () => {
    const [ori] = CATALOGUE;
    expect(ori.name).toBe("Orion");
    const bright = ori.at.map((p, i) => [ori.mag[i], ...p]).sort((a, b) => a[0] - b[0]);
    const [rigel, betelgeuse] = bright; // Rigel low on the right, Betelgeuse high on the left
    expect(rigel[1]).toBeGreaterThan(betelgeuse[1]);
    expect(rigel[2]).toBeLessThan(betelgeuse[2]);
    for (const f of CATALOGUE) {
      expect(band(f.at.length)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...f.at.map((p) => Math.hypot(...p)))).toBeCloseTo(1, 1);
      for (const [a, b] of f.lines) expect(a !== b && a < f.at.length && b < f.at.length).toBe(true);
    }
  });
});

describe("the constellations' names", () => {
  it("reach the legend: a name for every cluster of two pages or more, each once, and the invented ones marked", () => {
    const w = whole(12_000, 400);
    const notes = styleInfo("constellation").notes!(w);
    expect(notes.size).toBe(w.clusters.filter((c) => c.size > 1).length);
    const real = [...notes.values()].filter((n) => !n.invented).map((n) => n.name);
    expect(new Set(real).size).toBe(real.length);
    expect(real.every(Boolean)).toBe(true);
    expect([...notes.values()].some((n) => n.invented)).toBe(true);
  });
  it("stand inside their figure's area on the sheet, and seldom on a star", () => {
    const w = whole(1500, 19);
    const sky = makeSky(w);
    let covered = 0;
    w.clusters.forEach((_, c) => {
      const ids = [...w.clusterOf.keys()].filter((i) => w.clusterOf[i] === c);
      const [cx, cy, R] = sky.circles.subarray(3 * c, 3 * c + 3);
      const half: [number, number] = [0.5 * R, 0.115 * R];
      const [x, y, a] = spotFor(half, sky, c, ids, sky.lines.filter(([i]) => w.clusterOf[i] === c));
      expect(Math.hypot(x, y)).toBeLessThan(R);
      if (ids.some((i) => {
        const [dx, dy] = [sky.at[2 * i] - cx - x, sky.at[2 * i + 1] - cy - y];
        return sky.star[i] && Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) < half[0] && Math.abs(dy * Math.cos(a) - dx * Math.sin(a)) < half[1];
      })) covered++;
    });
    expect(covered).toBeLessThan(6);
  });
});

describe("the chart", () => {
  it.each([[60, 2], [1500, 19], [1500, 120], [400, 400]])("%i pages in %i clusters: circles apart, every page in its own", (n, k) => {
    const w = whole(n, k);
    const { circles: c, at, radius } = makeSky(w);
    let touching = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) if (Math.hypot(at[2 * i] - at[2 * j], at[2 * i + 1] - at[2 * j + 1]) < radius[i] + radius[j]) touching++;
    expect(touching).toBe(0); // or the physics pushes the figures out of shape
    for (let a = 0; a < k; a++) for (let b = 0; b < a; b++) expect(Math.hypot(c[3 * a] - c[3 * b], c[3 * a + 1] - c[3 * b + 1])).toBeGreaterThan(c[3 * a + 2] + c[3 * b + 2]);
    w.clusterOf.forEach((q, i) => expect(Math.hypot(at[2 * i] - c[3 * q], at[2 * i + 1] - c[3 * q + 1])).toBeLessThan(c[3 * q + 2]));
  });
  it("makes a page that's alone a star as bright as the others", () => {
    const w = whole(0, [40, 1]);
    const alone = w.clusters.findIndex((c) => c.size === 1);
    const s = makeSky(w);
    const i = w.clusterOf.indexOf(alone);
    expect(s.star[i]).toBe(1);
    expect(s.radius[i]).toBeCloseTo((1.9 + 0.5 * Math.sqrt(w.linksIn[i])) * s.big, 5);
  });
  it("scatters 10,000 pages of one cluster without getting stuck", () => {
    const s = makeSky(whole(10_000, 1));
    expect(s.radius.every((r) => r > 0.1)).toBe(true);
    expect(s.ms).toBeLessThan(5000);
  });
  it("makes the best-linked page the brightest star, and joins linked pages where it can", () => {
    const w = whole(1500, 19);
    const s = makeSky(w);
    const linked = new Set<string>();
    for (let k = 0; k < w.pairs.length; k += 2) linked.add([w.pairs[k], w.pairs[k + 1]].sort((a, b) => a - b).join());
    const joined = s.lines.filter((l) => linked.has([...l].sort((a, b) => a - b).join())).length;
    expect(joined / s.lines.length).toBeGreaterThan(0.6);
    s.figures.forEach((f, c) => {
      const pages = [...w.clusterOf.keys()].filter((i) => w.clusterOf[i] === c);
      const top = pages.reduce((a, b) => (w.linksIn[b] > w.linksIn[a] ? b : a));
      const S = f!.at[f!.mag.indexOf(Math.min(...f!.mag))];
      const [x, y] = [s.at[2 * top] - s.circles[3 * c], s.at[2 * top + 1] - s.circles[3 * c + 1]];
      expect(Math.atan2(y, x)).toBeCloseTo(Math.atan2(S[1], S[0]), 2);
    });
  });
});
