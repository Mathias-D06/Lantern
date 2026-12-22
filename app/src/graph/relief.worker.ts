// Weathers the land off the main thread. A real worker file, because the app's CSP allows no inlined ones.
import { landscape, type Plot, type Wish } from "./relief";

self.onmessage = (e: MessageEvent<{ plot: Plot; wish: Wish }>) => {
  const out = landscape(e.data.plot, e.data.wish);
  (self as unknown as Worker).postMessage(out, [out.height.buffer, out.ground.buffer, out.cover.buffer, out.trees.buffer]);
};
