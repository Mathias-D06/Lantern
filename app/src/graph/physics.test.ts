// The page and cord solver (docs/plans/phase-10.md, "Tests").
import { describe, expect, it } from "vitest";
import { FEATURES } from "./features";
import { CORD_POINTS, separate, World, type Bodies, type Feel } from "./physics";
import { rng } from "./random";

const FEEL: Feel = {
  homeHz: 0.4, homeDamping: 0.45, linkHz: 0.5, drag: 0.3, gap: 0.5, most: 160,
  tilt: { hz: 0.6, damping: 0.25, lean: 0.03 }, cord: { slack: 1.05, gravity: 40, drag: 1.2 },
};
const windy: Feel = {
  ...FEEL,
  field: (x, y, z, t, out) => {
    out[0] = 3 * Math.sin(0.05 * z + t);
    out[1] = Math.sin(0.04 * x - 0.7 * t);
    out[2] = 2 * Math.cos(0.03 * y + 0.5 * t);
  },
};

function bodies(n: number, seed = 5): Bodies {
  const r = rng(seed);
  const wide = 12 * Math.cbrt(n) + 10;
  const home = Float32Array.from({ length: 3 * n }, () => (r.u() - 0.5) * wide);
  const radius = Float32Array.from({ length: n }, () => 2 + 2 * r.u());
  separate(home, radius, FEEL.gap, [1, 1, 1]);
  const ends: [number, number][] = [];
  for (let i = 1; i < n; i++) for (let k = 0; k < 2; k++) ends.push([i, Math.floor(r.u() * i)]);
  return { home, radius, mass: radius.map((v) => v / 2), pairs: Uint32Array.from(ends.flat()), tie: radius };
}
const off = (w: World, b: Bodies, i: number) =>
  Math.hypot(...[0, 1, 2].map((a) => w.pos[3 * i + a] - b.home[3 * i + a]));
const run = (w: World, seconds: number, dt = 1 / 60) => {
  for (let t = 0; t < seconds; t += dt) w.step(dt);
};

