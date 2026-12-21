# Graph-style prototypes (Phase 8)

Six graph styles and a baseline, behind one renderer-adapter interface (`src/common/types.ts`), on the fixture
graphs only. Plan: `docs/plans/phase-8.md`; research: `docs/research/graph-visuals.md`; results:
`docs/research/graph-gallery/`. Deleted in Phase 9 (F9).

```
npm install                 # once; ~195 MB, git-ignored
npm run dev                 # http://localhost:5173, ?style=&size=&quality=&mode=light&reduced
npm run build               # dist/lantern-graph-styles.html: one self-contained file (the bench)
node tests/smoke.mjs        # headless Edge checks; --shots <dir> saves screenshots
```

The 10,000-node fixture is git-ignored: `python tools/tests/make_graph_fixtures.py` makes it before a build.

- `src/main.ts`: data, input, search, view state, labels, the loop with idle sleep, `window.__proto` test hooks.
- `src/common/three-style.ts`: what every style shares (renderer, camera, composer and bloom, picking, fly-to).
- `src/styles/*.ts`: one module per style; `src/styles.ts` registers them.
- `src/bench.ts`, `src/record.ts`: the benchmark and the 8-second recorder.
