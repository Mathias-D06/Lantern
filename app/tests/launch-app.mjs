// Starting the packaged app for the CDP tests (themes-cdp.mjs, graph-cdp.mjs).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import net from "node:net";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const EXE = fileURLToPath(new URL("../src-tauri/target/release/lantern.exe", import.meta.url));

function freePort() {
  return new Promise((res, rej) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => res(port));
    });
    s.on("error", rej);
  });
}

async function waitForCdp(port, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (r.ok) return;
    } catch {
      // not ready yet
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`CDP on port ${port} did not become ready within ${timeoutMs} ms`);
}

/** Starts the packaged app in test mode on a copy of a vault, never the real one (no `vaultDir`: on none at all; `--demo` can do without test mode), and connects to its WebView2. */
export async function launchApp({ vaultDir, userDataDir, extraArgs = [], testMode = true, shows = '[aria-label="Pages by type"]' }) {
  const port = await freePort();
  const child = spawn(EXE, [...(testMode || !extraArgs.includes("--demo") ? ["--test-mode"] : []), ...(vaultDir ? ["--vault", vaultDir] : []), ...extraArgs], {
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
      WEBVIEW2_USER_DATA_FOLDER: userDataDir,
    },
    stdio: "ignore",
  });
  try {
    await waitForCdp(port);
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    let page = null;
    const deadline = Date.now() + 10000;
    while (!page && Date.now() < deadline) {
      for (const ctx of browser.contexts()) {
        const p = ctx.pages()[0];
        if (p) {
          page = p;
          break;
        }
      }
      if (!page) await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(page, "Lantern page did not appear in WebView2");
    await page.locator(shows).waitFor({ state: "visible", timeout: 15000 });
    return {
      browser,
      page,
      async close() {
        try {
          await browser.close();
        } catch {
          // ignore
        }
        if (!child.killed) {
          child.kill();
          await new Promise((r) => setTimeout(r, 400));
        }
      },
    };
  } catch (err) {
    if (!child.killed) child.kill();
    throw err;
  }
}