describe("pages", () => {
  it("move the same way every time", () => {
    const [a, b] = [1, 2].map(() => {
      const w = new World(bodies(40), windy, FEATURES.extreme);
      w.push(3, 50, 20, -30);
      w.pulse([0, 0, 0], 80, 40);
      run(w, 3, 1 / 90);
      return w;
    });
    expect(a.pos).toEqual(b.pos);
    expect(a.tilt).toEqual(b.tilt);
  });

  for (const q of ["low", "high", "extreme"] as const) {
    it(`come home within 6 s of any throw, at ${q}`, () => {
      const b = bodies(15);
      const w = new World(b, FEEL, FEATURES[q]);
      for (let i = 0; i < 15; i++) {
        w.grab(i);
        w.drag(b.home[3 * i] + 60, b.home[3 * i + 1] + 40, b.home[3 * i + 2]);
        run(w, 0.4);
        expect(off(w, b, i)).toBeGreaterThan(40);
        w.release(900, -400, 700);
        run(w, 6);
        for (let k = 0; k < 15; k++) expect(off(w, b, k)).toBeLessThan(1.5);
      }
    });
  }

  it("don't push each other away when their homes overlap", () => {
    const b: Bodies = { home: Float32Array.of(0, 0, 0, 1, 0, 0, 2, 0.5, 0), radius: Float32Array.of(2, 2, 2), mass: Float32Array.of(1, 1, 1), pairs: Uint32Array.of(0, 1) };
    const w = new World(b, FEEL, FEATURES.high);
    run(w, 1);
    for (let i = 0; i < 3; i++) expect(off(w, b, i)).toBeLessThan(0.01);
  });
  it("take their neighbours along", () => {
    const b: Bodies = { home: Float32Array.of(0, 0, 0, 20, 0, 0, 0, 0, 40), radius: Float32Array.of(2, 2, 2), mass: Float32Array.of(1, 1, 1), pairs: Uint32Array.of(0, 1) };
    const w = new World(b, FEEL, FEATURES.high);
    w.grab(0);
    w.drag(-40, 0, 0);
    run(w, 2);
    expect(w.pos[3]).toBeLessThan(10); // linked
    expect(w.pos[8]).toBeCloseTo(40, 3); // not linked
  });

  it("survive a ten-second frame, a hidden window and nonsense", () => {
    const b = bodies(30);
    const w = new World(b, windy, FEATURES.extreme);
    w.chooseCords(() => 0, 1e9);
    w.grab(2);
    w.drag(1e9, 1e9, 1e9);
    w.step(10);
    w.release(Infinity, NaN, 1e30);
    w.step(NaN);
    w.push(4, NaN, 0, 0);
    run(w, 6);
    for (const a of [w.pos, w.tilt, w.cords]) expect(a.every(Number.isFinite)).toBe(true);
    for (let i = 0; i < 30; i++) expect(off(w, b, i)).toBeLessThan(25); // the wind keeps them moving, near home
  });

  it("don't overlap at rest, wherever the layout put them", () => {
    const b = bodies(60);
    b.home.fill(0); // all in one place
    separate(b.home, b.radius, 0.5, [1, 0, 1]);
    const w = new World(b, FEEL, FEATURES.high);
    run(w, 5);
    for (let i = 0; i < 60; i++) {
      expect(b.home[3 * i + 1]).toBe(0); // the axis that carries meaning stays put
      for (let j = 0; j < i; j++) {
        const d = Math.hypot(...[0, 1, 2].map((a) => w.pos[3 * i + a] - w.pos[3 * j + a]));
        expect(d).toBeGreaterThan(b.radius[i] + b.radius[j] - 0.05);
      }
    }
  });

  it("bump instead of passing through, unless the preset leaves that out", () => {
    const b: Bodies = { home: Float32Array.of(0, 0, 0, 30, 0, 0), radius: Float32Array.of(4, 4), mass: Float32Array.of(1, 1), pairs: new Uint32Array(0) };
    const nearest = (q: "low" | "medium") => {
      const w = new World(b, FEEL, FEATURES[q]);
      w.push(0, 150, 0, 0);
      let least = Infinity;
      for (let i = 0; i < 90; i++) {
        w.step(1 / 60);
        least = Math.min(least, w.pos[3] - w.pos[0]);
      }
      return least;
    };
    expect(nearest("medium")).toBeGreaterThan(6);
    expect(nearest("low")).toBeLessThan(4);
  });

  it("come to rest, and wake when touched", () => {
    const w = new World(bodies(20), FEEL, FEATURES.medium);
    w.push(0, 40, 0, 0);
    expect(w.settled).toBe(false);
    run(w, 14);
    expect(w.settled).toBe(true);
    w.push(0, 10, 0, 0);
    expect(w.settled).toBe(false);
    const wind = new World(bodies(20), windy, FEATURES.high);
    run(wind, 14);
    expect(wind.settled).toBe(false); // a wind that blows never lets them rest
  });

  it("follow a moving home without trailing behind it", () => {
    const orbit: Feel = { ...FEEL, linkHz: 0, home: (_i, t, out) => out.set([50 * Math.cos(t), 0, 50 * Math.sin(t)]) };
    const b: Bodies = { home: new Float32Array(3), radius: Float32Array.of(2), mass: Float32Array.of(1), pairs: new Uint32Array(0) };
    const w = new World(b, { ...orbit, homeHz: 1.2, homeDamping: 1, drag: 0 }, FEATURES.high);
    run(w, 6);
    expect(Math.hypot(w.pos[0] - 50 * Math.cos(w.time), w.pos[2] - 50 * Math.sin(w.time))).toBeLessThan(2.5);
  });

  it("can't be thrown into the hole in the middle, and get their orbit back", () => {
    const b: Bodies = { home: Float32Array.of(80, 0, 0), radius: Float32Array.of(3), mass: Float32Array.of(1), pairs: new Uint32Array(0) };
    const w = new World(b, { ...FEEL, core: 25 }, FEATURES.extreme);
    let least = Infinity;
    w.push(0, -160, 0, 0);
    for (let t = 0; t < 8; t += 1 / 60) {
      w.step(1 / 60);
      least = Math.min(least, Math.hypot(w.pos[0], w.pos[1], w.pos[2]));
    }
    expect(least).toBeGreaterThan(27.5);
    expect(least).toBeLessThan(60); // it did go in
    expect(off(w, b, 0)).toBeLessThan(2);
  });

  it("rise from where they're born and arrive home", () => {
    const b = bodies(5);
    const w = new World(b, FEEL, FEATURES.high);
    w.rise(4, [0, -80, 0], 1.2);
    expect(w.pos[13]).toBe(-80);
    run(w, 1.3);
    expect(off(w, b, 4)).toBeLessThan(1);
  });

  it("stand exactly at home when motion is reduced", () => {
    const b = bodies(10);
    const w = new World(b, windy, FEATURES.extreme);
    run(w, 2);
    w.still();
    for (let i = 0; i < 10; i++) expect(off(w, b, i)).toBe(0);
    const before = Float32Array.from(w.pos);
    w.step(1);
    expect(w.pos).toEqual(before);
  });
});

