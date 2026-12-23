// A style that draws nothing and remembers what it was told, for the tests that run without WebGL.
import type { View } from "./rig";
import type { Data, Quality, StyleAdapter, StyleContext, ViewState } from "./types";

export class FakeStyle implements StyleAdapter {
  animated = false;
  data!: Data;
  state!: ViewState;
  quality!: Quality;
  tokensSet = 0;
  updates = 0;
  homes = 0;
  flights: number[] = [];
  disposed = false;
  private el = document.createElement("canvas");

  /** Set to keep the next mounts waiting, as a long layout does. */
  static hold: Promise<void> | null = null;
  /** Set to make the next mounts fail, as a machine without WebGL does. */
  static broken = false;
  /** Set to give it a camera, and pages that stay in place whatever is hidden. */
  static camera: View | null = null;
  readonly steady = FakeStyle.camera !== null;
  /** Set to have it pass for one on the shared renderer: the old one stays until the new one is ready. */
  static onStage = false;
  readonly staged = FakeStyle.onStage || undefined;
  views: View[] = [];
  view() { return FakeStyle.camera as View; }
  setView(v: View) { this.views.push(v); }

  async mount(el: HTMLElement, ctx: StyleContext) {
    if (FakeStyle.broken) throw new Error("no WebGL");
    this.data = ctx.data;
    this.state = ctx.state;
    this.quality = ctx.quality;
    if (FakeStyle.hold) await FakeStyle.hold;
    el.appendChild(this.el);
  }
  setState(state: ViewState) { this.state = state; }
  setTokens() { this.tokensSet++; }
  setQuality(quality: Quality) { this.quality = quality; }
  update() { this.updates++; }
  resize() {}
  /** Node i is clicked at x = 30 i; the stage is 0 px wide in jsdom, so every label sits at the origin. */
  pick(x: number) { return Math.round(x / 30) < this.state.shownNodes ? Math.round(x / 30) : null; }
  captions?: StyleAdapter["captions"];
  project(i: number): ReturnType<StyleAdapter["project"]> { return i >= 0 && i < this.state.shownNodes ? { x: 0, y: 0 } : null; }
  click(i: number) {
    for (const type of ["pointerdown", "pointerup"]) {
      this.el.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX: 30 * i, clientY: 10 }));
    }
  }
  flyTo(i: number) { this.flights.push(i); }
  goHome() { this.homes++; }
  zoomBy() {}
  turn() {}
  moving() { return false; }
  getStats() { return { drawCalls: 0, triangles: 0, points: 0, lines: 0, geometries: 0, textures: 0, programs: 0 }; }
  canvas() { return this.el; }
  dispose() {
    this.disposed = true;
    this.el.remove();
  }
}
