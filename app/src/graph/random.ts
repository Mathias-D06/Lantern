/** A seeded uniform random source and a normal sample, for procedural placement that's the same every run. */
export function rng(seed: number) {
  let s = seed >>> 0;
  const u = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 0x100000000);
  const normal = () => Math.sqrt(-2 * Math.log(u() + 1e-9)) * Math.cos(6.2831853 * u());
  return { u, normal };
}
