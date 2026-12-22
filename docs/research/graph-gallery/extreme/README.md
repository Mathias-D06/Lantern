# Lantern festival, rebuilt (Phase 10, look check)

Invented fixture pages only. Pictures come from `node tests/graph-look.mjs` in headless Edge, 1920 × 1080, Extreme
unless it says otherwise, on a fixed seed and clock. The version before is in [`../app/`](../app/).

| | Dark | Light (golden hour) |
|---|---|---|
| 3 pages | [dark](lantern-dark-3.jpg) | [light](lantern-light-3.jpg) |
| 15 pages | [dark](lantern-dark-15.jpg) | [light](lantern-light-15.jpg) |
| 1,500 pages | [dark](lantern-dark-1500.jpg) | [light](lantern-light-1500.jpg) |
| A page opened, of 15 | [dark](lantern-dark-close.jpg) | [light](lantern-light-close.jpg) |
| A page opened, of 1,500 | [dark](lantern-dark-1500-close.jpg) | [light](lantern-light-1500-close.jpg) |

- [Looking up into the mouth](lantern-dark-mouth.jpg): flame, fuel, cross wires and hoop.
- [Grab and throw](lantern-throw.jpg): held at the left, then 0.15, 0.45, 1.05, 2.25 and 4.75 s after letting go.
- [Low, Medium, High, Ultra, Extreme side by side](lantern-presets.jpg): from the left; from the top: dark, dark close, light, light close.

## Look round 1: what looked fake, and what changed
- Golden hour was a flat pink haze → banks of cloud lit from the sun's side, blue higher up, far less haze, a smaller sun.
- Water repeated like tiles → each size of wave turned its own way, with gusts and calm patches.
- Paper creases looked like marble, and the flame spot was pink → softer, longer creases, fibres, a yellower flame.
- Cords stood up in arcs → each started with uneven spacing, which kicked it on the first step. They now start at rest; tested.
- Cords looked like hair and were blurred like the hills → half as thick, twisted, and in focus with their lanterns.
- Names of hidden pages covered the ones in front → a page behind another isn't named.

## Look round 2
- By day the sunlit side looked like plastic → lower exposure, paler dye, and seams and creases that show in sunlight too.
- Green and pink were 16 to 27° off the legend's hue → all within 12°, measured at 1,500 pages in dark and light.
- A lone page was cut off at the top, and an opened page was often behind another → more room, and the camera picks a clear side.

- Extreme had no light shafts, though the plan lists them → added for the golden hour. The first try hid everything in haze; now
  they stay near the sun.

**Left out:** ambient occlusion (High and up in the plan). Lanterns hang free and light themselves, so there is nothing here for it to
darken. It isn't built yet, and comes with the first style that needs it.

**Still not perfect:** paper fibres are faint in close-ups; the lake is nearly black away from the lanterns; mist hardly shows
at night; after a hard throw a group can drift out of the picture for a few seconds; in stills, Medium to Extreme look close to each other.

## Speed on the laptop (Radeon 880M), packaged app
Median GPU ms a frame. The frame gap agreed wherever the GPU was the limit (the screen itself allows 11.1 ms).
Data: [`../bench/lantern-laptop.json`](../bench/lantern-laptop.json). The canvas size was set by emulation, not by a real fullscreen window.

| Pages, window | Low | Medium | High | Ultra | Extreme |
|---|---|---|---|---|---|
| 15, 2944 × 1840 | 1.8 | 6.1 | 6.4 | 12.3 | 16.4 |
| 1,500, 2944 × 1840 | 2.8 | 8.3 | 8.8 | 16.3 | 21.2 |
| 15, 1920 × 1080 | 1.8 | 4.5 | 4.2 | 5.0 | 6.6 |
| 1,500, 1920 × 1080 | 3.4 | 6.2 | 5.6 | 6.8 | 10.6 |

Dark mode above. Extreme in light mode, with the shafts: 23.8 (15 pages) and 29.7 (1,500) at 2944 × 1840; 7.9 and 11.5 at 1920 × 1080.

Targets on the laptop: 16.7 (Low to High), 33.3 (Ultra; Extreme up to 150 pages). All met. The desktop isn't measured yet.
Low to High draw on a smaller canvas at this window size, as the presets say.
