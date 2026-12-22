// Independent RK4 verification of the precomputed Schwarzschild light-bending tables (app/src/graph/bend.ts).
import { describe, expect, it } from "vitest";
import { aim, along, buildBend, eAxis, look, phiAxis, ray, uAxis, type Bend } from "./bend";

const BC = Math.sqrt(27) / 2;
const RK_STEP = 1e-3;

/** Steps u'' = 1.5 u^2 - u from a camera at r0 with angle delta using RK4, up to psiMax (or until u <= 0 or u >= 1).
 *  Calls onSample(psi, u) at every requested sample angle psi <= reached. */
function rk4Trace(r0: number, delta: number, psiMax: number, samplePsis: number[]): Float64Array {
  const out = new Float64Array(samplePsis.length);
  const u0 = 1 / r0;
  if (delta <= 1e-12) {
    for (let k = 0; k < samplePsis.length; k++) out[k] = samplePsis[k] > 0 ? 1 : u0;
    return out;
  }
  if (delta >= Math.PI - 1e-12) {
    for (let k = 0; k < samplePsis.length; k++) out[k] = samplePsis[k] > 0 ? 0 : u0;
    return out;
  }
  let u = u0;
  let v = u0 * Math.sqrt(1 - u0) / Math.tan(delta); // du/dphi at camera
  let psi = 0;
  let idx = 0;
  while (idx < samplePsis.length && samplePsis[idx] <= 0) {
    out[idx++] = u0;
  }

  const acc = (val: number) => 1.5 * val * val - val;
  const step = (h: number) => {
    const k1u = v;
    const k1v = acc(u);
    const u2 = u + 0.5 * h * k1u;
    const v2 = v + 0.5 * h * k1v;
    const k2u = v2;
    const k2v = acc(u2);
    const u3 = u + 0.5 * h * k2u;
    const v3 = v + 0.5 * h * k2v;
    const k3u = v3;
    const k3v = acc(u3);
    const u4 = u + h * k3u;
    const v4 = v + h * k3v;
    const k4u = v4;
    const k4v = acc(u4);
    return [u + (h / 6) * (k1u + 2 * k2u + 2 * k3u + k4u), v + (h / 6) * (k1v + 2 * k2v + 2 * k3v + k4v)] as const;
  };

  while (idx < samplePsis.length && psi < psiMax) {
    const nextSample = samplePsis[idx];
    const h = Math.min(RK_STEP, nextSample - psi);
    const [nu, nv] = step(h);
    if (nu <= 0) {
      while (idx < samplePsis.length) out[idx++] = 0;
      break;
    }
    if (nu >= 1) {
      while (idx < samplePsis.length) out[idx++] = 1;
      break;
    }
    u = nu;
    v = nv;
    psi += h;
    if (Math.abs(psi - nextSample) < 1e-12) {
      out[idx++] = u;
    }
  }
  return out;
}

/** Reference u(psi) at a single angle psi via RK4. */
function rk4At(r0: number, delta: number, psi: number): number {
  return rk4Trace(r0, delta, psi, [psi])[0];
}

