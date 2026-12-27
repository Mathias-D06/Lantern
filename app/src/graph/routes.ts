// Ways over the map from one page to others: by sea where it can, on foot over the passes where it must.
// Pure TypeScript, no DOM or three.js.

export const WAY_POINTS = 64;
const SLOW = 3.5; // a step on land costs this many at sea
const STEEP = 60; // and this much more per share of the highest peak climbed

/** The cheapest ways from one cell to several, each as WAY_POINTS (x, y) cells evenly spread along it. `height` is
 *  0 to 1 on a grid of size * size, `sea` where the water stands. */
export function routes(height: Float32Array, size: number, sea: number, from: [number, number], to: [number, number][]): Float32Array[] {
  const cell = ([x, y]: [number, number]) => Math.round(y) * size + Math.round(x);
  const cost = new Float64Array(size * size).fill(Infinity);
  const back = new Int32Array(size * size).fill(-1);
  const start = cell(from);
  cost[start] = 0;
  // A heap of cells, the cheapest on top; a cell may be in it more than once.
  const [heap, price]: [number[], number[]] = [[start], [0]];
  const swap = (a: number, b: number) => {
    [heap[a], heap[b]] = [heap[b], heap[a]];
    [price[a], price[b]] = [price[b], price[a]];
  };
  const push = (k: number, c: number) => {
    let i = heap.push(k) - 1;
    price.push(c);
    for (let up = (i - 1) >> 1; i > 0 && price[up] > price[i]; i = up, up = (i - 1) >> 1) swap(i, up);
  };
  const pop = () => {
    const [k, c] = [heap[0], price[0]];
    const [lastK, lastC] = [heap.pop()!, price.pop()!];
    if (heap.length) {
      [heap[0], price[0]] = [lastK, lastC];
      for (let i = 0; ;) {
        let least = i;
        for (const c2 of [2 * i + 1, 2 * i + 2]) if (c2 < heap.length && price[c2] < price[least]) least = c2;
        if (least === i) break;
        swap(i, least);
        i = least;
      }
    }
    return [k, c];
  };
  const wanted = new Set(to.map(cell));
  while (heap.length && wanted.size) {
    const [k, c] = pop();
    if (c > cost[k]) continue;
    wanted.delete(k);
    const [x, y] = [k % size, Math.floor(k / size)];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const [u, v] = [x + dx, y + dy];
      if ((!dx && !dy) || u < 0 || v < 0 || u >= size || v >= size) continue;
      const q = v * size + u;
      const [a, b] = [Math.max(sea, height[k]), Math.max(sea, height[q])];
      const next = c + Math.hypot(dx, dy) * (height[q] > sea ? SLOW : 1) + STEEP * Math.abs(b - a);
      if (next < cost[q]) {
        cost[q] = next;
        back[q] = k;
        push(q, next);
      }
    }
  }
  return to.map((end) => {
    const way: [number, number][] = [end];
    for (let k = back[cell(end)]; k >= 0 && k !== start; k = back[k]) way.push([k % size, Math.floor(k / size)]);
    way.push(from);
    return even(soften(way.reverse()));
  });
}

/** Rounds the corners the grid leaves; the ends stay. */
function soften(way: [number, number][]) {
  let p = way;
  for (let round = 0; round < 12; round++) p = p.map((q, i) => (i && i < p.length - 1 ? [(p[i - 1][0] + 2 * q[0] + p[i + 1][0]) / 4, (p[i - 1][1] + 2 * q[1] + p[i + 1][1]) / 4] : q));
  return p;
}

function even(way: [number, number][]) {
  const far = [0];
  for (let i = 1; i < way.length; i++) far.push(far[i - 1] + Math.hypot(way[i][0] - way[i - 1][0], way[i][1] - way[i - 1][1]));
  const out = new Float32Array(2 * WAY_POINTS);
  for (let k = 0, i = 1; k < WAY_POINTS; k++) {
    const at = (far[far.length - 1] * k) / (WAY_POINTS - 1);
    while (i < way.length - 1 && far[i] < at) i++;
    const t = far[i] > far[i - 1] ? Math.min(1, (at - far[i - 1]) / (far[i] - far[i - 1])) : 0;
    for (let a = 0; a < 2; a++) out[2 * k + a] = way[i - 1][a] + (way[i][a] - way[i - 1][a]) * t;
  }
  return out;
}
