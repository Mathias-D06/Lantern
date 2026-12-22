// Runs the packaged renderer test. `speed`: no browser flags at all, results read from the app's log.
// `loss`: over the debug port, kills the GPU process under each path, then makes and drops 20 renderers.
import { spawn } from "node:child_process"; import { existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs"; import { join } from "node:path"; import { tmpdir } from "node:os"; import { chromium } from "playwright-core";
const EXE = join(import.meta.dirname, "../src-tauri/target/renderer-test/release/lantern-renderer-test.exe");
const LOG = join(process.env.LOCALAPPDATA, "local.lantern.renderer-test/logs/lantern.log");
const [mode, out, port = "9377"] = process.argv.slice(2), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), "lantern-rt-"));
const env = { ...process.env, WEBVIEW2_USER_DATA_FOLDER: profile };
delete env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS;
if (mode !== "speed") env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=" + port;
const from = existsSync(LOG) ? readFileSync(LOG).length : 0;
const child = spawn(EXE, ["--test-mode"], { env, stdio: "ignore" });
try {
  if (mode === "speed") {
    const read = () => (existsSync(LOG) ? readFileSync(LOG).subarray(from).toString() : "");
    const end = Date.now() + 170_000;
    while (!read().includes("page: finished") && Date.now() < end) await sleep(500);
    console.log(read().replaceAll('\\"', '"'));
    if (out) writeFileSync(out, read());
  } else {
    let b; for (let i = 0; i < 60 && !b; i++) { b = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null); if (!b) await sleep(250); }
    const page = b.contexts()[0].pages()[0];
    await page.waitForURL(/^http/);
    page.on("console", (m) => ["error", "warning"].includes(m.type()) && console.log("  console:", m.text().slice(0, 160)));
    await page.goto(`${new URL(page.url()).origin}/#manual`); await page.reload();
    await page.waitForFunction(() => window.__paths);
    if (mode === "steady") {
      for (const [w, h] of [[1920, 1080], [2944, 1840]]) for (const name of out === "film" ? ["webgpu film 1", "webgpu film 0.6", "three webgl2 film 1", "three webgl2 film 0.6"] : ["own webgl2", "three webgl2", "webgpu", "webgpu no dof", "webgpu 0.6"])
        console.log(JSON.stringify(await page.evaluate(([n, w, h]) => window.__steady(n, 262144, w, h), [name, w, h]).catch((e) => `${name}: ${String(e).slice(0, 300)}`)));
      await b.close();
    } else {
    const cdp = await b.newBrowserCDPSession();
    for (const name of mode === "loss" ? [out] : []) {
      await page.evaluate(async (name) => {
        const s = (window.__s = await window.__paths[name]({ count: 131072, w: 1280, h: 720 }));
        document.getElementById("stage").replaceChildren(s.canvas);
        s.set(0, 1 / 60); s.frame();
        window.__lost = null;
        const t0 = performance.now(), hit = (why) => (window.__lost ??= { after: Math.round(performance.now() - t0), why });
        if (s.renderer.backend) s.renderer.onDeviceLost = (i) => hit(`${i.api}: ${i.reason} ${i.message}`.slice(0, 120));
        s.canvas.addEventListener("webglcontextlost", () => hit("webglcontextlost"));
      }, name);
      await cdp.send("Browser.crashGpuProcess").catch((e) => console.log("  crash:", String(e).slice(0, 120)));
      await page.waitForFunction(() => window.__lost, null, { timeout: 8000 }).catch(() => {});
      console.log(name, "lost:", JSON.stringify(await page.evaluate(() => window.__lost)));
      const again = await page.evaluate(async (name) => {
        try { window.__s.dispose(); } catch (e) { console.warn("dispose: " + e); }
        const t0 = performance.now();
        for (let i = 1; i <= 10; i++) {
          try {
            const s = await window.__paths[name]({ count: 131072, w: 1280, h: 720 });
            document.getElementById("stage").replaceChildren(s.canvas); s.set(0, 1 / 60); await s.timed(() => s.frame());
            const r = { tries: i, ms: Math.round(performance.now() - t0), backend: s.backend }; s.dispose(); return r;
          } catch (e) { console.warn("retry: " + e); await new Promise((r) => setTimeout(r, 300)); }
        }
        return "never came back";
      }, name);
      console.log(name, "rebuilt:", JSON.stringify(again));
      await sleep(1500);
    }
    for (const name of mode === "twenty" ? [out] : []) {
      const r = await page.evaluate(async (name) => {
        const ms = [], heap = [];
        for (let i = 0; i < 20; i++) {
          const t0 = performance.now();
          const s = await window.__paths[name]({ count: 131072, w: 1280, h: 720 });
          s.set(0, 1 / 60); await s.timed(() => s.frame()); s.dispose();
          ms.push(Math.round(performance.now() - t0)); heap.push(Math.round(performance.memory.usedJSHeapSize / 1e6));
        }
        return { ms, heap };
      }, name);
      console.log(name, "20 times:", JSON.stringify(r));
    }
    await b.close();
    }
  }
} finally { child.kill(); await sleep(600); try { rmSync(profile, { recursive: true, force: true }); } catch { /* still held */ } }
