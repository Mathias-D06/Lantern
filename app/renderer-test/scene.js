// The same small world for every path: 300 paper lanterns over a floor, seen from close by.
export const LANTERNS = 300;
export const PROFILE = [[0.42, 0], [0.78, 0.22], [0.92, 0.75], [0.82, 1.3], [0.5, 1.62], [0.32, 1.7]];
export function places() {
  let s = 7;
  const u = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 0x100000000);
  return Array.from({ length: LANTERNS }, () => [(u() - 0.5) * 120, 3 + u() * 35, (u() - 0.5) * 120, 1.5 + u() * 2, u()]);
}
export const FOCUS = 45, RANGE = 30, BOKEH = 6;
export const cameraAt = (camera, t) => {
  camera.position.set(Math.sin(t * 0.3) * 45, 14, Math.cos(t * 0.3) * 45);
  camera.lookAt(0, 14, 0);
};
