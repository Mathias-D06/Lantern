---
status: reviewing
---
# Phase 4 — Graph builder

`tools/build_graph.py` turns the wiki into `vault/graph/graph.json` for the Phase 5 viewer, and the page parsing it shares with lint gets the fixes the pre-Phase-4 audit found. Grill decisions are numbered K1–K8 and logged in `docs/decisions.md`; the audit's "Fold into Phase 4" list is in `docs/audits/2026-12-pre-phase-4.md`.

## Scope

- One shared page parser for `tools/lint_wiki.py` and `tools/build_graph.py` (audit B01, B04).
- `tools/build_graph.py`: nodes, links, link counts, groups and clusters, written as canonical JSON.
- New lint checks: safe `group:` labels, raw HTML, unsafe link schemes, reserved slugs (audit S05/F01, B14), and slug-form link resolution (K7).
- The hook refuses a wiki commit whose `graph.json` is out of date; Ingest and Edit build the graph.
- Tests on synthetic pages, and the Phase 3b end-to-end run with the graph build added.
- Out of scope: the viewer (Phase 5), graph layout or positions, page text in the graph, raw-file nodes, and any real material.

## Ideas from graphify (credited)

Three ideas come from graphify (`Graphify-Labs/graphify`, Apache-2.0); no code is copied, and graphify is never installed or run on this repo (audit, graphify verdict):

- vault-wide `[[link]]` resolution with a fixed tie-break (K7);
- canonical, sorted JSON with deterministic cluster numbering (K3, K5);
- clusters named after their best-linked page (K3).

`tools/build_graph.py`'s docstring carries the same credit.

## Shared page parser (B01, B04)

`tools/lint_wiki.py` gains the functions both tools use; `build_graph.py` imports them, so lint and the graph can never read a page differently.

