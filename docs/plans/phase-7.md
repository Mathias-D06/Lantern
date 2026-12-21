---
status: reviewing
---
# Phase 7 — UI redesign: theme system and five switchable styles

Approved by the user on 2026-12-20 (plan mode), with two answers: add a "Linked from" section, and fix the graph idle CPU. The before screenshots are in `docs/ui-redesign/before/`.

## Context
You asked for a showcase redesign of the Lantern viewer (Tauri v2 + React 19 + TS, one `app/src/styles.css`
with CSS custom properties from `app/DESIGN.md`). Five styles become live-switchable themes so you can compare
them in the running app, then pick one to polish. All roadmap phases are done, so per AGENTS.md this starts as a
new record, `docs/plans/phase-7.md`. Every screenshot uses the fake vault `app/fixtures/vault/` (already exists,
plus one new long fake page), never `vault/`.

## What I found (before set)
9 "before" screenshots taken in test mode on a copy of the fake vault (scratchpad `before/`; they move to
`docs/ui-redesign/before/` in the first commit): dashboard, page, PDF source, search, empty search, graph,
graph + summaries, vault error, no vault.

Measured: startup (launch → dashboard rendered) **762 ms**; idle CPU **0.45 %** of one core on the dashboard,
**42 %** on the graph view (3D render loop never pauses).

UX problems:
1. **Hierarchy**: dashboard content stops at ~1090 px and leaves the right third empty; Today items put
   type/date at the far right, far from the title; every card has the same weight, so Today doesn't lead.
2. **Reading comfort**: wikilinks show slugs (`chimney-glass`), not titles, and run together in one line;
   footnotes are small and low contrast; no backlinks; the page panel is a fixed narrow column.
3. **Contrast/consistency**: scrollbars are the light system default inside a dark UI (no `color-scheme`);
   Groups reuse cluster colours (garden is orange like brass-lantern); toggles "on" look the same as the
   active nav tab.
4. **Feedback states**: graph nodes have no labels or legend and the open page isn't highlighted in the graph;
   search results are titles only (no type or match snippet); no loading skeleton (blank flash).
5. **Error/empty states**: error card shows the raw JS message (`Unexpected token 'o'…`) in red mono, with a
   second Reload button duplicating the top bar; Dashboard tab stays highlighted when no vault is loaded.

