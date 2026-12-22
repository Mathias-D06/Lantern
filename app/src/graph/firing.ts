// The signals in Neural: leaky integrate-and-fire cells. Charge leaks in towards a level of each cell's own; past the
// threshold the cell fires, rests, and starts again from nothing. An impulse runs along each of its links at a fixed
// speed and adds charge where it arrives, which may push that cell over in turn. No drawing in here.
import { rng } from "./random";

export const REST_S = 0.5; // at most two flashes a second, whatever happens (three is the limit)
export const SPEED = 42; // units per second along an axon
const LEAK_S = 3;
const GIVES = 1.2; // what one impulse adds, shared over the cell's links: a hub needs several, or it would never rest
const HOVER = 1.4;

export class Firing {
  /** When the last impulse left along link k: [2k] from its first page, [2k + 1] from its second. */
  readonly sent: Float32Array;
  readonly charge: Float32Array;
  private last: Float64Array;
  private level: Float32Array;
  private links: number[][];
  private under: { k: number; way: 0 | 1 }[] = [];
  private forced = new Set<number>();
  time = 0;

  constructor(n: number, private pairs: Uint32Array, private long: ArrayLike<number>) {
    const r = rng(23);
    this.sent = new Float32Array(Math.max(2, pairs.length)).fill(-1e6);
    this.charge = Float32Array.from({ length: n }, () => 0.9 * r.u());
    this.last = new Float64Array(n).fill(-1e6);
    // Some cells fire by themselves every 8 to 20 s; the rest wait just below the threshold for a push.
    const alone = Math.min(0.5, 0.12 + 3 / n);
    this.level = Float32Array.from({ length: n }, () => (r.u() < alone ? 1.002 + 0.08 * r.u() : 0.72 + 0.22 * r.u()));
    if (n) this.level[0] = 1.03;
    this.links = Array.from({ length: n }, () => []);
    for (let k = 0; k < pairs.length / 2; k++) {
      this.links[pairs[2 * k]].push(k);
      if (pairs[2 * k + 1] !== pairs[2 * k]) this.links[pairs[2 * k + 1]].push(k);
    }
  }

  /** The page was opened: it fires as soon as it has rested. */
  excite(i: number) {
    this.forced.add(i);
  }

  /** Moves on by dt seconds. Tells which cells fired, and where impulses arrived. */
  step(dt: number, shown: number, links: number, hover: number | null, fired: (i: number) => void, arrived: (k: number, way: 0 | 1) => void) {
    this.time += dt;
    const { charge, level, pairs, sent, time } = this;
    this.under = this.under.filter(({ k, way }) => {
      if (k >= links) return false; // the timeline went back
      if ((time - sent[2 * k + way]) * SPEED < this.long[k]) return true;
      const to = pairs[2 * k + 1 - way];
      charge[to] += Math.min(0.35, GIVES / this.links[to].length);
      arrived(k, way);
      return false;
    });
    const leak = 1 - Math.exp(-dt / LEAK_S);
    for (let i = 0; i < shown; i++) {
      if (time - this.last[i] < REST_S) {
        charge[i] = 0;
        continue;
      }
      charge[i] += (level[i] + (i === hover ? HOVER : 0) - charge[i]) * leak;
      if (charge[i] < 1 && !this.forced.has(i)) continue;
      this.forced.delete(i);
      charge[i] = 0;
      this.last[i] = time;
      fired(i);
      for (const k of this.links[i]) {
        const way = pairs[2 * k] === i ? 0 : 1;
        // One impulse at a time in each direction: the shader draws only the last.
        if (k >= links || (time - sent[2 * k + way]) * SPEED < this.long[k]) continue;
        sent[2 * k + way] = time;
        this.under.push({ k, way });
      }
    }
  }
}
