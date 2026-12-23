// The README's three recordings, on the tests' own clock and an invented vault (--demo), never a real one:
//   npm run build && node tests/readme-demo.mjs [brain,sky,styles]   (writes docs/demo/*.webp; needs FFmpeg)
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { close, GRAPHS, open, ready } from "./graph-page.mjs";

const OUT = fileURLToPath(new URL("../../docs/demo/", import.meta.url));
const FPS = 12;
mkdirSync(OUT, { recursive: true });

/** Opens the app on 1,500 invented pages; `film(seconds, each)` takes the frames, `save(name, width)` makes the picture. */
async function record(style, quality, { focus, width, height }, scene) {
  const page = await open(GRAPHS[1], { info: { graph_style: style, quality, path: null, demo: "1500,19" }, viewport: { width, height } });
  const work = mkdtempSync(join(tmpdir(), "lantern-demo-"));
  let n = 0;
  const step = (seconds) => page.evaluate((k) => { for (let i = 0; i < k; i++) window.__lantern.step(1000 / 60); }, Math.round(60 * seconds));
  const film = async (seconds, each = () => {}) => {
    for (let k = 0; k < seconds * FPS; k++) {
      await page.evaluate(each);
      await step(1 / FPS);
      await page.screenshot({ path: join(work, `${String(n++).padStart(4, "0")}.png`) });
    }
  };
  const save = (name, w) => {
    const to = join(OUT, `${name}.webp`);
    execFileSync("ffmpeg", ["-y", "-v", "error", "-framerate", String(FPS), "-i", join(work, "%04d.png"),
      "-vf", `scale=${w}:-2:flags=lanczos`, "-c:v", "libwebp_anim", "-quality", "74", "-compression_level", "5", "-loop", "0", to]);
    console.log(`${name}: ${n} frames, ${(statSync(to).size / 1e6).toFixed(1)} MB${page.errors.length ? `\n  ${page.errors.join("\n  ")}` : ""}`);
  };
  if (focus) {
    await page.locator(".graph-canvas").focus();
    await page.keyboard.press("f");
    await page.waitForTimeout(400);
    await page.addStyleTag({ content: ".focus-exit, .graph-keys { display: none !important } .graph-canvas { outline: none !important }" });
  }
  await step(1 / 60); // from here on time only moves when it's told to
  try {
    await scene({ page, film, step, save });
  } finally {
    rmSync(work, { recursive: true, force: true });
    await page.context().close();
  }
}

const turn = () => window.__lanternGraph.adapter.turn(0.006, 0);
const scenes = {
  // Loose cells become a brain, which then turns.
  brain: () => record("neural", "ultra", { focus: true, width: 1200, height: 675 }, async ({ page, film, save }) => {
    await page.evaluate(() => {
      const a = window.__lanternGraph.adapter;
      a.opening();
      a.rig.jump(a.openingView());
      a.rig.fly(a.homeView(), { ms: 3500, kind: "opening", curve: 0.4 });
    });
    await film(3.8);
    await film(3.5, turn);
    save("brain", 800);
  }),
  // A page opened from the list, its links as arcs, and back to the whole sky.
  sky: () => record("constellation", "high", { width: 1440, height: 810 }, async ({ page, film, save }) => {
    await film(1);
    await page.locator("button", { hasText: "Amber cellar 48" }).first().dispatchEvent("click");
    await page.locator(".page-panel").waitFor();
    await film(3);
    await page.getByRole("button", { name: "Close page" }).click();
    await page.getByRole("button", { name: "Reset view" }).click();
    await film(2.2);
    save("sky", 900);
  }),
  // The other styles, one after the other.
  styles: () => record("galaxy", "ultra", { focus: true, width: 1200, height: 720 }, async ({ page, film, step, save }) => {
    for (const id of ["galaxy", "blackhole", "lantern", "topographic"]) {
      await page.evaluate((id) => window.__lanternGraph.setStyle(id), id);
      await ready(page, id);
      await page.evaluate(() => { const a = window.__lanternGraph.adapter; a.goHome(0); a.touched?.(); });
      await step(1);
      await film(1.6, turn);
    }
    save("styles", 800);
  }),
};
for (const name of (process.argv[2] ?? Object.keys(scenes).join()).split(",")) await scenes[name]();
await close();
