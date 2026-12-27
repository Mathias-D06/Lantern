// The names on the star atlas's sheet: spaced capitals, drawn once into a texture, and a place for each along its figure
// where it covers as few stars and lines as it can.
import type { Sky } from "./figure-layout";
import type { Whole } from "./types";

export interface Caption {
  /** Its middle and half its size. */
  box: [number, number, number, number];
  /** Where it is in the texture: left, bottom, right, top. */
  uv: [number, number, number, number];
  angle: number;
  /** How many visible pages it takes to be there. */
  from: number;
}
interface Name {
  text: string;
  own: boolean;
  c: number;
  from: number;
}

const FACE = 'Georgia, "Times New Roman", serif';
const WIDE = 2048;

export function captions(names: Name[], sky: Sky, whole: Pick<Whole, "clusterOf">): { sheet: HTMLCanvasElement; places: Caption[] } {
  const sheet = document.createElement("canvas");
  const pen = sheet.getContext("2d")!;
  const em = names.length > 120 ? 28 : names.length > 40 ? 40 : 64;
  const capitals = `600 ${em}px ${FACE}`;
  const small = `italic ${0.62 * em}px ${FACE}`; // under an invented one, so that nobody takes it for real
  const pad = Math.ceil(0.2 * em);
  const width = (text: string, font: string, gap: number) => {
    pen.font = font;
    pen.letterSpacing = `${gap * em}px`;
    return Math.ceil(pen.measureText(text).width);
  };
  let [x, y] = [0, 0];
  const cells = names.map((n) => {
    const text = n.text.toUpperCase();
    const w = Math.min(WIDE, width(text, capitals, 0.26) + 2 * pad);
    const h = Math.ceil((n.own ? 1.75 : 1) * em) + 2 * pad;
    if (x + w > WIDE) [x, y] = [0, y + Math.ceil(1.75 * em) + 2 * pad];
    const cell = { text, x, y, w, h };
    x += w;
    return cell;
  });
  sheet.width = WIDE;
  sheet.height = y + Math.ceil(1.75 * em) + 2 * pad;
  pen.fillRect(0, 0, WIDE, sheet.height);
  pen.fillStyle = "white";
  names.forEach((n, k) => {
    const { text, x, y, w } = cells[k];
    const line = width(text, capitals, 0.26);
    pen.fillText(text, x + pad, y + pad + 0.8 * em, w - 2 * pad);
    if (n.own) pen.fillText("invented", x + pad + (line - width("invented", small, 0.08)) / 2, y + pad + 1.5 * em);
  });

  const members = new Map<number, number[]>();
  whole.clusterOf.forEach((c, i) => members.set(c, [...(members.get(c) ?? []), i]));
  const joins = new Map<number, [number, number][]>();
  for (const l of sky.lines) joins.set(whole.clusterOf[l[0]], [...(joins.get(whole.clusterOf[l[0]]) ?? []), l]);
  const places = names.map((n, k): Caption => {
    const { x, y, w, h } = cells[k];
    const [cx, cy, R] = sky.circles.subarray(3 * n.c, 3 * n.c + 3);
    const tall = Math.min((n.own ? 0.165 : 0.115) * R, (0.8 * R * h) / w);
    const half: [number, number] = [(tall * w) / h, tall];
    const best = spotFor(half, sky, n.c, members.get(n.c)!, joins.get(n.c) ?? []);
    return {
      box: [cx + best[0], cy + best[1], ...half],
      uv: [x / WIDE, 1 - (y + h) / sheet.height, (x + w) / WIDE, 1 - y / sheet.height],
      angle: best[2], from: n.from,
    };
  });
  return { sheet, places };
}

/** Where a name this large (half its size) stands best in cluster c's circle: x and y from its middle, and its angle. */
export function spotFor(half: [number, number], sky: Sky, c: number, ids: number[], lines: [number, number][]): number[] {
  const [cx, cy, R] = sky.circles.subarray(3 * c, 3 * c + 3);
  const spot = (i: number) => [sky.at[2 * i] - cx, sky.at[2 * i + 1] - cy];
  // What a name shouldn't cover: x, y, how large, how bad.
  const things = ids.map((i) => [...spot(i), sky.radius[i], sky.star[i] ? 6 : 1]);
  for (const [a, b] of lines) {
    const [p, q] = [spot(a), spot(b)];
    for (let s = 1; s < 10; s++) things.push([p[0] + ((q[0] - p[0]) * s) / 10, p[1] + ((q[1] - p[1]) * s) / 10, 0, 1.5]);
  }
  const lean = slant(ids.filter((i) => sky.star[i]).map(spot));
  let [best, least] = [[0, 0, 0], Infinity];
  for (const angle of [lean, 0.5 * lean, 0]) for (let v = -0.95; v < 1; v += 0.1) for (const u of [0, -0.25, 0.25]) {
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const [mx, my] = [(u * cos - v * sin) * R, (u * sin + v * cos) * R];
    if (Math.hypot(Math.abs(u) * R + half[0], Math.abs(v) * R + half[1]) > 1.08 * R) continue; // stays in its own area, about
    let bad = 0.8 * Math.abs(u) - 2 * Math.abs(v) + (angle === lean ? 0 : 0.5);
    for (const [px, py, r, much] of things) {
      const [dx, dy] = [px - mx, py - my];
      if (Math.abs(dx * cos + dy * sin) < half[0] + r && Math.abs(dy * cos - dx * sin) < half[1] + r) bad += much;
    }
    if (bad < least) [best, least] = [[mx, my, angle], bad];
  }
  return best;
}

/** The way a figure stretches, as far as a name can lean and still be read. */
function slant(at: number[][]): number {
  const [mx, my] = [0, 1].map((a) => at.reduce((s, p) => s + p[a], 0) / at.length);
  let [xx, xy, yy] = [0, 0, 0];
  for (const [x, y] of at) {
    xx += (x - mx) ** 2;
    xy += (x - mx) * (y - my);
    yy += (y - my) ** 2;
  }
  const a = 0.5 * Math.atan2(2 * xy, xx - yy);
  return Math.abs(a) > 0.75 ? 0 : Math.max(-0.45, Math.min(0.45, a));
}