/** Reference aim: bisects delta on the independent RK4 solver. */
function rk4Aim(r0: number, r1: number, psi: number): number {
  const u1 = 1 / r1;
  let lo = 0;
  let hi = Math.PI;
  for (let k = 0; k < 28; k++) {
    const mid = 0.5 * (lo + hi);
    if (rk4At(r0, mid, psi) > u1) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

let bend: Bend;
let buildMs = 0;

describe("bend", () => {
  it("builds deterministically within 150 ms (hard limit 450 ms)", () => {
    const t0 = performance.now();
    bend = buildBend();
    buildMs = performance.now() - t0;
    const again = buildBend();
    console.log(`[bench] buildBend (${bend.eSize}x${bend.uSize} / ${bend.eSize}x${bend.phiSize}): ${buildMs.toFixed(2)} ms`);
    expect(bend.eSize).toBeLessThanOrEqual(512);
    expect(bend.uSize).toBeLessThanOrEqual(512);
    expect(bend.phiSize).toBeLessThanOrEqual(512);
    expect(bend.swept).toEqual(again.swept);
    expect(bend.radius).toEqual(again.radius);
    expect(bend.turn).toEqual(again.turn);
    expect(buildMs).toBeLessThan(450);
  });

  it("axes stay in 0..1, phiAxis reaches at least 3 pi, and look matches texel centres", () => {
    for (const e of [0, 1e-7, 1e-4, 4 / 27 - 1e-5, 4 / 27, 4 / 27 + 1e-5, 1, 100, Infinity]) {
      const ex = eAxis(e);
      expect(ex).toBeGreaterThanOrEqual(0);
      expect(ex).toBeLessThanOrEqual(1);
      for (const u of [0, 0.01, 0.2, 0.5, 0.66, 0.8, 1]) {
        const uy = uAxis(e, u);
        expect(uy).toBeGreaterThanOrEqual(0);
        expect(uy).toBeLessThanOrEqual(1);
      }
    }
    expect(phiAxis(0)).toBeGreaterThanOrEqual(0);
    expect(phiAxis(3 * Math.PI)).toBeLessThanOrEqual(1);
    expect(phiAxis(3 * Math.PI)).toBeGreaterThan(phiAxis(2.9 * Math.PI)); // not clamped before 3 pi

    const tiny = Float32Array.of(10, 20, 30, 40);
    expect(look(tiny, 2, 2, 0.25, 0.25)).toBeCloseTo(10, 6);
    expect(look(tiny, 2, 2, 0.75, 0.25)).toBeCloseTo(20, 6);
    expect(look(tiny, 2, 2, 0.5, 0.5)).toBeCloseTo(25, 6);
    expect(look(tiny, 2, 2, 0, 0)).toBeCloseTo(10, 6);
    expect(look(tiny, 2, 2, 1, 1)).toBeCloseTo(40, 6);
  });

  it("matches RK4 along rays within 1 % in r for 1.2 < r < 60 (outside 0.002 rad of critical delta)", () => {
    const r0s = [6, 12, 30, 100];
    let maxRel = 0;
    let maxNearCrit = 0;
    let worstInfo = "";
    let nearCritCount = 0;
    let checked = 0;

    for (const r0 of r0s) {
      const u0 = 1 / r0;
      const deltaC = Math.asin(BC * u0 * Math.sqrt(1 - u0));
      for (let d = 0; d < 40; d++) {
        const delta = ((d + 0.5) / 40) * Math.PI;
        const r = ray(bend, r0, delta);
        const psiMax = Math.min(2.5 * Math.PI, Number.isFinite(r.end) ? r.end : 2.5 * Math.PI);
        if (psiMax <= 0.01) continue;

        const samples: number[] = [];
        const steps = 80;
        for (let s = 1; s <= steps; s++) samples.push((s / steps) * psiMax);
        const ref = rk4Trace(r0, delta, psiMax, samples);
        const nearCrit = Math.abs(delta - deltaC) < 0.002;

        for (let s = 0; s < samples.length; s++) {
          const uRef = ref[s];
          if (uRef <= 0 || uRef >= 1) continue;
          const rRef = 1 / uRef;
          if (rRef < 1.2 || rRef > 60) continue;

          const uGot = along(bend, r, samples[s]);
          const rel = uGot > 0 ? Math.abs(1 / uGot - rRef) / rRef : 1;
          if (nearCrit) {
            nearCritCount++;
            if (rel > maxNearCrit) maxNearCrit = rel;
          } else {
            checked++;
            if (rel > maxRel) {
              maxRel = rel;
              worstInfo = `r0=${r0} delta=${delta.toFixed(4)} (dc=${deltaC.toFixed(4)}) psi=${samples[s].toFixed(3)} rRef=${rRef.toFixed(3)} rGot=${uGot > 0 ? (1 / uGot).toFixed(3) : "inf"}`;
            }
          }
        }
      }
    }

    // Also explicitly probe within 0.002 rad of deltaC so we always measure and report it.
    for (const r0 of r0s) {
      const u0 = 1 / r0;
      const deltaC = Math.asin(BC * u0 * Math.sqrt(1 - u0));
      for (const offset of [-0.0015, -0.0005, 0.0005, 0.0015]) {
        const delta = deltaC + offset;
        const r = ray(bend, r0, delta);
        const psiMax = Math.min(2.5 * Math.PI, Number.isFinite(r.end) ? r.end : 2.5 * Math.PI);
        const samples: number[] = [];
        for (let s = 1; s <= 40; s++) samples.push((s / 40) * psiMax);
        const ref = rk4Trace(r0, delta, psiMax, samples);
        for (let s = 0; s < samples.length; s++) {
          const uRef = ref[s];
          if (uRef <= 0 || uRef >= 1) continue;
          const rRef = 1 / uRef;
          if (rRef < 1.2 || rRef > 60) continue;
          const uGot = along(bend, r, samples[s]);
          const rel = uGot > 0 ? Math.abs(1 / uGot - rRef) / rRef : 1;
          nearCritCount++;
          if (rel > maxNearCrit) maxNearCrit = rel;
        }
      }
    }

    console.log(
      `[acc] along vs RK4 (${checked} pts): max rel r err = ${(maxRel * 100).toFixed(3)}% (${worstInfo}); ` +
        `near critical (<0.002 rad, ${nearCritCount} pts): max = ${(maxNearCrit * 100).toFixed(3)}%`,
    );
    expect(checked).toBeGreaterThan(1000);
    expect(maxRel).toBeLessThan(0.01);
  });

  it("agrees with b < sqrt(27)/2 on which inward rays fall in", () => {
    for (const r0 of [2, 6, 12, 30, 100, 500]) {
      const u0 = 1 / r0;
      const deltaC = Math.asin(BC * u0 * Math.sqrt(1 - u0));
      for (let k = 0; k < 60; k++) {
        const delta = ((k + 0.5) / 60) * Math.PI;
        const b = (r0 * Math.sin(delta)) / Math.sqrt(1 - u0);
        const r = ray(bend, r0, delta);
        if (delta < Math.PI / 2) {
          expect(r.inward).toBe(true);
          expect(r.falls).toBe(b < BC);
          expect(Number.isFinite(r.end)).toBe(b >= BC);
        } else {
          expect(r.inward).toBe(false);
          expect(r.falls).toBe(false);
          expect(Number.isFinite(r.end)).toBe(true);
        }
      }
      // Tightly straddling critical angle.
      expect(ray(bend, r0, deltaC - 1e-6).falls).toBe(true);
      expect(ray(bend, r0, deltaC + 1e-6).falls).toBe(false);
    }
  });

  it("far-off rays bend by 2 / b (b = 200 within 2 %)", () => {
    const errs: number[] = [];
    for (const b of [50, 100, 200, 500]) {
      const e = 1 / (b * b);
      const turn = look(bend.turn, bend.eSize, 1, eAxis(e), 0.5);
      const bending = 2 * turn - Math.PI;
      const expected = 2 / b;
      const relErr = Math.abs(bending - expected) / expected;
      errs.push(relErr);
      if (b === 200) {
        console.log(`[acc] far-off bending at b=${b}: got=${bending.toFixed(6)}, 2/b=${expected.toFixed(6)}, err=${(relErr * 100).toFixed(3)}%`);
        expect(relErr).toBeLessThan(0.02);
      }
    }
    // Relative discrepancy from 2/b decreases as b grows (true 2nd-order term is 15 pi / (16 b^2)).
    expect(errs[2]).toBeLessThan(errs[0]);
    expect(errs[3]).toBeLessThan(errs[1]);
  });

  it("handles extreme geometries: near photon sphere, inside photon sphere, Einstein rings and radial rays", () => {
    const cases: [number, number, number][] = [
      [1.6, 1.3, 0.5],
      [1.6, 50, 3.1],
      [2.5, 1.25, 0.3],
      [10, 1.25, 2.5],
      [10, 10, Math.PI],
      [40, 40, Math.PI],
      [500, 2, 3.1],
    ];
    for (const [r0, r1, psi] of cases) {
      const d = aim(bend, r0, r1, psi);
      const uGot = along(bend, ray(bend, r0, d), psi);
      expect(Math.abs(1 / uGot - r1) / r1).toBeLessThan(0.01);
      expect(Math.abs(d - rk4Aim(r0, r1, psi))).toBeLessThan(0.0018);
    }
    expect(aim(bend, 10, 4, 0)).toBe(0);
    expect(aim(bend, 10, 20, 0)).toBe(Math.PI);
    const radialIn = ray(bend, 10, 0);
    expect(radialIn.falls).toBe(true);
    expect(along(bend, radialIn, 0.1)).toBe(1);
    const radialOut = ray(bend, 10, Math.PI);
    expect(radialOut.falls).toBe(false);
    expect(along(bend, radialOut, 0.1)).toBe(0);
  });

  it("round-trip aim matches r1 within 1 % and RK4 delta within 0.0018 rad", () => {
    const r0s = [8, 15, 40, 120];
    const r1s = [2, 4, 9, 30, 100];
    const psis = Array.from({ length: 12 }, (_, k) => 0.05 + (k / 11) * (3.1 - 0.05));

    let maxRelR = 0;
    let maxDeltaErr = 0;
    let worstR = "";
    let worstD = "";
    let count = 0;

    for (const r0 of r0s) {
      for (const r1 of r1s) {
        for (const psi of psis) {
          const d = aim(bend, r0, r1, psi);
          const uGot = along(bend, ray(bend, r0, d), psi);
          const relR = uGot > 0 ? Math.abs(1 / uGot - r1) / r1 : 1;
          const dRef = rk4Aim(r0, r1, psi);
          const dErr = Math.abs(d - dRef);
          count++;
          if (relR > maxRelR) {
            maxRelR = relR;
            worstR = `r0=${r0} r1=${r1} psi=${psi.toFixed(3)} d=${d.toFixed(4)} rGot=${(1 / uGot).toFixed(3)}`;
          }
          if (dErr > maxDeltaErr) {
            maxDeltaErr = dErr;
            worstD = `r0=${r0} r1=${r1} psi=${psi.toFixed(3)} d=${d.toFixed(5)} dRef=${dRef.toFixed(5)}`;
          }
        }
      }
    }

    console.log(
      `[acc] round-trip (${count} cases): max rel r1 err = ${(maxRelR * 100).toFixed(3)}% (${worstR}); ` +
        `max delta err vs RK4 = ${maxDeltaErr.toFixed(6)} rad (${worstD})`,
    );
    expect(maxRelR).toBeLessThan(0.01);
    expect(maxDeltaErr).toBeLessThan(0.0018);
  }, 30_000);

  it("aim runs under 0.02 ms per call (hard limit 0.06 ms)", () => {
    const cases: [number, number, number][] = [];
    for (const r0 of [8, 15, 40, 120]) {
      for (const r1 of [2, 4, 9, 30, 100]) {
        for (let k = 0; k < 15; k++) {
          cases.push([r0, r1, 0.05 + (k / 14) * 3.05]);
        }
      }
    }
    // Warm up JIT.
    let sink = 0;
    for (let w = 0; w < 5; w++) {
      for (const [r0, r1, psi] of cases) sink += aim(bend, r0, r1, psi);
    }
    const rounds = 20;
    const t0 = performance.now();
    for (let w = 0; w < rounds; w++) {
      for (const [r0, r1, psi] of cases) sink += aim(bend, r0, r1, psi);
    }
    const totalCalls = rounds * cases.length;
    const perCallMs = (performance.now() - t0) / totalCalls;
    console.log(`[bench] aim (${totalCalls} calls): ${(perCallMs * 1000).toFixed(2)} us = ${perCallMs.toFixed(5)} ms/call (sink=${sink.toFixed(1)})`);
    expect(perCallMs).toBeLessThan(0.06);
  });
});
