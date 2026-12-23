# Lantern app: design

Chosen with the `ui-ux-pro-max` skill (style "Minimalism & Swiss": clean, grid-based, high contrast, functional). Its landing-page pattern is ignored: this is a tool screen. Every colour pair below was checked: text is at least 4.5:1, graph colours at least 3:1.

## Colour tokens

CSS variables on `:root`, dark by default, light under `@media (prefers-color-scheme: light)`. Components use the variables, never raw hex.

| Token | Dark | Light | Use |
|---|---|---|---|
| `--bg` | `#0F172A` | `#F8FAFC` | window background, graph background |
| `--card` | `#1E293B` | `#FFFFFF` | panels, list rows, inputs |
| `--fg` | `#E2E8F0` | `#1E293B` | body text (14.5:1 / 14.0:1) |
| `--muted` | `#94A3B8` | `#475569` | secondary text, labels (5.7:1 on card / 7.6:1) |
| `--accent` | `#60A5FA` | `#2563EB` | links, focus ring, the selected view (5.8:1 / 5.2:1) |
| `--border` | `#334155` | `#E2E8F0` | dividers, input borders |
| `--mark` | `#3B3415` | `#FEF3C7` | background of the cited page or line in the source view (text on it 10:1 / 13:1) |
| `--danger` | `#F87171` | `#B91C1C` | errors, "broken link" text |

Cluster colours (Okabe–Ito, colour-blind safe), by cluster id, repeating after 8: `#E69F00 #56B4E9 #009E73 #F0E442 #0072B2 #D55E00 #CC79A7 #999999`. Groups use the same list, by their sorted position. The colour is never the only cue: the panel and the "Pages" list name each page's cluster or group in text.

## Type

System fonts only (nothing is fetched): `font-family: "Segoe UI Variable", "Segoe UI", system-ui, sans-serif`; code `Cascadia Mono, Consolas, monospace`. Body 16px / line-height 1.55; small labels 13px, never smaller; page title 24px / 700; section headings 18px / 600. Page text is at most 72 characters wide.

## Layout

```text
┌ top bar: Lantern · [Dashboard] [Graph] · search box ··········· [Reload] [Change vault] ┐
├ main view (Dashboard, or Graph with the "Pages" list on its left, 260px) ─┬ page panel ─┤
│                                                                          │ 480px, opens │
│                                                                          │ when a page  │
│                                                                          │ is chosen    │
└──────────────────────────────────────────────────────────────────────────┴──────────────┘
```

- The page panel shows the page; a clicked footnote opens the source view below the page body in the same panel, with "Close source" and "Open original".
- Spacing scale: 4, 8, 12, 16, 24, 32px. Radius 6px. Borders 1px `--border`; no shadows except the search results list (one 0 4px 12px shadow).
- Minimum window 900×600; the panel can be closed, giving the main view the full width.

## Controls and states

- Buttons: text buttons with a visible label; the selected view's button is filled `--accent` with `--bg` text; others are outline (1px `--border`, `--fg` text). Hover: border turns `--accent`. Never fade a clickable control with opacity; a disabled control ("Open original" when the file is absent) uses `--muted` text, a dashed border, `aria-disabled="true"`, and a tooltip saying why.
- Focus: a 2px `--accent` outline with 2px offset on every focusable element; never removed.
- Hit targets at least 32px tall (desktop, mouse).
- Links: `--accent`, underlined. Wikilinks and citations are buttons styled as links, so they're keyboard-reachable.
- Motion: transitions 150–200ms on colour only; none at all under `prefers-reduced-motion: reduce`. The graph's moving parts and camera flights stop too ("Graph view" below).
- Empty and error states: "No vault chosen" with a "Choose vault" button; "Couldn't read the vault" with the error text and "Reload".

## Graph view (Phases 9 and 10)

- **Layers:** the canvas fills the main view; the toolbar sits above it and the timeline under it, and the legend, zoom buttons, notices and style panel lie over it on `--surface-solid`. Nothing over the canvas is blurred: a blur over WebGL is redone every frame.
- **Styles** draw with the theme's `--palette-N`, `--group-N` and `--graph-*` tokens, read through `src/graph/tokens.ts`. `--graph-bg` must be opaque in every theme. Galaxy and Black hole have no light version: in light mode they read the theme's dark set, and only the canvas stays dark.
- **Names on the map** are HTML text (13px; the open page 14px semibold on a solid ground), in the colours of the style on show.
- **One job, several ways:** every page on the map is also in the Pages list and the List table; every drag has buttons (zoom, previous and next day) and keys (listed on the map while it has keyboard focus).
- **Narrow windows:** under 1200px the Pages list steps aside while a page is open.
- **Presets:** Low, Medium, High, Ultra and Extreme show the same scene and allow the same actions; they change how finely it's drawn. What each one gets is in one table, `src/graph/features.ts`; a style reads the table and never asks for a preset by name.
- **Touching the map:** a press of 4px or less opens a page, a longer one grabs and throws it. Dragging empty space moves the camera. Reduce motion keeps the materials and light, and stops everything that moves.
- **Colour in a real scene:** the cluster's colour sits in something physical (paper, stain, dust, gas, a lighthouse, a star, ink), within 12 degrees of the legend's hue.
- **Adding a style:** one module in `src/graph/styles/` that extends `StageStyle` (`src/graph/stage.ts`), and one entry in `src/graph/registry.ts`.

## Accessible names (test hooks)

Window title "Lantern". `aria-label`s: `Dashboard`, `Graph`, `Search`, `Reload`, `Change vault`, `Show summaries`, `Colour by group`, `Pages`, `Close page`, `Close source`, `Open original`. In the graph view: `Map`, `List`, `Timeline`, `Graph style`, `Focus mode`, `Leave focus mode`, `Hide pages`, `Show pages`, `Zoom in`, `Zoom out`, `Reset view`, `Day`, `Previous day`, `Next day`, `Close timeline`, `Close graph style`, `Dismiss notice`. `.graph-canvas` carries `data-state` (`building`, `ready`, `empty`, `failed`), `data-style`, `data-quality`, `data-nodes` and `data-links`. Each "Pages" list row is a button named by the page title. Search results are a list (`role="listbox"`) of buttons named by the page title.