Lantern has no settings screen and no note editor (it's a read-only viewer); "editor" items in your prompt map
to the page reader.

## Decisions (your answers + defaults)
- Add a **"Linked from"** section to each page (from graph links already loaded). Yes, per your answer.
- **Fix graph idle CPU**: pause the render loop when the layout settles and resume on pointer/zoom. Yes, per your answer. Separate commit.
- **Classic** = today's look ported to tokens. Stays the default theme and the baseline.
- First style built end to end: **Glassmorphism**. It's the hardest (blur, reduce transparency, contrast), so it
  proves the system.
- Title bar: keep the native Windows title bar and sync it light/dark with the theme mode
  (`getCurrentWindow().setTheme`). Custom frameless title bar and Mica/Acrylic are out: frameless needs extra
  window permissions, snap-layout handling and drag regions; Mica needs a transparent window, and DWM effects
  can't be checked in background screenshots.

## Theme system (commit 1 after the phase record)
- `app/src/themes/tokens.css`: the token contract + Classic values. Semantic names only:
  `--surface, --surface-raised, --surface-sunken, --on-surface, --muted, --accent, --on-accent, --border,
  --border-control, --focus-ring, --mark, --danger, --graph-bg, --graph-link, --palette-0..7, --group-0..7`;
  `--font-ui, --font-read, --font-mono`, type scale `--text-xs..3xl`, `--leading-read`, `--measure`;
  `--space-1..8`; `--radius-sm/md/lg/pill`; `--shadow-1/2/inset`; `--blur`, `--glass-alpha`;
  `--dur-fast/med/slow`, `--ease-standard/emphasized/spring`.
- `app/src/themes/<name>.css`: one file per theme: token values under `[data-theme=x][data-mode=light|dark]`
  plus that style's own painting (backdrop-filter, dual shadows, geometry, aurora layer), scoped to the theme.
- `app/src/styles.css` is rewritten to read tokens only (no hex/rgb literals). `GraphView.tsx` palette moves to
  `--palette-*` and is read with `getComputedStyle` (as `--bg` already is); a theme change re-applies colours to
  the existing graph (`backgroundColor`, `nodeColor`, `linkColor`) without remounting it.
- `app/src/theme.ts`: `THEMES` list, `loadAppearance()/saveAppearance()` (localStorage `lantern.appearance`;
  `lantern.test.appearance` in test mode so test runs never change your real preference), `applyAppearance()`
  sets `data-theme`, `data-mode`, `data-transparency`, `data-motion` on `<html>` and fires a `themechange` event.
  Applied in `main.tsx` before the first render (no flash).
- System hooks: `color-scheme` per mode (fixes scrollbars); `prefers-reduced-motion` → `data-motion=reduce` by
  default; `prefers-contrast: more` → solid fills + stronger borders; reduce-transparency swaps every
  `backdrop-filter` surface for its solid token. `@supports not (backdrop-filter)` → solid fallback.
- **Settings dialog**: an "Appearance" button (gear icon + `aria-label`) in the top bar opens a modal `<dialog>`
  (focus trapped, Esc closes, focus returns to the button): theme radio group with a small swatch preview per
  theme, Mode (System / Light / Dark), toggles "Reduce transparency" and "Reduce motion". Changes apply live;
  saved on change.
- **Launch flags**: `--theme <name>` and `--mode <light|dark>` in `parse_args` (`src-tauri/src/lib.rs`),
  returned through the existing `vault_path` command's `VaultInfo` (no new command); they apply for that run
  and are never saved. Capability adds only `core:window:allow-set-theme`.
- Fonts bundled with `@fontsource-variable/*` (OFL, latin subset only, served from `'self'`, so CSP stays as is).

## The six themes
| Theme | Palette / modes | Fonts (UI · reading · mono) | Components | Motion |
|---|---|---|---|---|
| **Classic** | today's slate palette, dark + light | Segoe UI Variable · same · Cascadia Mono (system) | as now | 150 ms fades |
| **Glassmorphism** | static soft colour fields (brass amber, teal, slate; not purple-blue) behind frosted panels; dark + light | Manrope · Literata · JetBrains Mono | top bar, side panels, cards, dialog = `blur(18px)` + 1px light border + inner highlight; list rows and inputs solid-tinted (blur only on ≤5 large static surfaces); text sits on ≥80 % opaque fills so contrast holds over any backdrop | 180 ms ease, panel fade-in |
| **Neumorphism** | one base (`#E4E9F0` light / `#262B33` dark), single brass accent | Nunito · Source Serif 4 · JetBrains Mono | raised = paired light/dark shadows, pressed/active/inputs = inset; **contrast boost**: 1px border at ≥3:1 on every control, focus = 2px solid accent ring with offset, text never lighter than 7:1 | 150 ms press (shadow → inset) |
| **Bauhaus** | paper `#F2EDE4` + ink `#121212`, red `#C8281E`, blue `#1F3FAA`, yellow `#F0B90B`; light + dark (ink ground) | Jost (Futura-like) · Jost · Space Mono | 0 radius blocks, pill buttons, 2px ink borders, hard 4px offset shadow; asymmetric dashboard grid (Today spans 2/3, colour bar on the left of each card); circle/square/bar markers for type and cluster; yellow is never used for text | instant hover, 80 ms mechanical press (translate 2px) |
| **Material 3 Expressive** | tonal roles from a **lantern-amber seed** (not the default violet), computed in OKLCH at M3 tones; dark + light | Roboto Flex · Roboto Serif · JetBrains Mono | surface-container tiers instead of shadows, pill buttons/chips, state layers (8 % hover, 12 % pressed), large-radius cards (28) vs. small chips (8) for shape contrast, segmented nav | spring `cubic-bezier(.2,0,0,1)` + overshoot on press/dialog |
| **Aurora** | dark only (light falls back to dark, noted in the dialog): near-black blue ground, 3 slow colour blobs (teal, amber, rose) + glow on accent and focus | Bricolage Grotesque · Newsreader · JetBrains Mono | translucent surfaces, glowing 1px borders, glow focus ring; reading panel nearly opaque for long text | blobs drift on a 24 s loop, transform-only, paused when the window is hidden or motion is reduced |

Every theme designs hover, pressed, focus-visible, disabled, loading (skeleton), error and empty states for
buttons, inputs, cards, lists, search listbox, toggles, scrollbars, graph tooltip, the dialog and the page
reader. Same layout logic and controls in all themes; nothing moves to a harder place.

Small cross-theme fixes (in the theme-system commit, behind tokens): wikilinks show the page title (slug as
fallback); "See also" links get spacing; search rows show type + first matching line; error card shows a plain
sentence and puts the technical detail in a collapsed `<details>`, with the duplicate Reload removed; nav
tabs aren't shown as selected when no vault is loaded; groups get their own `--group-*` colours; graph gets a
cluster legend and highlights the open page's node.

## Hard parts and how I'll handle them
1. **Blur cost**: blur only over the static backdrop layer, never over the WebGL canvas (the graph sits beside
   the panels, not under them); ≤5 blurred surfaces; solid fallback via `@supports` and reduce-transparency.
2. **Neumorphism / glass contrast**: a Vitest contrast test computes WCAG ratios from each theme's token file
   (text/surface ≥4.5, muted ≥4.5, controls/borders/focus ≥3); glass is checked against its solid fallback
   and its worst-case backdrop colour.
3. **Aurora animation**: 3 blurred gradient layers on their own compositor layer, `transform`-only keyframes,
   paused on `visibilitychange` and reduced motion.
4. **Graph theming without remount**: listen for `themechange`, re-read tokens, call the graph's setters.
5. **Budget**: startup ≤ +100 ms over 762 ms; dashboard idle ≤ +2 % of one core in every theme; graph idle
   after the pause fix ≈ dashboard level. Measured per theme with `measure.mjs`/`cpu.mjs` (CDP + process-tree
   CPU), results in the gallery README.

## Steps and commits (branch `ui-redesign`)
1. Phase record `docs/plans/phase-7.md`, before screenshots, long fake page added via
   `tools/tests/make_app_fixture.py` (headings, lists, table, quote, code, footnotes; lint-clean, graph rebuilt).
   Commit.
2. Graph idle fix (`onEngineStop` → `pauseAnimation`, resume on interaction) + test. Commit.
3. Theme system + Classic + settings dialog + flags + backlinks + cross-theme fixes + tests. Commit.
4. Glassmorphism end to end → screenshots of every main screen → **stop and show you**. Commit.
5. After your "go": Neumorphism, Bauhaus, Material 3 Expressive, Aurora, one commit each.
6. Gallery `docs/ui-redesign/`: before + each theme × mode × 4 main screens (dashboard, page + source, search,
   graph), images downscaled to 1400 px wide (~40 images, roughly 6–8 MB in git), `README.md` comparison +
   recommendation + measurements. Update LOG.md, AGENTS.md Now, `check --fix`. Commit. Never push.

Rough time: theme system ~2–3 h, each style ~45–60 min, gallery + click-through ~1 h.

Neon: not used for token files: the token values are the design work, so I'll write them myself. If you want
a second opinion, an isolated Neon code review of the theme system at the end (snapshot excludes `vault/`).

## Installs (approved with the plan)
- `@fontsource-variable/` manrope, literata, nunito, source-serif-4, jost, roboto-flex, roboto-serif,
  bricolage-grotesque, newsreader, jetbrains-mono + `@fontsource/space-mono`: ~1–4 MB each on disk; only
  latin woff2 bundled (~40–150 KB per font, ~1 MB total in the app).
- `playwright-core` (devDependency, ~8 MB, **no browser download**): connects over CDP to the real WebView2 app.

## UI testing (Cua Driver)
**Automated first**
- Vitest: `theme.ts` (apply sets attributes, persists, restores, bad stored value → Classic, flag override not
  saved, test-mode key separate); settings dialog (live switch, Esc closes, focus returns); backlinks; graph
  re-colour on `themechange`; **hex scan** of `app/src/**/*.{css,ts,tsx}` outside `src/themes/` → fails on any
  hex/rgb/hsl literal; **contrast test** per theme × mode.
- Playwright (`connectOverCDP` to `lantern.exe --test-mode --vault <fixture copy>`): every theme × mode
  loads; switching in the dialog changes `data-theme` live; no element keeps Classic colours after a switch
  (computed colours compared to the Classic set); relaunch restores the last theme; `--theme` flag works.

**Cua click-throughs** (cua-ui-testing skill, background only, Lantern window only), saved to
`app/tests/ui-scenarios.md` (the repo's existing scenarios file) as scenarios 11–17:
11. Launch in test mode, screenshot each main screen in Classic.
12. Open Appearance, switch to each theme in turn, screenshot each main screen: whole UI changes, no leftover
    widgets, text readable.
13. Toggle Reduce transparency and Reduce motion in each theme: blur → solid, animations stop.
14. Hover (where the driver can), focus (Tab through) and press the main controls: visible states in every theme.
15. Resize to minimum (900×600) and large: no clipped text or overlapping panels.
16. Open the long fixture page, run a search, open graph + Linked from: long text comfortable in every theme.
17. Restart: last theme restored.
Results reported as a table (scenario, theme, pass/fail, what the screenshot showed, fix made); app closed after.

**Never press**: Change vault / Choose vault (opens a folder picker), Open original, external links, anything
that imports, deletes, sends or pushes, real API calls, microphone, Windows settings.

**Hand to you (foreground-only)**: title bar light/dark sync looks right on your screen; resize by dragging the
window edge; anything fullscreen. (No global hotkeys, overlay or Mica in Lantern.)

**Test hooks**: stable title "Lantern" ✓, `--test-mode` ✓ (no saved vault, no external opens), logging to
`lantern.log` ✓, aria-labels on all controls ✓ (new controls get them too); add `--theme` / `--mode`.

## Not possible / not planned in this stack
- Real Mica/Acrylic window backdrop and a custom-drawn title bar (reasons above).
- Styling native OS dialogs (the folder picker) and native `title` tooltips.
- Aurora light mode (the style is defined by its dark base).

## Verification
`npm test` (Vitest incl. hex scan + contrast), `npx tsc --noEmit`, `cargo test`, Python suite,
`tools/waymark.py check`, release build, Playwright suite, Cua scenarios 11–17 on the fake vault, per-theme
startup/CPU measurements against the baseline above.
