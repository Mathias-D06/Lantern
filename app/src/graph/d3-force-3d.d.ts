// d3-force-3d ships no types; only what the layout worker uses.
declare module "d3-force-3d" {
  type Accessor = number | ((d: never, i: number) => number);
  interface Force {
    strength(s: Accessor): Force;
    distance(d: Accessor): Force;
    theta(t: number): Force;
  }
  interface Sim {
    randomSource(f: () => number): Sim;
    force(name: string, f: unknown): Sim;
    stop(): Sim;
    tick(): Sim;
  }
  export function forceSimulation(nodes: object[], dims?: number): Sim;
  export function forceLink(links: object[]): Force;
  export function forceManyBody(): Force;
  export function forceCenter(): unknown;
  export function forceX(x: Accessor): Force;
  export function forceY(y: Accessor): Force;
  export function forceZ(z: Accessor): Force;
}
