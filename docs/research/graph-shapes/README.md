# A brain, and real constellations (Phase 11)

Invented pages only. See it yourself: `lantern.exe --demo 1500` (or `--demo 1500,120` for 120 clusters), then `Graph`.

## Before and after
Phase 10 on the left, now on the right, the same 1,500 fixture pages at Extreme, dark and light. The bottom row is a page up close, both now.

![Neural](before-after-neural.jpg)
![Constellation](before-after-constellation.jpg)

The timeline in the packaged app, from the first pages to the last:
![Timeline](timeline.jpg)

## Beside a real star chart
![Seven figures, north up and east to the left](figures-north-up.png)

Compared by eye on 2026-12-23 with the charts of the IAU and Sky & Telescope (CC BY 3.0, linked and not copied):
[Orion](https://commons.wikimedia.org/wiki/File:Orion_IAU.svg), [Ursa Major](https://commons.wikimedia.org/wiki/File:Ursa_Major_IAU.svg),
[Cassiopeia](https://commons.wikimedia.org/wiki/File:Cassiopeia_IAU.svg), [Scorpius](https://commons.wikimedia.org/wiki/File:Scorpius_IAU.svg),
[Leo](https://commons.wikimedia.org/wiki/File:Leo_IAU.svg), [Cygnus](https://commons.wikimedia.org/wiki/File:Cygnus_IAU.svg),
[Crux](https://commons.wikimedia.org/wiki/File:Crux_IAU.svg). Shape and orientation match in all seven and none is mirrored. One line differs:
Leo's belly ends at Regulus, where the IAU's ends at the star above it. d3-celestial, where the figures come from, draws it that way.

## Speed on the laptop
Median GPU ms a frame, 1,500 pages, 2944 x 1840 at Extreme, Radeon 880M, headless Edge. "Near" is what the brief asked to stay close to.

| | Low | Medium | High | Ultra | Extreme |
|---|---|---|---|---|---|
| Neural, dark | 3.9 | 11.0 | 12.1 | 18.8 | 27.2 |
| Neural, light | 3.8 | | 11.7 | | 26.6 |
| Near | 2.7 | 8.8 | 10.9 | 16.6 | 22.6 |
| Constellation, dark | 1.7 | 6.0 | 6.6 | 11.3 | 14.9 |
| Constellation, light | 2.0 | | 8.6 | | 23.3 |
| Near | 1.6 | 5.1 | 5.9 | 10.9 | 13.7 |
| Phase 10's limit | 16.7 | 16.7 | 16.7 | 33.3 | 33.3 |

In the packaged app at High every style keeps the screen's 90 Hz (11.1 ms between frames).

## Pages that change cluster
`build_graph.py` clusters the whole wiki again each time, so one new page can move others to another cluster. Pages were added one at a time, 130 times:

| Pages from | Additions that moved pages between clusters | Constellations changed without growing |
|---|---|---|
| `graph-small`, 20 to 150 | 3 | 2 |
| the oldest of `graph-medium`, 150 to 280, few links | 16 | 72, about six at each |

So a new page alone changes nothing else, but a re-clustering can swap several constellations and move much of the brain at once.

## Earlier pictures
Trials: [brain](trial-brain.png), [sky](trial-sky.png). Shape check: [brain](check-brain.png), [its sides](check-brain-sides.png), [the threshold](check-threshold.png), [sky](check-sky.png).