- `read_page(path)`: decodes `utf-8-sig` (a BOM no longer hides frontmatter) and normalises `\r\n`. A file that isn't valid UTF-8 is a lint error (`layout: not valid UTF-8`), not a crash; the graph build refuses to run while lint has errors anyway.
- `strip_code(body)`: removes fenced blocks line by line, following CommonMark. A fence opens on a line indented 0–3 spaces that starts with three or more backticks or tildes; a backtick fence's info string may not contain a backtick, so ```` ```foo``` ```` at the start of a line is inline code, not a fence. It closes on a line indented 0–3 spaces holding only the same character, at least as long, plus trailing spaces. An unclosed fence runs to the end of the page. Then inline code, within one paragraph: a run of N backticks closes only at the next run of exactly N before a blank line; an unmatched run is plain text. This replaces today's `CODE` regex, which a ``` inside inline code could fool.
- `resolve(target, slugs)` (K7): `[[x#heading|shown]]` is reduced to `x`; then the exact slug, then `slugify(x)`. Returns `(slug, exact)` or `None`. Every wikilink use in lint goes through it: page links, `index.md` coverage, `## Fed into` and orphans, so a slug-form link never counts as a different page.
- `page_title(body, slug)`: the text of the first `# ` heading outside fenced blocks (inline code in it kept as written), else the slug.

## Lint changes (K7, K8)

New **errors**:
- `group:` that isn't lowercase kebab-case.
- A raw HTML tag outside code, in any page: `</?name …>` or `<name …/>`, across lines too. Autolinks like `<https://…>` and `<a@b.com>` are allowed. Prose that looks like a tag (`a<b and c>d`) is flagged as well: write `&lt;` or put it in code.
- A link target whose scheme is anything but `http`, `https` or `mailto` (`javascript:`, `data:`, `file:`, `vbscript:` …), in inline links (with or without `<…>` around the target), reference definitions (`[r]: …`) and autolinks. Schemes are matched case-insensitively, after decoding entities and removing whitespace; a target counts as having a scheme only when `^[A-Za-z][A-Za-z0-9+.-]*:` comes before any `/`, `?` or `#`, so `page.md#sec:1` is a relative link. Footnote definitions keep their own rule: relative paths into `raw/`.
- A slug that is a Windows device name (`con prn aux nul com1`–`com9` `lpt1`–`lpt9`, case-insensitive) or `guide`.

New **warning**: a `[[link]]` that resolves only by its slug form names the exact slug to write. A link neither step resolves stays an error.

## Graph (K1–K5)

`python tools/build_graph.py [--vault DIR] [--check]` reads `vault/wiki/` and writes `vault/graph/graph.json`. It refuses to run, and writes nothing, while lint reports errors, so a graph is only ever built from a valid wiki. `--check` builds in memory and exits 1 if the file differs or is missing.

- **Nodes (K1):** every typed page (topic, project, person, decision, source-summary). `index`, `log` and `overview` are left out. Raw files are not nodes; each node lists its `sources:`.
- **Links (K2):** wikilinks only, resolved as K7. One directed link per (source, target) pair; `weight` counts the links. Self-links and links to the special pages are dropped. Each node has `links_in` and `links_out` (distinct pages, not weights).
- **Clusters (K3, changed after the plan review):** deterministic greedy modularity, in the style of Clauset, Newman and Moore. Links become undirected edges whose weight is the sum of both directions (`w_ab + w_ba`); only node-to-node links count, so links from `index`, `log` and `overview` are never edges. Every page starts as its own cluster. Each step merges the two connected clusters whose merge raises modularity most, ties going to the pair whose smallest member slugs sort first; it stops when no merge raises modularity. Clusters are numbered from 0 by size (largest first), then by name; each is named after its member with the most `links_in`, ties by slug. An unlinked page is a cluster of one. (The grilled label propagation merged two 5-page cliques joined by one link into one cluster, because ties went to the smaller label; greedy modularity keeps them apart. Prototype checked 2026-12-12.)
  - shortcut: each step rescans every edge, about O(pages × links); fine for a few thousand pages, a heap of merge gains if builds get slow.
- **Groups:** each `group:` label with its node count, sorted by name.
- **Format (K5):**

  ```json
  {
    "version": 1,
    "nodes": [{"id": "naps", "title": "Naps", "type": "topic", "group": "health",
               "cluster": 0, "links_in": 3, "links_out": 2,
               "sources": ["raw/notes/sleep.md"], "updated": "2026-12-12"}],
    "links": [{"source": "naps", "target": "sleep-habits", "weight": 1}],
    "clusters": [{"id": 0, "name": "sleep-habits", "size": 5}],
    "groups": [{"name": "health", "size": 5}]
  }
  ```

  Nodes are sorted by `id` and links by `(source, target)`, with sorted keys, 2-space indent, UTF-8 (not ASCII-escaped), LF line endings and a trailing newline. No build time or commit hash: the same wiki gives the same bytes. No page body goes in.
- Titles and labels are plain text in the JSON. Phase 5 must still render no raw HTML, escape every label and tooltip, and set a strict CSP (audit S05); the lint checks above make that a second line of defence, not the only one.

## Workflow and hook (K4)

- `vault/GUIDE.md`: Ingest gains a step after lint, `python tools/build_graph.py`, and step 7 stages `vault/graph/graph.json` with the wiki files. Edit does the same. The `vault/graph/` line in Vault changes from "reserved for the viewer" to "built by `tools/build_graph.py`; never edited by hand".
- `tools/hooks/pre-commit`: a commit that stages anything under `vault/wiki/` or `vault/graph/` runs lint, then `build_graph.py --check`. It is refused if `graph.json` is out of date, untracked, or has unstaged changes, so editing or deleting only `graph.json` can't slip past.
- `.gitattributes`: `vault/graph/graph.json text eol=lf`, so a Windows checkout with `core.autocrlf` doesn't turn a good graph into a failed `--check`.
- `README.md`: one line under "Building the wiki", and `graph/` in the folder tree.

## Files

- New: `tools/build_graph.py`, `tools/tests/test_build_graph.py`.
- Changed: `tools/lint_wiki.py`, `tools/tests/test_lint_wiki.py`, `tools/hooks/pre-commit`, `tools/tests/test_hook.py` (copies `build_graph.py` into its throwaway repo), `tools/tests/e2e.py`, `.gitattributes`, `vault/GUIDE.md`, `README.md`.
- `docs/plans/phase-5.md`: its roadmap entry carries audit S05's requirements for the viewer (render no raw HTML, escape every label and tooltip, strict Tauri CSP), so Phase 5 plans them.

## Tests

- **Parser:** ``` inside inline code no longer hides a broken link or footnote after it; ```` ```foo``` ```` at the start of a line is inline code; `~~~`, four-backtick and indented (1–3 spaces) fences; an unclosed fence; backticks across a blank line don't pair; a `# ` line inside a fence isn't the title; links and HTML inside code ignored; a BOM page parses; an invalid UTF-8 page is a lint error, not a traceback.
- **Lint:** each new error, with a passing control for each, including the bypasses (`[r]: javascript:…`, `<javascript:…>`, `JaVaScRiPt:`, `java&#115;cript:`, a tag split over lines) and the allowed cases (`<a@b.com>`, `page.md#sec:1`); a slug-form link counts for the index, `## Fed into` and orphans; the slug-form warning; the existing 121 tests pass unchanged.
- **Graph**, on a synthetic wiki written by the test (about 12 pages in two link-dense neighbourhoods with one bridge, an unlinked page, a self-link, links to `index`, a repeated link and a slug-form link):
  - node and link sets, weights, `links_in`/`links_out`;
  - two clusters found, numbered and named as K3, the unlinked page in its own; two 5-page cliques joined by one link stay two clusters;
  - building twice gives identical bytes; building from pages written in a different order gives identical bytes;
  - `--check` passes on a fresh file, fails on an edited or missing one;
  - refuses to build, and writes nothing, while lint has errors.
- **Hook:** a wiki commit with a stale, untracked or unstaged `graph.json` is refused; a commit that edits or deletes only `graph.json` is refused; with a fresh one it passes.
- **End to end:** `tools/tests/e2e.py` builds the graph after ingest; `check` confirms `--check` passes and every typed page is a node.

## Neon (K6)

Neon builds nothing in this phase. It reviews this plan (step 4) and the full diff (step 8) as isolated hand-offs, from snapshots without the `Delegate: no` folders; a code review works from the snapshot's `base.diff` and synthetic test pages only.

## Done means

- All tests pass with none skipped, the existing 121 included.
- The end-to-end run on fake data passes with the graph build and `--check`, in a throwaway clone.
- `graph.json` from the end-to-end wiki is byte-identical across two builds.
- Both Neon reviews are resolved and logged in `docs/decisions.md`.
- `vault/GUIDE.md`, `README.md` and this record (`status: done`) are updated; `vault/` holds no synthetic file.

## Roadmap entry

- [ ] **Phase 4 — Graph builder** · `todo`
  `tools/build_graph.py` writes `vault/graph/graph.json` with nodes, groups, link counts and clusters.
