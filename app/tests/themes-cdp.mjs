// Automated Playwright-over-CDP verification against the real WebView2 Lantern app (docs/plans/phase-7.md).
// Launches src-tauri/target/release/lantern.exe in --test-mode against a temporary copy of app/fixtures/vault/
// (never vault/), checks all 6 themes x modes, live switching, non-Classic computed styles, comfort toggles,
// resize bounds, long page + source + search + graph, relaunch persistence, and --theme/--mode launch flags.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const APP_DIR = resolve(fileURLToPath(new URL("..", import.meta.url)));
const EXE = join(APP_DIR, "src-tauri", "target", "release", "lantern.exe");
const FIXTURE_VAULT = join(APP_DIR, "fixtures", "vault");

const THEMES = [
  { id: "classic", name: "Classic", modes: ["dark", "light"] },
  { id: "glass", name: "Glassmorphism", modes: ["dark", "light"] },
  { id: "neumorph", name: "Neumorphism", modes: ["dark", "light"] },
  { id: "bauhaus", name: "Bauhaus", modes: ["dark", "light"] },
  { id: "material", name: "Material 3 Expressive", modes: ["dark", "light"] },
  { id: "aurora", name: "Aurora", modes: ["dark"] },
];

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

async function launchApp({ vaultDir, userDataDir, extraArgs = [] }) {
  const port = await freePort();
  const child = spawn(EXE, ["--test-mode", "--vault", vaultDir, ...extraArgs], {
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
    await page.locator('[aria-label="Pages by type"]').waitFor({ state: "visible", timeout: 15000 });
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

async function sampleStyleSignature(page) {
  return page.evaluate(() => {
    const pick = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const cs = getComputedStyle(el);
      return {
        bg: cs.backgroundColor,
        fg: cs.color,
        border: cs.borderColor,
        font: cs.fontFamily,
        radius: cs.borderRadius,
        backdrop: cs.backdropFilter,
      };
    };
    return {
      theme: document.documentElement.dataset.theme,
      mode: document.documentElement.dataset.mode,
      body: pick("body"),
      topbar: pick(".topbar"),
      card: pick(".dash-card"),
      btnActive: pick(".btn-active"),
      search: pick(".search-input"),
    };
  });
}

async function run() {
  const work = mkdtempSync(join(tmpdir(), "lantern-cdp-"));
  const vaultCopy = join(work, "vault");
  const userDataDir = join(work, "webview2");
  cpSync(FIXTURE_VAULT, vaultCopy, { recursive: true });

  const results = [];
  let app = null;

  try {
    // 1. Launch, switch through every theme x mode in the Appearance dialog, and compare against Classic.
    app = await launchApp({ vaultDir: vaultCopy, userDataDir });
    const { page } = app;

    // Force Classic dark as the baseline reference.
    await page.getByRole("button", { name: "Appearance" }).click();
    await page.getByRole("radio", { name: "Classic" }).click();
    await page.getByRole("radio", { name: "Dark", exact: true }).click();
    await page.getByRole("button", { name: "Close appearance" }).click();
    const classicDark = await sampleStyleSignature(page);

    await page.getByRole("button", { name: "Appearance" }).click();
    await page.getByRole("radio", { name: "Light", exact: true }).click();
    await page.getByRole("button", { name: "Close appearance" }).click();
    const classicLight = await sampleStyleSignature(page);

    for (const theme of THEMES) {
      for (const mode of theme.modes) {
        await page.getByRole("button", { name: "Appearance" }).click();
        await page.getByRole("radio", { name: new RegExp(`^${theme.name}`) }).click();
        await page.getByRole("radio", { name: mode === "dark" ? "Dark" : "Light", exact: true }).click();
        await page.getByRole("button", { name: "Close appearance" }).click();

        const sig = await sampleStyleSignature(page);
        assert.equal(sig.theme, theme.id, `Expected theme ${theme.id}`);
        assert.equal(sig.mode, mode, `Expected mode ${mode} for ${theme.id}`);

        if (theme.id !== "classic") {
          const ref = mode === "dark" ? classicDark : classicLight;
          // Body background, card surface, active button fill and UI font must all diverge from Classic.
          assert.notEqual(sig.body.bg, ref.body.bg, `${theme.id} ${mode}: body bg stuck on Classic`);
          assert.notEqual(sig.card.bg, ref.card.bg, `${theme.id} ${mode}: card bg stuck on Classic`);
          assert.notEqual(sig.btnActive.bg, ref.btnActive.bg, `${theme.id} ${mode}: active button stuck on Classic`);
          assert.notEqual(sig.body.font, ref.body.font, `${theme.id} ${mode}: UI font stuck on Classic`);
        }
        results.push(`PASS theme-switch ${theme.id}/${mode}`);
      }
    }

    // 2. Aurora stays dark when Light is clicked and displays the dark-only hint.
    await page.getByRole("button", { name: "Appearance" }).click();
    await page.getByRole("radio", { name: /Aurora/ }).click();
    await page.getByRole("radio", { name: "Light", exact: true }).click();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.mode), "dark");
    assert.ok(await page.getByText(/dark mode only/i).isVisible());
    results.push("PASS aurora-dark-only");

    // 3. Comfort toggles: Reduce transparency removes backdrop-filter in Glass; Reduce motion stops Aurora drift.
    await page.getByRole("checkbox", { name: "Reduce transparency" }).check();
    await page.getByRole("checkbox", { name: "Reduce motion" }).check();
    await page.getByRole("button", { name: "Close appearance" }).click();
    const auroraComfort = await page.evaluate(() => ({
      transparency: document.documentElement.dataset.transparency,
      motion: document.documentElement.dataset.motion,
      auroraAnim: getComputedStyle(document.body, "::before").animationName,
    }));
    assert.equal(auroraComfort.transparency, "reduce");
    assert.equal(auroraComfort.motion, "reduce");
    assert.equal(auroraComfort.auroraAnim, "none");
    await page.getByRole("button", { name: "Appearance" }).click();
    await page.getByRole("radio", { name: "Glassmorphism" }).click();
    await page.getByRole("button", { name: "Close appearance" }).click();
    const glassReduced = await page.evaluate(() => getComputedStyle(document.querySelector(".topbar")).backdropFilter);
    assert.equal(glassReduced, "none");
    // Uncheck so subsequent checks use full effects.
    await page.getByRole("button", { name: "Appearance" }).click();
    await page.getByRole("checkbox", { name: "Reduce transparency" }).uncheck();
    await page.getByRole("checkbox", { name: "Reduce motion" }).uncheck();
    await page.getByRole("button", { name: "Close appearance" }).click();
    const glassBlur = await page.evaluate(() => getComputedStyle(document.querySelector(".topbar")).backdropFilter);
    assert.match(glassBlur, /blur\(/, `Expected blur on Glass topbar, got ${glassBlur}`);
    results.push("PASS comfort-toggles");

    // 4. Keyboard focus check.
    await page.getByRole("button", { name: "Dashboard" }).focus();
    await page.keyboard.press("Tab");
    const focusedLabel = await page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
    assert.equal(focusedLabel, "Graph");
    results.push("PASS keyboard-focus");

    // 5. Resize check (minimum 900x600 and large 1400x900) — no horizontal clipping.
    for (const [width, height] of [[900, 600], [1400, 900]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(150);
      const overflow = await page.evaluate(() => ({
        docScroll: document.documentElement.scrollWidth,
        docClient: document.documentElement.clientWidth,
        topbarRight: document.querySelector(".topbar").getBoundingClientRect().right,
      }));
      assert.ok(overflow.docScroll <= overflow.docClient + 2, `Horizontal overflow at ${width}x${height}`);
      assert.ok(overflow.topbarRight <= width + 2, `Topbar clipped at ${width}x${height}`);
    }
    results.push("PASS resize-900x600-and-1400x900");

    // 6. Long fixture page, footnote source, search with type + snippet, graph + legend + Linked from.
    await page.getByRole("region", { name: "Recently updated" }).getByRole("button", { name: "Restoration log" }).click();
    const panel = page.getByRole("complementary", { name: "Restoration log" });
    await panel.waitFor({ state: "visible" });
    assert.ok(await panel.locator("table").isVisible());
    assert.ok(await panel.locator("blockquote").isVisible());
    assert.ok(await panel.locator("pre").isVisible());
    assert.ok(await panel.getByRole("region", { name: "Linked from" }).isVisible());
    // Open footnote source on Brass lantern restoration.
    await page.getByLabel("Search").fill("pumpkins");
    const listbox = page.getByRole("listbox");
    await listbox.waitFor({ state: "visible" });
    assert.ok(await listbox.locator(".search-result-type").first().isVisible());
    assert.ok(await listbox.locator(".search-result-snippet").first().isVisible());
    await listbox.getByRole("button", { name: "Pumpkins" }).click();
    await page.getByRole("complementary", { name: "Pumpkins" }).waitFor({ state: "visible" });
    await page.getByRole("complementary", { name: "Pumpkins" }).locator(".citation").first().click();
    await page.getByRole("region", { name: "Source" }).waitFor({ state: "visible" });
    const topbarTop = await page.evaluate(() => document.querySelector(".topbar").getBoundingClientRect().top);
    assert.ok(topbarTop >= 0, `Topbar scrolled off-screen after citation click: top=${topbarTop}`);
    // Graph + cluster legend + Open page highlight.
    await page.getByRole("button", { name: "Graph" }).click();
    await page.getByRole("list", { name: "Cluster colours" }).waitFor({ state: "visible" });
    await page.getByRole("region", { name: "Pages" }).getByRole("button", { name: "Wicks" }).click();
    await page.getByRole("complementary", { name: "Wicks" }).waitFor({ state: "visible" });
    assert.ok(await page.getByRole("list", { name: "Cluster colours" }).getByText("Open page").isVisible());
    results.push("PASS page-source-search-graph");

    // 7. Save Bauhaus light, close and relaunch -> restored; then launch with --theme aurora -> not saved.
    await page.getByRole("button", { name: "Appearance" }).click();
    await page.getByRole("radio", { name: "Bauhaus" }).click();
    await page.getByRole("radio", { name: "Light", exact: true }).click();
    await page.getByRole("button", { name: "Close appearance" }).click();
    await app.close();
    app = null;

    app = await launchApp({ vaultDir: vaultCopy, userDataDir });
    const restored = await sampleStyleSignature(app.page);
    assert.equal(restored.theme, "bauhaus", "Relaunch did not restore saved theme");
    assert.equal(restored.mode, "light", "Relaunch did not restore saved mode");
    await app.close();
    app = null;
    results.push("PASS relaunch-restores-theme");

    app = await launchApp({ vaultDir: vaultCopy, userDataDir, extraArgs: ["--theme", "aurora", "--mode", "dark"] });
    const flagged = await sampleStyleSignature(app.page);
    assert.equal(flagged.theme, "aurora", "--theme flag did not apply");
    assert.equal(flagged.mode, "dark", "--mode flag did not apply");
    await app.close();
    app = null;

    app = await launchApp({ vaultDir: vaultCopy, userDataDir });
    const afterFlag = await sampleStyleSignature(app.page);
    assert.equal(afterFlag.theme, "bauhaus", "--theme flag overwrote saved theme");
    assert.equal(afterFlag.mode, "light", "--mode flag overwrote saved mode");
    await app.close();
    app = null;
    results.push("PASS launch-flags-not-saved");

    for (const line of results) console.log(line);
    console.log(`\nALL ${results.length} CDP CHECKS PASSED`);
  } finally {
    if (app) await app.close();
    try {
      rmSync(work, { recursive: true, force: true });
    } catch {
      // WebView2 file handles may linger briefly on Windows
    }
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