describe("cords", () => {
  it("keep their length within 2 % while a page is thrown about, and stay tied", () => {
    const b = bodies(12);
    const w = new World(b, windy, FEATURES.extreme);
    w.chooseCords(() => 0, 1e9);
    const lengths = () => Array.from(w.cordPair, (_, s) => {
      let sum = 0;
      for (let p = 1; p < CORD_POINTS; p++) {
        const o = 3 * (s * CORD_POINTS + p);
        sum += Math.hypot(...[0, 1, 2].map((a) => w.cords[o + a] - w.cords[o + a - 3]));
      }
      return sum;
    });
    const start = Array.from(w.cordPair, (k) => FEEL.cord!.slack * Math.hypot(...[0, 1, 2].map((a) => b.home[3 * b.pairs[2 * k] + a] - b.home[3 * b.pairs[2 * k + 1] + a])));
    w.push(3, 90, 60, 0);
    for (let i = 0; i < 180; i++) {
      w.step(1 / 60);
      lengths().forEach((l, s) => {
        const k = w.cordPair[s];
        const [i1, i2] = [b.pairs[2 * k], b.pairs[2 * k + 1]];
        const wide = Math.hypot(...[0, 1, 2].map((a) => w.pos[3 * i1 + a] - w.pos[3 * i2 + a])) + b.radius[i1] + b.radius[i2];
        expect(l).toBeLessThan(Math.max(start[s], wide) * 1.02);
        if (wide < start[s] * 0.9) expect(l).toBeGreaterThan(start[s] * 0.98);
      });
    }
  });

  it("hang from the first moment, and never jump up", () => {
    for (const span of [15, 40, 120]) {
      const b: Bodies = {
        home: Float32Array.of(0, 50, 0, span, 45, 5), radius: Float32Array.of(4, 4), mass: Float32Array.of(1, 1),
        pairs: Uint32Array.of(0, 1), tie: Float32Array.of(4, 4),
      };
      const w = new World(b, { ...FEEL, homeHz: 0.16, cord: { slack: 1.1, gravity: 9, drag: 1.4 } }, FEATURES.extreme);
      w.chooseCords(() => 0, 1);
      const start = Float32Array.from(w.cords);
      for (let k = 0; k < 180; k++) {
        w.step(1 / 60);
        for (let p = 0; p < CORD_POINTS; p++) expect(Math.abs(w.cords[3 * p + 1] - start[3 * p + 1]), `point ${p} at ${span}`).toBeLessThan(0.06 * span);
      }
    }
  });

  it("go to the best links when there are too many, and keep the ones they had", () => {
    const b = bodies(400);
    const w = new World(b, FEEL, FEATURES.ultra);
    const slots = w.cordPair.length;
    expect(slots).toBe(FEATURES.ultra.cordPoints / CORD_POINTS);
    w.chooseCords((k) => k, 1e9);
    const first = Array.from(w.cordPair);
    expect(new Set(first).size).toBe(slots);
    expect(Math.max(...first)).toBe(slots - 1);
    w.chooseCords((k) => Math.abs(k - 10), 1e9);
    const same = first.filter((k, s) => w.cordPair[s] === k).length;
    expect(same).toBe(slots); // links 0 to slots-1 are still the nearest to 10
    w.chooseCords((k) => k, 5); // the timeline went back
    expect([...w.cordPair].filter((k) => k >= 0).sort((a, c) => a - c)).toEqual([0, 1, 2, 3, 4]);
  });
});

it("lets go of a page that the timeline takes away, and comes to rest", () => {
  const w = new World(bodies(20), windy, FEATURES.low);
  w.grab(15);
  w.drag(40, 40, 0);
  w.step(0.1);
  w.shown = 5;
  for (let i = 0; i < 900; i++) w.step(1 / 60);
  expect(w.holding).toBe(-1);
  expect(w.settled).toBe(true);
});

describe("speed", () => {
  // Median of single frames: a pause of the test machine isn't the solver.
  const frame = (w: World) => {
    const t: number[] = [];
    for (let i = 0; i < 90; i++) {
      const from = performance.now();
      w.step(1 / 60);
      t.push(performance.now() - from);
    }
    return t.sort((a, b) => a - b)[45];
  };
  it("1,500 pages with every cord at Extreme fit in 5 ms a frame, and 10,000 pages too", () => {
    const w = new World(bodies(1500), windy, FEATURES.extreme);
    w.chooseCords((k) => k, 1e9);
    expect(frame(w)).toBeLessThan(5);
    const big = new World(bodies(10_000), windy, FEATURES.extreme);
    expect(big.cordPair).toHaveLength(0); // cords only hang there
    big.look(0, 0, 0, 60);
    expect(frame(big)).toBeLessThan(5);
  }, 60_000);
});
