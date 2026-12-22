// Decides when a quality preset is too much for this machine. Pure: frame gaps in, "step down" out (E6).

const WARM_UP_MS = 1000; // shaders compile and buffers fill in the first second of a style or preset
const WINDOW_MS = 2500;
const GAP_MS = 250; // a pause, not a slow frame

const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1];

export class Governor {
  private gaps: number[] = [];
  private seen = 0;
  /** This screen's own frame gap, measured while nothing was drawn, so a 30 Hz screen isn't read as a slow GPU. */
  private refresh = 0;

  setRefresh(gaps: number[]) {
    const usable = gaps.filter((g) => g > 0 && g <= GAP_MS);
    if (usable.length) this.refresh = median(usable);
  }

  /** Start over: a new style, preset or graph. */
  reset() {
    this.gaps = [];
    this.seen = 0;
  }

  /** One frame's gap to the previous one. True when the median over the last 2.5 s is above `limit` ms. */
  tooSlow(gap: number, limit: number): boolean {
    if (gap <= 0 || gap > GAP_MS) return false;
    this.seen += gap;
    if (this.seen < WARM_UP_MS) return false;
    this.gaps.push(gap);
    if (this.seen < WARM_UP_MS + WINDOW_MS) return false;
    const slow = median(this.gaps) > Math.max(limit, this.refresh * 1.4);
    this.gaps = [];
    this.seen = WARM_UP_MS;
    return slow;
  }
}
