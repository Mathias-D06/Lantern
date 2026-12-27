// The camera's own rules: no jumps, gets where it's sent, follows, never under the ground.
import { describe, expect, it } from "vitest";
import { Rig, type View } from "./rig";

const HOME: View = { target: [0, 20, 0], dist: 120, theta: 0, phi: 1.4 };
const PAGE: View = { target: [60, 45, -30], dist: 25, theta: 0.8, phi: 1.5 };
const gap = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]));
const at = (v: View) => {
  const r = new Rig();
  r.jump(v);
  return r;
};
/** The biggest change in speed between two frames, as a share of the top speed: a stop dead or a jump would be 1 or more. */
function roughest(r: Rig, seconds: number, between?: (t: number) => void) {
  const dt = 1 / 120;
  let [last, speed, worst, top] = [r.position() as number[], null as number[] | null, 0, 0];
  for (let t = 0; t < seconds; t += dt) {
    between?.(t);
    r.step(dt);
    const now = r.position();
    const v = now.map((x, i) => (x - last[i]) / dt);
    if (speed) worst = Math.max(worst, gap(v, speed));
    top = Math.max(top, Math.hypot(...v));
    [last, speed] = [now, v];
  }
  return worst / top;
}

describe("the camera", () => {
  it("arrives, at rest, in 0.9 to 2.2 s", () => {
    const r = at(HOME);
    r.fly(PAGE);
    let t = 0;
    while (r.flying) t += (r.step(1 / 120), 1 / 120);
    expect(t).toBeGreaterThan(0.89);
    expect(t).toBeLessThan(2.25);
    expect(gap(r.target, PAGE.target)).toBeLessThan(1e-6);
    expect(r.dist).toBeCloseTo(25, 6);
    expect(r.moving()).toBe(false);
  });

  it("flies on a curve, not a line", () => {
    const r = at(HOME);
    const from = r.position();
    r.fly(PAGE);
    const end = at(PAGE).position();
    let off = 0;
    while (r.flying) {
      r.step(1 / 120);
      const p = r.position();
      const d = end.map((v, i) => v - from[i]);
      const k = d.reduce((s, v, i) => s + v * (p[i] - from[i]), 0) / d.reduce((s, v) => s + v * v, 0);
      off = Math.max(off, gap(p, from.map((v, i) => v + d[i] * k)));
    }
    expect(off).toBeGreaterThan(5);
  });

  it("never jumps, whatever interrupts it", () => {
    const r = at(HOME);
    r.fly(PAGE);
    let [a, b] = [false, false];
    const cut = roughest(r, 3, (t) => {
      if (t > 0.6 && !a) (a = true, r.take());
      if (t > 0.8 && !b) (b = true, r.fly(HOME));
    });
    expect(cut).toBeLessThan(0.2);
  });

  it("skips the opening shot to its end, and lets the input that did it through", () => {
    const r = at({ ...HOME, dist: 400, theta: -1 });
    r.fly(HOME, { ms: 3500, kind: "opening" });
    for (let i = 0; i < 60; i++) r.step(1 / 60);
    r.turn(0.3, 0);
    expect(r.flying).toBeNull();
    for (let i = 0; i < 90; i++) r.step(1 / 60);
    expect(r.view.theta).toBeCloseTo(0.3, 2);
    expect(r.dist).toBeCloseTo(120, 0);
  });

  it("follows a page that moves while it flies there", () => {
    const r = at(HOME);
    let t = 0;
    const page = (): [number, number, number] => [40 * Math.cos(t), 20, 40 * Math.sin(t)];
    r.fly({ ...PAGE, target: page() }, { follow: page });
    while (r.flying) {
      t += 1 / 60;
      r.step(1 / 60);
    }
    expect(gap(r.target, page())).toBeLessThan(1e-6);
  });

  it("stays above the water and inside its zoom range, and turns the short way round", () => {
    const r = at(HOME);
    [r.floor, r.near, r.far] = [2, 10, 500];
    for (let i = 0; i < 40; i++) (r.turn(0, 0.2), r.step(1 / 30));
    for (let i = 0; i < 60; i++) (r.zoom(1.3), r.step(1 / 30));
    expect(r.position()[1]).toBeGreaterThanOrEqual(2 - 1e-6);
    expect(r.dist).toBeLessThanOrEqual(500.01);
    for (let i = 0; i < 80; i++) (r.zoom(0.7), r.step(1 / 30));
    expect(r.dist).toBeGreaterThanOrEqual(9.99);
    r.jump({ ...HOME, theta: 3 });
    r.fly({ ...HOME, theta: -3 });
    while (r.flying) r.step(1 / 60);
    expect(r.view.theta).toBeCloseTo(2 * Math.PI - 3, 5);
  });

  it("keeps the place under the pointer when it zooms", () => {
    const r = at({ target: [0, 0, 0], dist: 100, theta: 0, phi: Math.PI / 2 });
    r.zoom(0.5, [20, 0, 0]);
    for (let i = 0; i < 120; i++) r.step(1 / 60);
    expect(r.target[0]).toBeCloseTo(10, 2); // 20 was at 20/100 of the view; now (20 - 10) / 50
  });

  it("moves the same whatever the frame rate", () => {
    const run = (dt: number) => {
      const r = at(HOME);
      r.turn(0.5, 0.1);
      for (let t = 0; t < 0.2 - 1e-9; t += dt) r.step(dt);
      return r.position();
    };
    expect(gap(run(1 / 30), run(1 / 150))).toBeLessThan(0.01);
  });
});

it("stays above the hills on its way", () => {
  const rig = new Rig();
  const hill = (x: number, z: number) => 30 * Math.exp(-((x - 20) ** 2 + (z - 30) ** 2) / 200);
  rig.ground = (x, z) => hill(x, z) + 1;
  rig.jump({ target: [0, 2, 0], dist: 40, theta: 0, phi: 1.5 });
  rig.turn(1.4, 0);
  for (let k = 0; k < 200; k++) {
    rig.step(1 / 60);
    const [x, y, z] = rig.position();
    expect(y).toBeGreaterThan(hill(x, z));
  }
});
