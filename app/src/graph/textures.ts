// Textures made on the computer they're shown on: there are no image files, and the CSP allows none from elsewhere.
import * as THREE from "three/webgpu";
import { rng } from "./points";

function finish(t: THREE.Texture) {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Smooth random values on a tiling grid of `cells`, sampled at (x, y) in 0..1. */
function grid(cells: number, seed: number) {
  const r = rng(seed);
  const v = Float32Array.from({ length: cells * cells }, () => r.u());
  const at = (x: number, y: number) => v[(((y % cells) + cells) % cells) * cells + (((x % cells) + cells) % cells)];
  return (x: number, y: number) => {
    const [gx, gy] = [x * cells, y * cells];
    const [ix, iy] = [Math.floor(gx), Math.floor(gy)];
    const [fx, fy] = [gx - ix, gy - iy];
    const [sx, sy] = [fx * fx * fx * (fx * (6 * fx - 15) + 10), fy * fy * fy * (fy * (6 * fy - 15) + 10)];
    const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * sx;
    const low = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * sx;
    return top + (low - top) * sy;
  };
}

/** Tiling cloud noise, a different one in each channel, each with mean 0.5. */
export function noiseTexture(size = 256): THREE.Texture {
  const data = new Uint8Array(size * size * 4);
  for (let c = 0; c < 4; c++) {
    const octaves = [4, 8, 16, 32, 64].map((cells, k) => grid(cells, 100 * c + k + 1));
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      let [sum, all, w] = [0, 0, 1];
      for (const o of octaves) {
        sum += o(x / size, y / size) * w;
        all += w;
        w *= 0.55;
      }
      data[4 * (y * size + x) + c] = 255 * Math.min(1, Math.max(0, 0.5 + 1.5 * (sum / all - 0.5)));
    }
  }
  return finish(new THREE.DataTexture(data, size, size, THREE.RGBAFormat));
}

/** Handmade paper: r = how much light its fibres let through, g = crease height, b = cloudy thickness, a = fine tooth. */
export function paperTexture(size = 512): THREE.Texture {
  const r = rng(41);
  const fibre = new Float32Array(size * size).fill(0);
  const dab = (x: number, y: number, v: number) => {
    const [ix, iy] = [Math.floor(x), Math.floor(y)];
    const [fx, fy] = [x - ix, y - iy];
    for (const [a, b, w] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) {
      fibre[(((iy + b) % size) + size) % size * size + ((((ix + a) % size) + size) % size)] += v * w;
    }
  };
  // Long mulberry fibres, curling a little, a few of them thick.
  for (let k = 0; k < size * 3.2; k++) {
    let [x, y, a] = [r.u() * size, r.u() * size, r.u() * 6.283];
    const long = size * (0.04 + 0.16 * r.u() * r.u());
    const thick = r.u() < 0.06 ? 0.9 : 0.16 + 0.24 * r.u();
    const curl = (r.u() - 0.5) * 0.05;
    for (let s = 0; s < long; s += 0.7) {
      dab(x, y, thick * Math.sin((Math.PI * s) / long) * 0.7);
      x += Math.cos(a) * 0.7;
      y += Math.sin(a) * 0.7;
      a += curl + (r.u() - 0.5) * 0.12;
    }
  }
  // Creases: flat facets that meet in ridges, as in paper that has been folded away and opened.
  const facets = (cells: number, seed: number) => {
    const q = rng(seed);
    const p = Array.from({ length: cells * cells }, () => [q.u(), q.u(), (q.u() - 0.5) * 2, (q.u() - 0.5) * 2, q.u()]);
    return (x: number, y: number) => {
      const [gx, gy] = [x * cells, y * cells];
      const [ix, iy] = [Math.floor(gx), Math.floor(gy)];
      let [d1, d2, h1, h2] = [9, 9, 0, 0];
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const c = p[(((iy + b) % cells) + cells) % cells * cells + ((((ix + a) % cells) + cells) % cells)];
        const [dx, dy] = [gx - ix - a - c[0], gy - iy - b - c[1]];
        const d = dx * dx + dy * dy;
        const h = c[4] + 0.5 * (dx * c[2] + dy * c[3]);
        if (d < d1) [d2, h2, d1, h1] = [d1, h1, d, h];
        else if (d < d2) [d2, h2] = [d, h];
      }
      const edge = Math.min(1, (Math.sqrt(d2) - Math.sqrt(d1)) * 3.5);
      return h1 * (0.5 + 0.5 * edge) + h2 * (0.5 - 0.5 * edge);
    };
  };
  const [big, small, cloud, tooth] = [facets(5, 7), facets(13, 8), grid(9, 9), grid(170, 10)];
  const cloud2 = grid(23, 11);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const [u, v, o] = [x / size, y / size, y * size + x];
    data[4 * o] = 255 * Math.min(1, Math.max(0, 1 - 0.55 * Math.min(1.4, fibre[o])));
    data[4 * o + 1] = 255 * Math.min(1, Math.max(0, 0.7 * big(u, v) + 0.3 * small(u, v)));
    data[4 * o + 2] = 255 * (0.65 * cloud(u, v) + 0.35 * cloud2(u, v));
    data[4 * o + 3] = 255 * tooth(u, v);
  }
  return finish(new THREE.DataTexture(data, size, size, THREE.RGBAFormat));
}

/** A net of cells with narrow borders, tiling: r = how far from the border (0 on it), g = a smaller net, b = one number
 *  per cell. For the skin of a star. */
export function cellTexture(size = 256): THREE.Texture {
  const data = new Uint8Array(size * size * 4);
  const net = (cells: number, seed: number) => {
    const r = rng(seed);
    const at = Float32Array.from({ length: cells * cells * 3 }, () => r.u());
    return (x: number, y: number) => {
      const [gx, gy] = [x * cells, y * cells];
      const [ix, iy] = [Math.floor(gx), Math.floor(gy)];
      let [first, second, own] = [9, 9, 0];
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const k = 3 * ((((iy + b) % cells) + cells) % cells * cells + ((((ix + a) % cells) + cells) % cells));
        const d = Math.hypot(ix + a + at[k] - gx, iy + b + at[k + 1] - gy);
        if (d < first) [second, first, own] = [first, d, at[k + 2]];
        else if (d < second) second = d;
      }
      return [second - first, own];
    };
  };
  const [big, small] = [net(12, 71), net(31, 72)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const [a, own] = big(x / size, y / size);
    const [b] = small(x / size, y / size);
    data.set([255 * Math.min(1, a * 1.6), 255 * Math.min(1, b * 1.6), 255 * own, 255], 4 * (y * size + x));
  }
  return finish(new THREE.DataTexture(data, size, size, THREE.RGBAFormat));
}
