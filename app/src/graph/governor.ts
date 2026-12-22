// Decides when a quality preset is too much for this machine, and when there's room again. Pure: times in, a yes out (E6).

const WARM_UP_MS = 1000; // shaders compile and buffers fill in the first second of a style or preset
const WINDOW_MS = 2500;
const GAP_MS = 1000; // a pause, not a slow frame
const SLOWEST_SCREEN_MS = 50;
const ROOMY_MS = 20_000;
const ROOMY_SHARE = 0.6;

const at = (v: number[], share: number) => [...v].sort((a, b) => a - b)[Math.floor(v.length * share)];

export class Governor {
  private gaps: number[] = [];
  private seen = 0;
  private easy = 0;
  /** This screen's own frame gap, measured while nothing was drawn, so a 30 Hz screen isn't read as a slow GPU. */
  private refresh = 0;

  setRefresh(gaps: number[]) {
    const usable = gaps.filter((g) => g > 0 && g <= SLOWEST_SCREEN_MS);
    if (usable.length) this.refresh = at(usable, 0.25); // not the median: the app is busy starting, which only adds long gaps
  }

  /** Start over: a new style, preset or graph. */
  reset() {
    this.gaps = [];
    this.seen = this.easy = 0;
  }

  /** One frame's gap to the previous one. True when the median over the last 2.5 s is above `limit` ms. */
  tooSlow(gap: number, limit: number): boolean {
    if (gap <= 0 || gap > GAP_MS) return false;
    this.seen += gap;
    if (this.seen < WARM_UP_MS) return false;
    this.gaps.push(gap);
    if (this.seen < WARM_UP_MS + WINDOW_MS) return false;
    const slow = at(this.gaps, 0.5) > Math.max(limit, this.refresh * 1.4);
    this.gaps = [];
    this.seen = WARM_UP_MS;
    return slow;
  }

  /** True once the GPU has needed under 60 % of `limit` for 20 s on end. Not known (null) is never roomy. */
  roomy(gap: number, gpuMs: number | null, limit: number): boolean {
    this.easy = gpuMs !== null && gpuMs < limit * ROOMY_SHARE ? this.easy + Math.min(gap, GAP_MS) : 0;
    if (this.easy < ROOMY_MS) return false;
    this.easy = 0;
    return true;
  }
}
