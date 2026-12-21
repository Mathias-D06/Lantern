// Counts live WebGL contexts, so the smoke test can check that switching styles leaves none behind (P5).
const made: (WebGLRenderingContext | WebGL2RenderingContext)[] = [];
const original = HTMLCanvasElement.prototype.getContext;

HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, opts?: unknown) {
  const c = (original as (t: string, o?: unknown) => RenderingContext | null).call(this, type, opts);
  if (c && (type === "webgl" || type === "webgl2") && !made.includes(c as WebGL2RenderingContext)) {
    made.push(c as WebGL2RenderingContext);
  }
  return c;
} as typeof original;

export const countContexts = () => made.filter((c) => !c.isContextLost()).length;
