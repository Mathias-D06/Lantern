# Decisions

## 2026-11-23 — Neon's review of the Phase 1 plan

Neon (Gemini 4 Neon via `agy`) reviewed [plan-phase1.md](plans/phase-1.md) in review-only mode. Each point, Claude's verdict and the reason:

| # | Neon's point | Verdict | Reason |
|---|---|---|---|
| R1 | Personal vault and app code in one repo mixes histories and could leak notes if the repo is ever shared | REJECT | You chose to commit the vault to this private repo; splitting now adds a second repo before any code exists. **You decided: keep it in this repo; Lantern is for your use only.** |
| R2 | Committing after each ingest can sweep in unrelated app or raw work | ACCEPT | Commits now stage only the paths the ingest touched, never `git add -A`. |
| R3 | `[[slug]]` can be ambiguous if a raw or output file shares the basename; spaces in raw names break footnote links | ACCEPT | Slugs must be unique across all of `vault/`; spaces in link targets are written as `%20`. |
| R4 | Deny rules on `vault/raw/**` can fail silently if the pattern is wrong | ACCEPT | The build tests the rule with a write attempt that must be refused. |
| M1 | No rule for telling a settling note from a third contradicting source, or what happens to settled claims | ACCEPT | A note settles only if it names the claim; the conflict entry is then removed and the resolution logged. |
| M2 | Paths, batch-ingest commits and `outputs/` handling are unspecified | ACCEPT | `sources:` paths are vault-relative with `/`; one commit per raw file; outputs are committed but not logged unless they change the wiki. |
| M3 | Lint has no concrete checklist | ACCEPT | Added seven checks to the plan so lint is testable. |
| M4 | `index.md` format unfixed; reading all of `log.md` won't scale | ACCEPT | Fixed the index line format; routine ingests read only recent log entries. |
| D1 | Put `vault/` in a separate private repo | REJECT | Same point as R1. **You decided: keep it in this repo.** |
| D2 | Prefix `source-summary` slugs with `src-` | ACCEPT | Stops summaries colliding with topic slugs and makes them easy to filter. |
| D3 | Make `index.md` the registry of `group` labels | ACCEPT | A `Groups:` line at the top of the index, checked by lint, avoids scanning every page. |
| Q1 | Do short correction notes still get a `source-summary`? | ACCEPT | Yes: every raw file gets one, which keeps un-ingested detection working. |
| Q2 | Who commits new raw files? | ACCEPT | The ingest commit includes the raw file being ingested if it isn't committed yet. |
| Q3 | Does Neon read `AGENTS.md` automatically? | ACCEPT | The neon skill's brief will tell Neon to read and follow `AGENTS.md`, which works whether or not it loads automatically. |

## 2026-11-23 — Where phase completion is recorded

- `vault/wiki/log.md` is wiki history only (`ingest` and `edit` entries). Phase completion is recorded in `docs/roadmap.md` as `done YYYY-MM-DD` and in the commit message `Complete Phase N: <name>`. Changes step 9 of the `lantern-next` skill, which originally added a `log.md` entry.

## 2026-11-23 — Phase 2 grill

All nine recommendations accepted. Full detail in [plans/phase-2.md](plans/phase-2.md).

| # | Decision |
|---|---|
| G1 | Files the importer writes, in a real run after you approve its dry run, count as your material. **Changes Phase 1's rule** that the AI never creates files in `raw/`: hand-written AI files stay forbidden, `tools/import_*.py` gets an exception in `AGENTS.md`. |
| G2 | Each file keeps your messages and Claude's replies in full, quoted attachment text and one-line tool calls; thinking, tool output and empty chats are dropped. |
| G3 | Files are `raw/claude/YYYY/MM/YYYY-MM-DD-<slug>-<id8>.md` with a YAML header recording conversation and message IDs and times; no separate state file. |
| G4 | Continued chats get a new file with only the new messages and a `continues:` link; earlier files are never touched. |
| G5 | Input is the zip, the folder or `conversations.json`; `--dry-run` writes nothing; a real run never commits; malformed input aborts before any write. |
| G6 | Likely secrets are replaced with `[REDACTED:<kind>]`; the dry run lists them masked. |
| G7 | An approved import is one commit of the reported files by explicit path, `import \| claude export YYYY-MM-DD (N files)`, with no `log.md` entry. |
| G8 | Eleven stdlib `unittest` tests on fake exports in temporary folders. |
| G9 | Claude builds everything; Neon only reviews. Only `conversations.json` is read. |

## 2026-11-23 — Neon's review of the Phase 2 plan

| # | Neon's point | Verdict | Reason |
|---|---|---|---|
| R1 | A continuation on the same day as its previous file hits the same path and blocks every later import | ACCEPT | Real bug: a taken path now gets `-2`, `-3`, …; nothing is overwritten. |
| R2 | Redaction misses titles, attachments and tool inputs; generic `token`/`secret` regexes hit prose; common key shapes missing; 4-character previews are useless | ACCEPT | Redaction covers all rendered text, the generic rule needs an assignment with an 8+ character value, five shapes added, and the dry run shows the redacted line. |
| R3 | `created_at >` drops same-second messages; hand-parsed YAML breaks on odd titles | ACCEPT | Real bug: new messages start after `last_message_id` (timestamp only as fallback); header values are JSON strings read with `json.loads`. |
| R4 | Empty `content` with real `text`, null `name`, other senders and unknown blocks are unhandled | ACCEPT | Each gets a defined fallback, so nothing is dropped silently. |
| M1 | A bare filename in `continues:` breaks across folders and the path rule | ACCEPT | `continues:` is now a vault-relative path. |
| M2 | `tool_use` input has no length or newline limit | ACCEPT | Compact one-line JSON, cut to 120 characters. |
| M3 | Staging hundreds of paths can exceed Windows' command-length limit | ACCEPT | The importer writes its paths to a file; the commit uses `git add --pathspec-from-file`. |
| M4 | The plan mentions a pre-commit hook that doesn't exist | REJECT | It exists: `tools/hooks/pre-commit`, installed via `core.hooksPath` (commit 526ed9b). The plan now names its path. |
| D1 | Suffix same-day continuations; vault-relative `continues:` | ACCEPT | Same as R1 and M1. |
| D2 | Wider but tighter secret scan with line context | ACCEPT | Same as R2. |
| D3 | ID tie-break; JSON-string header values | ACCEPT | Same as R3. |
| D4 | Fall back to `text`; placeholder for unknown blocks | ACCEPT | Same as R4. |
| Q1 | Add `--since` to skip old chats | REJECT | You review every import in the dry run, and a partial import would skip a chat's older messages permanently. **You decided: no `--since`.** |
| Q2 | Can a false-positive redaction be fixed after commit? | ACCEPT | No: the committed file is permanent. The plan now says the dry run is the checkpoint. |
| Q3 | Remove or implement the hook reference? | REJECT | Same as M4: the hook is implemented. |

Tests 12–14 were added for R1, R3 and the title round trip.

At Gate 1 you also confirmed that file dates and folders use UTC, not local time.

## 2026-11-23 — Neon's review of the Phase 2 code

Neon reviewed `git diff 8073d2b..HEAD`. Each accepted bug was reproduced by a new failing test before it was fixed.

| # | Neon's point | Verdict | Reason |
|---|---|---|---|
| 1 | The newest file is chosen by timestamp, then by path order, so same-second continuations or a renamed chat can re-import messages forever | ACCEPT | Real bug, reproduced by test 15: the newest file is now the end of the `continues:` chain. |
| 2 | Assignment redaction misses JSON-quoted keys; `Bearer\s+` can cross lines | ACCEPT | Real bug, reproduced by test 16: an optional quote is allowed after the key, and `Bearer` takes spaces or tabs only. |
| 3 | The report hides the kind and the marker when a secret sits past column 100; multi-line titles break the report | ACCEPT | Reproduced by test 17: the snippet starts just before the redaction, and whitespace is collapsed. The note that literal `[REDACTED:` text could be over-reported is rejected: that can only over-report, never hide a secret. |
| 4 | `--written` writes absolute paths, not the plan's vault paths | REJECT | Absolute paths worked end to end with `git add --pathspec-from-file` on Windows; the plan text now says absolute paths. |
| 5 | Unexpected shapes crash with a traceback; the conversation id is unsanitized in filenames; the zip/folder lookup is arbitrary | ACCEPT | Tests 20–21: shape errors stop the run naming the conversation (still before any write), `id8` keeps only letters and digits, and the shallowest `conversations.json` wins with `__MACOSX/` skipped. Coercing message ids to strings is rejected: the JSON header keeps their type, so comparisons already match. |
| T | Missing tests | ACCEPT | Tests 15–21 added. Nested zips are rejected: Claude exports aren't nested. |

## 2026-11-27 — Phase 3 grill

All eight recommendations accepted. Full detail in [plans/phase-3.md](plans/phase-3.md).

| # | Decision |
|---|---|
| H1 | The six mechanical lint checks live in a tested `tools/lint_wiki.py`; `/lint` runs it and does the conflict-settlement check by reading. |
| H2 | The pre-commit hook runs lint on commits that touch `vault/wiki/` and refuses errors; warnings (un-ingested raw files, orphans) never block. |
| H3 | Every `source-summary` ends with `## Fed into`, linking the pages it fed; summaries are exempt from the orphan check, and links from index, log and overview don't count as inbound. |
| H4 | In multi-speaker sources, the user's words are facts about the user and every other speaker, Claude included, is attributed. |
| H5 | `/ingest` takes a path, nothing (oldest un-ingested) or a count; one lint-checked commit per file; stops on the first failure; only the user can start it. |
| H6 | `/lint` reports errors, warnings and settleable conflicts, proposes fixes, and applies only approved fixes as one `edit` commit; Claude may run the report unprompted. |
| H7 | Tests: unittest for the lint script, hook cases in a throwaway clone, and an end-to-end ingest and lint in a throwaway clone. |
| H8 | Neon only reviews, plus one cross-check ingest that must pass lint. |

## 2026-11-27 — Neon's review of the Phase 3 plan

| # | Neon's point | Verdict | Reason |
|---|---|---|---|
| R1 | `src-<raw stem>` breaks on spaces, uppercase and duplicate stems across folders | ACCEPT | Real gap: summary names use the stem in slug form, falling back to the slugged path under `raw/` when taken. |
| R2 | `--uningested` sorts a `-2` continuation before its base file and trusts `mtime` | ACCEPT | Real bug: ties sort by path without extension, and dateless files use their first-commit date before `mtime`. |
| R3 | The hook can hit the Windows Store `python` alias, exits early when raw/ is untouched, and lints the working tree under partial staging | ACCEPT | The hook probes interpreters by running them, is restructured, and refuses wiki commits with unstaged or untracked wiki changes. |
| R4 | Provenance gaps: dangling or unreferenced footnotes, linkless definitions, empty `sources`, path traversal, other percent-encodings | ACCEPT | New `footnotes` check; targets are fully decoded and must resolve inside `raw/`; `sources` needs at least one entry. |
| M1 | `Groups: (none yet)` in the current index would fail lint | ACCEPT | Lint reads it as no groups. |
| M2 | Link checks on special pages, code spans, `#heading\|text`, wiki subfolders and case clashes | ACCEPT | All link forms and pages are checked, code is ignored, and a new `layout` check covers subfolders, non-`.md` files and uppercase names. |
| M3 | `/ingest` on a dirty wiki, and what happens when file *k* of a batch fails | ACCEPT | `/ingest` refuses a dirty wiki; on failure earlier files stay committed and file *k*'s changes wait for your fix-or-discard. |
| M4 | Parse `sources` with JSON, validate dates, handle CRLF, check `## Fed into` against the citing pages | ACCEPT | All four added to the checks and tests. |
| D1 | `## Fed into` links shouldn't clear the orphan warning | ACCEPT | With M4 making `## Fed into` list every citing page, H3's rule means no page can ever be an orphan. Neon's version warns on pages no other content page links to. **You approved this at Gate 1; it replaces H3's orphan rule.** |
| D2 | Close the staged-vs-working-tree gap | ACCEPT | Same as R3. |
| D3 | Order `--uningested` by continuation chain, drop `mtime` | ACCEPT | Same as R2; `mtime` stays only for uncommitted dateless files. |
| Q1 | How do summary names handle odd or duplicate raw names? | ACCEPT | Answered by R1. |
| Q2 | Refuse re-ingest by `sources:`, not by `src-` filename | ACCEPT | Matches AGENTS.md's definition of un-ingested. |
| Q3 | Can `/lint` propose fixes for warnings? | ACCEPT | It proposes links for orphans and suggests `/ingest` for un-ingested files; fixes still need your yes. |

## 2026-11-27 — Neon's review of the Phase 3 code

Neon reviewed `git diff 8237c64..HEAD`. Each accepted bug was reproduced by a new failing test before it was fixed.

| # | Neon's point | Verdict | Reason |
|---|---|---|---|
| 1 | `[^1]:` in prose is missed as a reference, so lint reports its definition as unused | ACCEPT | Real bug: references are found after definition lines are removed, with no `:` exclusion. |
| 2 | A duplicate footnote label silently hides the first definition | ACCEPT | Duplicate labels are now an error. |
| 3 | Absolute and backslash link targets pass `sources` | ACCEPT | Real bug: targets must be relative paths; a leading `/`, drive letter, backslash or URL scheme is an error. |
| 4 | `sources: ["raw/"]` crashes the summary-name check | ACCEPT | Real crash: odd paths now give a "name should be" error. |
| 5 | Frontmatter is scanned as markdown; footnote definitions should be stripped before link scanning | ACCEPT in part | Only the body is scanned now. Stripping definitions is rejected: link text in a definition only holds `[[` if a raw file is named that way, and it can be shortened. |
| 6 | Slug clashes are case-sensitive; dot-folders in `outputs/` aren't skipped | ACCEPT | Stems compare lowercased, and `outputs/` uses the same dot-folder filter as `raw/`. |
| 7 | An empty `## Fed into` at the very end of a file fails | ACCEPT | The heading may end the file. |
| 8 | The hook lets a wiki commit cite an untracked raw file; it doesn't check for Python 3.9+ | ACCEPT | Real provenance gap: the hook refuses wiki commits citing untracked raw files, and the Python probe checks the version. |
| 9a | Duplicate `sources:` entries pass | ACCEPT | Now a frontmatter error. |
| 9b | `--uningested` uses OS paths and sorts `-10` before `-2` | ACCEPT | POSIX paths in natural order. |
| 9c | `/lint` says "lint until 0 errors", which partial approval can't reach, and the hook blocks partial fixes | ACCEPT | The skill now says a fix commit must clear every error and asks how to handle what's left. |
| T | Missing tests, including automated hook tests | ACCEPT | Ten lint tests added, and `tools/tests/test_hook.py` replaces the manual clone checks with six automated cases. |

## 2026-11-27 — Phase 3b added before any real imports

- You added Phase 3b (full input support, tested on fake data only) between Phase 3 and Phase 4, before any real material is imported.
- **Changes Phase 1's decision** (round 1, Q1) that `raw/` holds text only and that PDFs, images and audio wait for a later phase: they are now in scope for 3b.
- **Changes the Phase 6 scope:** the Notion and Gemini importers move from Phase 6 into Phase 3b.

## 2026-12-07 — Phase 3b grill

All twelve recommendations accepted. Full detail in [plans/phase-3b.md](plans/phase-3b.md).

| # | Decision |
|---|---|
| J1 | Extraction targets this laptop (integrated Radeon 880M, Vulkan 1.4); the RX 9070 XT isn't attached. Paths to Whisper and its model are configuration, so a GPU change needs no code change. |
| J2 | PDFs and images stay in git; audio and video are git-ignored and recorded by SHA-256 in their extracted header; lint checks the hash; the hook refuses files over 50 MB; you back up audio and video yourself. |
| J3 | `vault/extracted/` mirrors `raw/`, is written only by `tools/extract.py`, is committed, and organises text by page, image or timestamped segment. |
| J4 | Citations use `#page=N` for PDFs and `#t=S` for audio and video, required and range-checked by lint. |
| J5 | Install FFmpeg, Tesseract, the official whisper.cpp CPU release and the `base` and `large-v3-turbo-q5_0` models; CPU transcription now, a Vulkan build as a measured follow-up. |
| J6 | Scanned PDF pages are rendered with Poppler and read by Tesseract, marked `(OCR)`. |
| J7 | A shared importer core and an extractor table; the Claude importer moves onto the core with its tests unchanged. |
| J8 | Notion: one snapshot file per page keyed by its ID, dated by export day, `previous:` on change; databases as tables; links rewritten; attachments copied; nested zips read. |
| J9 | Gemini: Takeout JSON only; one chat file per day; Gemini attributed like Claude; unknown shapes stop the run. |
| J10 | Video yields its spoken audio only; language auto-detected and kept untranslated; `large-v3-turbo-q5_0` for real files, `base` for tests. |
| J11 | Synthetic fixtures in `tests/fixtures/` made by a generator script with local tools; fuzzy word and timestamp checks; no skipped tests at done; the graph step moves to Phase 4's done criteria. |
| J12 | Claude builds the core, extractors for PDF and audio/video, fixtures, rules and the end-to-end run; Neon builds the Notion and Gemini importers and the image extractor; Claude reviews and commits. |

## 2026-12-07 — Neon's review of the Phase 3b plan

| # | Neon's point | Verdict | Reason |
|---|---|---|---|
| R1 | A silent recording can't get a valid `#t=` citation, so its required summary can't pass lint; exact-segment checks break when transcripts are regenerated | ACCEPT, **pending you** | `#t=S` must be inside the recording (error) but off-segment is only a warning. Summaries may cite media without a locator for whole-file claims. **That second part changes your Q4 answer, so it waits for you at Gate 1.** |
| R2 | Ingest's `git add` fails on git-ignored media; lint errors on media missing from another clone; the hook doesn't check that extracted files backing citations are committed | ACCEPT | Real gaps: ingest stages the extracted file instead, a missing ignored file is a warning, and the hook refuses citations whose extracted file is untracked. |
| R3 | Notion attachments: unsupported binaries become permanent raw files, duplicate across snapshots, risk slug clashes, and sit in memory | ACCEPT | Only supported types are imported, others listed as not imported; attachments are stored once by content hash under `files/<sha8>-name` and streamed. |
| R4 | OCR only on empty pages misses scans with headers or page numbers; Notion links can't be rewritten in `read()` | ACCEPT | OCR below 20 non-whitespace characters, page count from `pdfinfo`; links become `lantern:` placeholders the core resolves after naming. |
| M1 | `x.pdf` and `x.md` get the same summary name | ACCEPT | A third name form includes the extension. |
| M2 | Interface gaps: no per-page OCR flag, no `--written` for extraction, unspecified Gemini item ID, documents don't fit `Entry` | ACCEPT | `Section(locator, text, ocr)`, `extract.py --written`, `gemini-YYYY-MM-DD`, and a document is one entry. |
| M3 | Gemini: other languages, non-chat rows, same-second turns; Notion: `_all.csv` duplicates, unzipped folders | ACCEPT | Prompts found by structure, non-chat rows skipped and counted, position added to turn IDs, `_all.csv` preferred, folder input dated by modification time. |
| M4 | The 50 MB check should read staged blobs | ACCEPT | Uses `git cat-file -s :path`. |
| D1 | Range-check `#t`, warn off-segment, allow locator-free whole-file citations | ACCEPT, **pending you** | Same as R1. |
| D2 | Resolve Notion links in the core, stream attachments, keep external URLs | ACCEPT | Same as R3 and R4. |
| D3 | OCR threshold and `pdfinfo` | ACCEPT | Same as R4. |
| Q1 | Must Notion attachments be ingested individually? | ACCEPT | Supported ones are ordinary raw files and are ingested like any other; unsupported ones aren't imported. |
| Q2 | Escape hatch for a PDF over 50 MB | ACCEPT | `vault/raw/large/` is git-ignored and hash-recorded like audio. |
| Q3 | Keep external URLs in Notion pages? | ACCEPT | Yes; only links to unexported Notion pages lose their target. |

## 2026-12-08 — Gate 1 for Phase 3b

You approved the plan ("Approve, yes to both").

- **R1 and D1, second part: yes.** A `source-summary` may cite a PDF, audio or video file without a locator, for claims about the whole file. Content pages always need locators. **Changes your Q4 answer** (J4: locators required).
- **Where the rule changes go: yes.** The plan predates the Waymark migration. Its "AGENTS.md changes" now go into `vault/GUIDE.md`. "`docs/roadmap.md` updated" in Done means is the record's `status: done`, because `roadmap.md` is generated.

## 2026-12-08 — Neon's Phase 3b builds

Neon built three parts of Phase 3b against the importer core and fixtures (J12). Claude reviewed each diff, ran the full test suite and checked the output by hand.

| # | Part | Verdict | Reason |
|---|---|---|---|
| B1 | Notion importer (`tools/import_notion.py`, 8 tests), round 1 | ACCEPT | Matches J8: one snapshot per page, row page and database (`_all.csv` preferred), `notion_path`, links to `lantern:` placeholders, attachments streamed lazily from nested zips, unknown shapes refused before writing. All 82 tests pass here; its hook-test failures were only Neon's sandbox. Files in the export that no page links to are dropped without a report line; acceptable, since Notion links every attachment it exports. |
| B2 | Gemini importer (`tools/import_gemini.py`, 13 tests), round 1 | ACCEPT, with one fix | Matches J9: Takeout JSON only, HTML rejected, one chat per UTC day, You and Gemini entries, prompt found by stripping the prefix all turns share (tested in English, French and Japanese), non-turn rows skipped and counted. **Fixed:** turn ids hashed the stripped prompt, so an export with one turn (no prefix found) and a later one (prefix found) gave the same turn two ids; they now hash the raw title, with a test. Known limit, accepted: an export with a single turn keeps "Prompted …" in the prompt text. File names read `…-gemini-gemini20.md` because the core takes 8 characters of the item id; cosmetic. |
| B3 | Image extractor (`extract_image` in `tools/extract.py`, `tools/tests/test_extract_image.py`), round 1 | ACCEPT | A six-line diff on the existing `ocr()` and `version()`, registered for every image type. Its tests cover the sign fixture, the CLI header and `## Text`, re-runs, a JPEG copy and a blank image. 101 tests pass with none skipped. |

## 2026-12-08 — Neon's review of the Phase 3b code

The phase's diff is too large for one Neon run (an earlier ~1,500-line review timed out), so it was reviewed in two parts: A, the core, Claude refactor, extractor, lint, hook and rules; B, the Notion and Gemini importers. **Base `7cb0e7d` (Gate 1)**, not the parent of the commit that added the plan as `docs/GUIDE.md` step 8 says: that range also holds the Waymark migration, which was approved separately and isn't part of this phase.

| # | Neon's point (part A) | Verdict | Reason |
|---|---|---|---|
| A1 | `--written` lists git-ignored attachments, so `git add --pathspec-from-file` refuses the whole list | ACCEPT | Real: audio, video and `raw/large/` are left out of `--written` and reported as `ignored … back it up yourself`. Test added. |
| A2 | A replaced attachment under an unchanged page is never imported | ACCEPT | Attachments are now hashed before the page and their stored names fold into `content_sha256`. Test added. |
| A3 | Link rewriting mangles literal `[x](lantern:…)` text in chats | ACCEPT | Likely in practice: chats about building Lantern contain exactly that. Item links are rewritten only in documents, file links only in items with attachments. Test added. |
| A4 | A non-UTF-8 `.md` attachment breaks the state scan; header redactions aren't reported; text attachments skip redaction | ACCEPT | `read_header` returns None on undecodable files and the scan skips `files/`; redactions in header values are reported; text attachments (`md txt csv`) are redacted on copy and reported. Test added. |
| A5 | The hook misses unstaged edits to tracked extracted files, which lint reads | ACCEPT | Wiki commits are refused while `vault/extracted/` has unstaged changes. Test added. |
| A6 | `%23` is decoded before splitting off the locator; a missing non-media file in `raw/large/` is only a warning | ACCEPT the first, REJECT the second | The fragment is split before decoding (test added). A `raw/large/` file is git-ignored, so another clone legitimately lacks it: a warning is right. |
| A7 | A video with no soundtrack fails; bad Whisper JSON escapes; a named file of an unsupported type is silently skipped; dot-folders are scanned | ACCEPT | ffprobe checks for an audio stream first (no stream gives "no speech detected"), Whisper output errors become `ExtractError`, named files must be extractable, and dot-folders are skipped. Tests added. |
| A8 | Missing tests for the above | ACCEPT | Seven tests added; 108 pass, none skipped. |

| # | Neon's point (part B) | Verdict | Reason |
|---|---|---|---|
| B-1 | Gemini prefix stripping cuts words every prompt starts with ("Prompted Explain …"); one other prefix disables stripping | ACCEPT the first, REJECT the second | The prefix now ends at its first colon, or after its first word, never at the longest shared run (test added). Mixed prefixes keep whole titles, which loses nothing, so no "dominant prefix" guessing. |
| B-2 | Notion `.md` or `.csv` files attached to a page abort the import | ACCEPT | An id-less `.md` or `.csv` inside a page folder is an attachment now (any encoding); a top-level one is still refused. Test added. |
| B-3 | Gemini: unfamiliar files exit 0 with nothing imported; empty prompts or replies become blank turns | ACCEPT in part | An activity file with rows but no prompt-and-reply now stops the run; empty prompts and replies are written as "(no text prompt)" and "(empty reply)". Tests added. REJECT refusing unknown row keys: Takeout adds fields over time, and that would break real exports for nothing. |
| B-4 | Notion: the same path in two `Part-N.zip` files silently overwrites; `./` inside paths isn't normalised | ACCEPT | Duplicate paths stop the run; paths go through `normpath`. Test added. |
| B-5 | Corrupt zip attachments crash with a traceback; links inside code are rewritten | ACCEPT | The core turns any unreadable attachment into an `ExportError` before writing, for every importer; Notion leaves links in code spans and blocks as written. Tests added. |
| B-6 | Gemini HTML: unclosed `<li><p>` nests wrongly; table cells run paragraphs together | ACCEPT the second, REJECT the first | Cells now separate paragraphs with `<br>` (test added). Gemini's HTML is generated and closes its tags, so the unclosed case doesn't arise. |
| B-7 | Missing tests | ACCEPT | Seven tests added across the importers and the core; 114 pass, none skipped. |

## 2026-12-09 — Pre-Phase-4 audit (Neon, reviewed by Claude)

Hand-off `handoffs/2026-12-09-lantern-audit/` (isolated snapshot, deny rules, canary). The grouped list of accepted findings and the graphify verdict are in `docs/audits/2026-12-pre-phase-4.md`. "Reproduced" means Claude ran it on fake data outside the sandbox; "read" means confirmed in the code; "not reproduced" means accepted on Neon's evidence.

| # | Neon's finding | Verdict | Reason |
|---|---|---|---|
| L1 | (Claude) `--dangerously-skip-permissions` lets agy run a command with `BypassSandbox=true`, which ignores the deny rules, and stream-json doesn't log the flag | ACCEPT, critical | Reproduced 2026-12-09: a canary behind a deny rule was read on the second try. Every agy launch line here uses that flag. This run did not leak: no command touched the real checkout, and the snapshot canary's token is in no output. |
| S01 | Snapshots copy `vault/wiki/`, `outputs/`, `graph/` (and later `extracted/`): only `vault/raw/` is `Delegate: no` | ACCEPT, high | Read and seen: the snapshot held the wiki; agy deny rules hid the folders, but git's index still showed their file names. |
| S02 | `.claude/settings.json` allows `Bash(agy:*)` with any flags; nothing denies `git push` | ACCEPT, medium | Read. Lower than Neon's high: it widens what the lead can run unprompted, not what Neon can. |
| S03 | `agy-settings.json` denies only `read_file`; the GUIDE's launch line lacks `--settings` | ACCEPT the launch line (low), REJECT the rest | agy's docs (permissions.md, read 2026-12-08) say a read deny also blocks writes and is recursive, and paths are normalised. The real gap is L1. |
| S04 | `handoff land` follows links back to host files | ACCEPT, medium | Reproduced with an NTFS hard link (a symlink needs Developer Mode here): a host file's content landed as `RESULT.md`. Waymark code; the lead reviews landed files before commit. |
| S05 | Imported text can carry `<script>`, `javascript:` links and HTML in `group:` into the Phase 5 app | ACCEPT, high | Reproduced: a Gemini export turns `&lt;script&gt;` into a literal `<script>` and keeps `javascript:` links. |
| S06 | Redaction misses prefixed keys, quoted values with spaces, PGP keys; UTF-16 text attachments skip it | ACCEPT, high | Reproduced 5 of 6 patterns; the UTF-16 path read (`except UnicodeDecodeError: data = raw`). |
| S07 | Hook bypasses: `--no-verify`, quoting of odd file names, lint skipped when only `vault/extracted/` changes | ACCEPT the last two (low), REJECT `--no-verify` | Not reproduced. A client hook can't stop `--no-verify`; that's a known limit, not a bug. |
| S08 | `extract.py` passes paths that start with `-` to ffmpeg/ffprobe; ffconcat files | ACCEPT, low | Not reproduced; fits the code (paths passed as given). |
| S09 | E303 compares paths case-sensitively | ACCEPT, medium | Read (`waymark.py`); Waymark finding, tracked in the v0.3 list. |
| S10 | Unbounded reads of zip entries and text attachments; folder-mode follows symlinks | ACCEPT, low | Not reproduced; fits the code. A personal export, not untrusted input, so low. |
| S11 | `check` runs the commands in a guide's `check:`/`pending:` | ACCEPT, info | By design; the trust boundary needs saying. Waymark finding. |
| B01 | Lint's code regex: a ``` inside inline code hides broken links and footnotes; `~~~` fences aren't stripped | ACCEPT, high | Reproduced, with a control that does report both errors. |
| B02 | Attachment names have no length cap; partial writes on error; a 0-byte file is skipped on re-run | ACCEPT, high | Read: no cap on `safe`, no try around the write loop, `if not stored["path"].exists()`. |
| B03 | Tesseract can't read non-ASCII paths on Windows | ACCEPT, medium | Reproduced with `日本語.png`. It fails loudly, so medium. |
| B04 | A UTF-8 BOM gives a false "no frontmatter"; invalid UTF-8 crashes lint | ACCEPT, medium | Reproduced the BOM case. |
| B05 | `ONE_LINK` stops at `)` in file names | ACCEPT, low | Not reproduced; fits the regex. |
| B06 | Non-ASCII raw file names give empty or clashing summary slugs | ACCEPT, medium | Not reproduced; fits `summary_names`. |
| B07 | Gemini prefix stripping eats `Topic: ` from prompts | ACCEPT, low | Not reproduced; a side effect of the B-1 fix (2026-12-08). |
| B08 | Deeply nested HTML crashes the Gemini importer (RecursionError) | ACCEPT, low | Reproduced. Takeout HTML isn't nested that deep, so low. |
| B09 | A Notion CSV cell over 128 KB crashes the import | ACCEPT, low | Read: the default `csv.field_size_limit` (131072) is never raised. |
| B10 | `render()` rewrites `lantern:` links inside inline code | ACCEPT, low | Not reproduced; check it against the B-5 fix before changing anything. |
| B11 | A Claude message whose `content` is a string is split into characters | ACCEPT, low | Not reproduced; fits the code. |
| B12 | `docs/GUIDE.md` steps 4 and 8 don't use isolated hand-offs or `base.diff` | ACCEPT, medium | Read. Phase 4 runs both steps. |
| B13 | The hook can't find Python where only `%LOCALAPPDATA%\Python\bin` works | REJECT | `py -3` works on this machine; it only fails inside agy's sandbox, where the hook never runs. |
| B14 | A cited folder in `raw/large/` only warns; `wiki/guide.md` clashes with `GUIDE.md`; `con` passes as a slug | ACCEPT, low | Reproduced `con`. |
| B15 | Notion `_ALL.csv` case and NFC/NFD duplicate paths | ACCEPT, low | Not reproduced. |
| B16 | `hhmmss(-1)`, NaN durations, tool versions sorted as text | ACCEPT, low | Not reproduced; fits the code. |
| B17 | No `__pycache__` in `.gitignore`; skill descriptions still say `AGENTS.md`; the phase-3b roadmap entry still says `todo` | ACCEPT, low | Read all three. |
| F01–F10 | Features: lint safety checks (F01), finer snapshot exclusions (F02), wider redaction (F03), atomic writes (F04), batched `git log` (F05), hook in Python (F06), redaction scan in `extract.py` (F07), hash cache (F08), Notion zip reuse (F09), log/overview/conflicts checks (F10) | ACCEPT F01–F04 as parts of the fixes above; F05–F10 to the backlog | Each is tied to a finding; none is needed for Phase 4 on its own. |
| G | graphify-eval verdict (c): borrow ideas, credited | ACCEPT | Checked against its sources: 31 non-stdlib dependencies, `.md` goes to a model by default, its installers write `AGENTS.md`/`CLAUDE.md` lines and hooks. Details in the audit file. |

## 2026-12-12 — Neon's review of the Colab plan

Draft (v1) in `handoffs/2026-12-12-colab-plan-review/BRIEF.md`; Neon's critique in that folder's `RESULT.md`.
Nothing is built and nothing is on the roadmap: the revised plan below waits for you.

| # | Point | Verdict | Reason |
|---|---|---|---|
| N1 | Colab is premature: the laptop's Vulkan build (J5) and the RX 9070 XT desktop are config-only (J1) and upload nothing | ACCEPT | No real media is in yet. Measuring the local options comes first, and Colab is built only if they're too slow for your backlog. |
| N2 | Compiling CUDA whisper.cpp and fetching the model every session wastes units; a disconnect loses the batch; Ctrl+C can orphan a VM | ACCEPT | Build the CUDA binary once at the pinned version, keep it in `%LOCALAPPDATA%\Lantern\colab\` and upload it per session (a few MB); check the model's hash on the VM; download each JSON as it finishes; `colab stop` in a trap, then confirm with `colab status` and print the stop command if it's still up. |
| N3 | A separate `colab_transcribe.py` is a second writer to `vault/extracted/` (J3) and duplicates `extract.py`'s guards | ACCEPT | It becomes `extract.py --backend colab`, reusing candidate selection, SHA-256 skipping, the no-audio check (A7) and `--written`. |
| N4 | 16 kHz WAV is ~115 MB/h; personal file names leak | ACCEPT in part | Upload FLAC (lossless, decoded to the same WAV on the VM) under opaque names (`0001.flac`). REJECT Opus: lossy audio would make Colab transcripts differ from local ones. |
| N5 | Open questions: media hours, AI Pro data terms, desktop over synced media | ACCEPT | Hours asked of you; the data terms are checked before any approval; the desktop is one of the local options measured. |
| Q2 | Use faster-whisper if no prebuilt binary | REJECT | One engine for every transcript; N2's build-once binary removes the setup cost that motivated it. |
| Q3 | The WSL boundary is a real risk (paths, `/mnt/c` speed, odd names B03/S08, CRLF, PATH, Ctrl+C) | ACCEPT | One LF-only helper script runs the whole batch inside WSL from an ASCII staging folder passed through `wslpath`, with `shell=False` on the Windows side and traps that stop the VM. |
| Q4 | Privacy gaps | ACCEPT | Opaque names; no transcript text in stdout or run logs; `--backend colab` needs explicit paths (no whole-vault default); the dry run says audio can't be redacted (G6 covers text only); the Colab CLI's agent skill is read before any agent gets it (as with G). |
| Q5 | Conflicts with "nothing is uploaded" (phase-3b, README, `extract.py`) and J3 | ACCEPT | If you approve, those three say "local by default; Colab only for batches you opt in"; J3 holds through N3. |

### Revised plan (v2), pending you
1. **Measure, no code:** `large-v3-turbo-q5_0` on a 10-minute fake clip with the laptop CPU, the laptop Vulkan build,
   and a Vulkan build on the desktop. With your expected hours of audio and video, that says whether any of them is enough.
2. **Only if none is:** check the Google AI Pro / Colab data terms, then a decision here for the upload exception, approved by you.
3. **Build** `extract.py --backend colab` as in N2–N4, Q3 and Q4, with the shared whisper JSON parser so every backend writes the same files.
4. **Test** with a fake `colab` stub (Neon, isolated, fixtures only) and one real T4 smoke run on `speech.wav` (Claude).
5. **Place it** in the backlog or Phase 6, never ahead of Phase 4.

**You answered (2026-12-12):** no audio or video yet, maybe some videos later. So the plan is parked: when the first
real batch is ready, step 1 runs on it (one file's local timing is enough to decide), and steps 2–5 only if it's too slow.

## 2026-12-12 — Phase 4 grill

All eight recommendations accepted. Full detail in [plans/phase-4.md](plans/phase-4.md); the audit's "Fold into Phase 4" items are in its scope.

| # | Decision |
|---|---|
| K1 | Nodes are every typed page, source-summaries included, each with its `type`; `index`, `log` and `overview` are left out; raw files aren't nodes. |
| K2 | Edges are wikilinks only: directed, one per pair with a `weight`; nodes carry `links_in` and `links_out`. |
| K3 | Clusters come from deterministic label propagation, numbered by size and named after their best-linked page (graphify ideas, credited). |
| K4 | `graph.json` is committed, rebuilt by Ingest and Edit, and the hook refuses a wiki commit whose graph is stale (`--check`). |
| K5 | `graph.json` holds `version`, `nodes`, `links`, `clusters`, `groups`, canonically sorted, with no timestamps. |
| K6 | Neon builds nothing in Phase 4; it reviews the plan and the code. |
| K7 | Links resolve by exact slug, then slug form (a lint warning); unresolved links stay errors. One resolver for lint and the graph. |
| K8 | New lint errors: non-kebab-case `group:`, raw HTML, link schemes other than `http(s)`/`mailto`, Windows device-name or `guide` slugs. |

## 2026-12-12 — Neon's review of the Phase 4 plan

Isolated hand-off `handoffs/2026-12-12-phase-4-plan-review/` (snapshot without the `Delegate: no` folders, sandboxed launch line; no denied actions; `handoff verify` clean).

| # | Neon's point | Verdict | Reason |
|---|---|---|---|
| P1 | Label propagation is unsound: slug order with smallest-label ties merges two 5-cliques joined by one link | ACCEPT, **changes K3** | Reproduced with a prototype: the plan's propagation gave one cluster, greedy modularity two. K3 is now deterministic greedy modularity (same numbering and naming); mutual links sum their weights; links from special pages are never edges. Synchronous oscillation doesn't apply: the plan's passes update in place. |
| P2 | `strip_code` can swallow pages (```` ```foo``` ```` at line start opens a fence; indented fences; inline code across blank lines); `page_title` reads fenced `# ` lines | ACCEPT | CommonMark fence rules (0–3 space indent, no backtick in a backtick info string, closing fence of only that character), inline code within a paragraph, title from outside fences. Tests added to the plan. |
| P3 | Scheme and HTML checks miss reference definitions, `<…>` targets, autolinks, mixed-case and entity-encoded schemes, multi-line tags; `resolve()` isn't used by the index, `## Fed into` and orphan checks | ACCEPT, except the false-positive part | All bypass forms are checked, schemes found only before `/?#`, email autolinks allowed, and every wikilink use goes through `resolve()`. REJECT making the tag check smarter about prose like `a<b and c>d`: the wiki is Claude-written, and the error says to write `&lt;` or use code. |
| P4 | A commit touching only `graph.json` skips the check; an untracked graph isn't caught; CRLF checkouts fail `--check` | ACCEPT | The hook runs on staged `vault/wiki/` or `vault/graph/`, requires `graph.json` tracked and clean, and `.gitattributes` pins it to LF. |
| P5 | Audit S05's Phase 5 requirements aren't carried into `phase-5.md`; the test baseline is 121, not 114 | ACCEPT | Phase 5's roadmap entry now names them; baseline corrected (121 tests pass today). |

## 2026-12-12 — Neon's review of the Phase 4 code

Isolated hand-off `handoffs/2026-12-12-phase-4-code-review/`, from a snapshot without the `Delegate: no` folders, reviewing `base.diff` from `011ef97`: the parent of the plan commit `b49d60b`, not of the commit that first added `docs/plans/phase-4.md` (the Waymark migration, which predates this phase), as for Phase 3b. No denied actions; `handoff verify` clean.

| # | Neon's point | Verdict | Reason |
|---|---|---|---|
| C1 | `strip_inline`: an escaped backtick opens a span; a removed span joins its neighbours (`<`x`a>` → `<a>`); backticks inside tags or link targets pair with later ones | ACCEPT the first two, REJECT the third | An escaped backtick no longer opens a span (closers may still follow a backslash, as in CommonMark), and a span becomes a space. Scanning tags and link targets ahead of code spans is CommonMark's full precedence rule; the wiki is Claude-written and the viewer must escape everything anyway (audit S05), so it's a `shortcut:` comment, not code. Tests added. |
| C2 | `HTML_TAG` misses quoted `<` in attributes, `/` as a separator, comments, `<!…>` and `<?…?>` | ACCEPT | All five forms are errors now; autolinks still pass. Tests added. |
| C3 | Scheme bypasses: backslash escapes, a reference target on the next line, C0 control characters, an indented `[^1]:` definition | ACCEPT | Escapes are decoded, controls stripped, the next-line form matched, and the footnote exclusion dropped (column-0 footnotes are removed before the scan). Tests added. |
| C4 | `# C#` becomes the title `C` | ACCEPT | Closing `#`s need a space before them. Test added. |
| C5 | Float gains with a `1e-12` epsilon in `clusters_of` | ACCEPT | Gains are exact integers (`2·total·w − deg_a·deg_b`); same order and stop rule, no epsilon. Neon confirmed the gain, determinism and termination are sound. |
| C6 | Missing tests (`guide.md`, a removed `graph.json`); a garbled line in the hook; lint runs twice | ACCEPT the tests and the line, REJECT the double run | `guide.md` test added; removing `graph.json` from the index was already tested. The hook line (a lost line continuation) is tidied. `build_graph.py` lints on its own so it never builds from an invalid wiki; the second run costs well under a second. |

## 2026-12-19 — Phase 5 grill

All twelve recommendations accepted ("accept all" for V5–V12). Full detail in [plans/phase-5.md](plans/phase-5.md).

| # | Decision |
|---|---|
| V1 | Keep Tauri v2. Install Rust and the MSVC C++ build tools (about 8 GB, one-time), each after the user approves it. |
| V2 | The app is read-only: Rust commands read the vault; nothing writes, renames or deletes in it. |
| V3 | The vault folder is picked once with a native picker, checked, and remembered in the app's settings; in development it defaults to this repo's `vault/`. |
| V4 | Pages render with `react-markdown` + `remark-gfm`, no raw HTML; `[[wikilinks]]` resolve like lint; only `http(s)` and `mailto` links. |
| V5 | A footnote shows its source in the panel (text, or extracted text at the cited page or time); "Open original" opens the raw file in its default app. No in-app player. |
| V6 | Graph: 3d-force-graph, coloured by cluster (toggle to group), sized by `links_in`, summaries hidden by default; escaped hover labels; a click opens the page. |
| V7 | Dashboard: pages by type, raw files and how many have no summary, the 10 most recently updated pages, clusters and groups. No lint run. |
| V8 | Search: in memory over titles and text with a small scorer of our own; no library. |
| V9 | Claude builds the Tauri shell, Rust commands, security settings, the shared front-end logic and tests; Neon builds the React views on a fake vault in isolated hand-offs. |
| V10 | Vitest and `cargo test` for the logic, plus Cua Driver click-throughs on a fake vault. |
| V11 | A local release `.exe` only: no installer, auto-update, network permission or signing. |
| V12 | The app re-reads the vault on window focus and on a Reload button; no file watcher. |

## 2026-12-19 — Neon's review of the Phase 5 plan

Isolated hand-off `handoffs/2026-12-19-phase-5-plan-review/` (snapshot without the `Delegate: no` folders, sandboxed launch line; no denied actions; `handoff verify` clean).

| # | Neon's point | Verdict | Reason |
|---|---|---|---|
| P1 | `open_original` would run any `raw/` file, `.exe`, `.bat`, `.ps1`, `.lnk` or `.html` included, through the Windows shell | ACCEPT, critical | It opens only the vault's own file types; paths with `:` are refused, containment is checked after canonicalising, and `\?\` is stripped before the opener (`\?\UNC\` refused). |
| P2 | A hostile page breaks `build_graph.py --check` on the fixture, and its title wouldn't reach `graph.json` | ACCEPT | Two fixtures: a lint-clean `vault/`, and a `hostile-vault/` whose graph comes from `build_graph.build()` directly, so hostile titles reach the tooltips. |
| P3 | The development default opens the real vault | ACCEPT, **changes V3** | Development defaults to `app/fixtures/vault/`; the real vault opens only through the picker. |
| P4 | `dialog:allow-open` lets the frontend pick a vault; Tauri v2 doesn't gate app commands unless they're declared | ACCEPT | The picker runs in Rust; no plugin JS permissions at all; `build.rs` declares the six commands in the app manifest so the capability file gates them. |
| P5 | Markdown images render as `<img>`, and `img-src` allows `data:` | ACCEPT | Images render as alt text; `img-src 'self'` only, widened (and logged) only if 3d-force-graph needs it. |
| P6 | Wrong `extracted/` mapping; missing git-ignored media; footnote fragments unspecified | ACCEPT | `raw/x` maps to `extracted/x.md` as lint does; `read_source` returns `has_original`; decoding of `%20`, `#page=N` and `#t=S` and the marked line are specified. |
| P7 | `read_vault` details (recursion, dotfiles, POSIX paths), special pages, graph-data mutation, dangling links | ACCEPT | All specified in the plan, with tests. |
| P8 | No `jsdom` or `@testing-library/react`, and no WebGL in jsdom | ACCEPT | Both added as dev packages; view tests mock `3d-force-graph` and `vault.ts`. |
| P9 | Node clicks are flaky to check; Reload passes as a no-op; transcripts, "Colour by group" and hostile tooltips untested | ACCEPT | A "Pages" list beside the graph (also for keyboard and screen readers) replaces aiming at nodes; Reload is tested by adding a page to a temporary copy; the other three are scenarios now; test mode fixes the layout seed. |

## 2026-12-19 — Neon's Phase 5 build

| # | Part | Verdict | Reason |
|---|---|---|---|
| B1 | The views (`App`, `Dashboard`, `GraphView`, `PagePanel`, `SearchBox`, `styles.css`, 11 view tests), round 1 | ACCEPT | Follows the brief and `app/DESIGN.md`: tooltips only through `escapeHtml`, page text only through `PageMarkdown`, sources as plain text in a `<pre>`, no `innerHTML`, no opacity on controls, seeded node positions in test mode, the graph destroyed on unmount. Its three type-check failures were in Claude's config (`@types/node` missing, `vite/client` types, `vitest/config`), fixed by Claude; `tsc` is clean and 20 Vitest tests pass. |
| B2 | First Cua Driver run (`app/tests/ui-scenarios.md`) | 8 of 8 pass after two fixes | **`freezePrototype` removed** from `tauri.conf.json`: Claude had added it as extra hardening beyond the plan, and it froze built-in prototypes a bundled library assigns to (`Cannot assign to read only property 'constructor'`), leaving a blank window. The CSP is unchanged and no source had to be widened. **Source view header hidden:** extracted files showed their header block; now stripped like page frontmatter, with a test. Scenario 8's graph tooltip can't be hovered in the background; the unit test covers it. |

## 2026-12-19 — Neon's review of the Phase 5 code

Isolated hand-off `handoffs/2026-12-19-phase-5-code-review/`, reviewing `base.diff` from `6cc300e` (Phase 4's completion, the parent of the plan commit; the commit that first added `docs/plans/phase-5.md` predates this phase, as for Phase 4). No denied actions; `handoff verify` clean.

| # | Neon's point | Verdict | Reason |
|---|---|---|---|
| C1 | `open_original` checks the extension of the name asked for, not of what it resolves to: a symlink `ok.md` → `run.exe` would run the .exe; a folder `dir.md` opens Explorer | ACCEPT, critical | `resolve` now requires a file, and `openable` checks both the name and the canonical target's extension. Tests: a folder named `dir.md`, `run.exe`, `wiki/`. The symlink case itself can't be created on this machine without Developer Mode (error 1314), as an attacker would also need; its check is the same canonical-target rule. |
| C2 | `load_vault` follows links in `wiki/` and `graph/` out of the vault | ACCEPT | Both go through `resolve`; links in `wiki/` are skipped. Test: a junction `wiki/escape.md` pointing outside isn't read. |
| C3 | `core:default` grants far more than the app uses | ACCEPT | Removed; the capability grants the six commands only. The release app starts and loads the vault with no errors (checked over WebView2's debug port and by re-running scenarios 5 and 8). The plan said "plus Tauri's core defaults"; that is now none. |
| C4 | Closing the folder picker fires `focus`, whose reload races the vault being chosen | ACCEPT | `focus` is ignored while choosing. Test added. |
| C5 | 3d-force-graph's default `linkLabel` reads `link.name` into an HTML tooltip | ACCEPT | `linkLabel` returns ""; `visibleGraph` copies only `source`, `target`, `weight`. Test added. |
| C6 | `<a href>` lets a middle-click bypass `open_url`; `http:foo` passes; control characters in URLs; citation decoding; links nested in links | ACCEPT | External links are buttons; only `http://`, `https://`, `mailto:`; control characters refused (and escaped in the log); citations split at the first `#` and refuse `\`, `:`, NUL; wikilinks aren't made inside links. Tests added. |
| C7 | A poisoned lock panics every command; `display` accepts `\?\Volume{…}` and non-UTF-8 paths | ACCEPT | Poison-safe lock; `display` accepts only `X:\` paths in valid Unicode. Test added. |
| C8 | `pageBody` also hid headers of raw text notes | ACCEPT | Only extracted files' headers are hidden; a raw note shows exactly as it is. |
| C9 | Missing tests | ACCEPT | Rust 8 (was 6), Vitest 23 (was 20), covering the points above. |

## 2026-12-19 — Phase 6 grill

All six recommendations accepted. Full detail in [plans/phase-6.md](plans/phase-6.md).

| # | Decision |
|---|---|
| W1 | The Wisp hook is capture only: voice notes go into `vault/raw/notes/`; nothing from the vault is sent to Gemini. Asking the wiki questions is left out. |
| W2 | The daily resurface is a "Today" card on the dashboard, with no saved state; no notifications, no Wisp read-aloud. |
| W3 | A voice note is written only after Wisp's confirmation card shows the exact text and the user approves it; `YYYY-MM-DD-HHMMSS-voice.md`, never overwritten. A confirmed voice note is the user's own raw material. |
| W4 | Split by repo: Lantern holds the contract and the card; the Wisp side is built in its own session in the Wisp repo, on a local branch, never pushed; one end-to-end check ties them. |
| W5 | Neon reviews only. The app's error card gets a Choose vault button. |
| W6 | Today = the oldest half of the content pages, ordered by `SHA-256(date + slug)`, first three. |

## 2026-12-19 — Neon's review of the Phase 6 plan

Isolated hand-off `handoffs/2026-12-19-phase-6-plan-review/` (no denied actions; `handoff verify` clean).

| # | Neon's point | Verdict | Reason |
|---|---|---|---|
| P1 | The tool could take model-chosen extra arguments; links at `raw/` or `raw/notes/` could lead the write out of the vault; the collision suffix was ambiguous | ACCEPT | The tool takes `text` only; the vault is re-checked at write time and the path must resolve inside `raw/notes/` with no link on the way; one `now()` for name and heading; `-voice-2.md` … `-voice-99.md`. |
| P2 | The card might truncate long text; CRLF and control characters; returning absolute paths to Gemini | ACCEPT | Text is cleaned and checked (4,000-character cap) before the card; the card must show the whole text (the Wisp session checks); only `raw/notes/<name>` is returned. |
| P3 | Async SHA-256 makes the card flash empty and race; `localeCompare` and `toISOString` aren't stable; a missing `updated` throws | ACCEPT, **changes W6's hash** | A synchronous FNV-1a 32-bit hash replaces SHA-256 (the pick rule's idea is unchanged); plain comparisons; local date from `getFullYear/Month/Date`; a missing `updated` counts as oldest. |
| P4 | Ties by slug starve half the pages after a bulk ingest; small wikis repeat the same three | ACCEPT, **refines W6** | Ties break by the day's hash; the pool is `max(ceil(n/2), min(n, 6))`. |
| P5 | `--uningested` hides lint errors; awkward note text untested | ACCEPT | The end-to-end check runs `lint_wiki.py` (exit 0) and `--uningested`, with `---`, `[[ghost]]`, `<script>`, CRLF and same-second notes. |
| P6 | Two-repo split: a Lantern path in Wisp's tests breaks its CI; README scope; merging the Wisp branch | ACCEPT | Wisp's tests use a fake vault; the cross-repo lint is manual or gated on `LANTERN_REPO`; README gets two lines; the Wisp branch stays local and unmerged, merging is the user's call. |

## 2026-12-20 — Neon's review of the Phase 6 code

Isolated hand-off `handoffs/2026-12-20-phase-6-code-review/`, reviewing `base.diff` from `fdf4206` (Phase 5's completion, the parent of the plan commit). No denied actions; `handoff verify` clean.

| # | Neon's point | Verdict | Reason |
|---|---|---|---|
| C1 | One hash both breaks `updated` ties for the pool and orders the pool, so tied recent pages that got in also come first | ACCEPT | Two hashes (`tie` and `pick` prefixes over `date + slug`). The fake vault's picks for 2026-12-20 are pinned in a test. |
| C2 | The contract test's control-character check misses DEL and C1 characters | ACCEPT the check, REJECT reordering | Any Unicode control character except `\n` and `\t` is refused, as Wisp's `clean_text` already does (checked on its branch). Trimming first stays: both sides do it, and only whitespace-like characters at the edges are lost. |
| C3 | A missing `updated` throws in `stats`; a blank one leaves a dangling separator; impossible dates | ACCEPT the first two, REJECT the third | `stats` sorts without `localeCompare`; the separator is dropped when blank. `graph.json` dates come from lint-checked frontmatter, so checking calendar validity adds nothing. |
| C4 | Buttons inside `role="alert"`; focus lost after a failed retry; no explicit `aria-label`s | ACCEPT | Only the error text is the alert; the card is a region "Vault error" whose heading takes focus when shown; both buttons are labelled. A no-op CSS rule removed. |
| C5 | Missing tests | ACCEPT in part | Added: pinned picks, a missing `updated` ranking oldest, the empty Today message, the focused error heading, DEL/C1 refusals and `\t` kept. Not added: a midnight-refresh test (the picks are recomputed with the vault, covered by `localDate`'s tests) and `-voice-99` exhaustion (Wisp's suite owns the writer). |

## 2026-12-20 — The Wisp side (W4)

Built in its own session in `C:\Users\mathi\Documents\Wisp` as commit `8f57380` on the local branch `lantern-voice-note` (Wisp decision D-062). Claude checked it against the contract: one-argument schema, text cleaned before the card, the whole text on the card, the vault re-checked at write time, links and junctions refused, `-voice-2` … `-voice-99`, only the relative path returned. Its 19 tests and Ruff pass; with `LANTERN_REPO` set, the cross-repo check passes too (20 of 20). Not pushed or merged; merging is the user's call. One unrelated Wisp test (calendar, expects "October 2026") fails on `main` as well.

## 2026-12-21 — Phase 7 decisions

The plan's own decisions are in `docs/plans/phase-7.md` ("Decisions"); these came after it.

| # | Decision |
|---|---|
| T1 | Glassmorphism is the theme to polish (user, 2026-12-21); Classic stays the default for new installs. |
| T2 | Aurora keeps its animated drift (24 s, `steps(24, end)`) at 4–6 % idle CPU, over the +2 % budget: an accepted exception (user, 2026-12-21). It costs only while Aurora is chosen with motion on; Reduce motion or a hidden window gives 0 %. |

## 2026-12-21 — Neon's review of the Phase 7 code

Isolated hand-off `handoffs/2026-12-21-phase-7-code-review/`, reviewing `base.diff` from `c47441d` (the parent of the plan commit). No denied actions; `handoff verify` clean. Neon couldn't run Vitest (no `node_modules` in the snapshot) and checked the contrast maths with `node`.

| # | Neon's point | Verdict | Reason |
|---|---|---|---|
| C1 | A later edit saves a `--theme` / `--mode` flag: `setAppearance` stored all of `current` | ACCEPT | `theme.ts` keeps `saved` apart from what's shown; only the patch a user makes reaches storage. Test: flag, then Reduce motion, stores the defaults plus that toggle. |
| C2 | Glass's `@supports not (backdrop-filter)` fallback loses to the mode blocks on specificity | ACCEPT | Selector is `:root[data-theme="glass"][data-mode]`, later in the file, so it wins. WebView2 supports `backdrop-filter`, so this was dormant in the app. |
| C3 | The contrast test skips `--surface-2`, `--surface-hover` and `--m3-container-high`, and checks the tile edge and `--mark` over one backdrop | ACCEPT | Nested fills are checked over `--surface` and every backdrop. It found two real AA failures: Classic light `--danger` → `#B91C1C` (was 4.41:1 on inputs and code), Glass dark `--danger` → `#FFD0C8` (was 3.80:1 on hover rows). `app/DESIGN.md` updated. |
| C4 | `.graph-legend` blurs over the WebGL canvas; the dashboard blurs more than 5 surfaces | ACCEPT the legend, REJECT the count | The legend is solid now. The dashboard's frosted cards stay: measured idle CPU is 0.15 % with them (`docs/ui-redesign/README.md`), so the ≤5 limit, set to protect performance, isn't needed. |
| C5 | The error card's Reload re-applies the launch flags; the plan removed that duplicate Reload | ACCEPT the flags, REJECT removing the button | `startSession` runs once per app run (`sessionStartedRef`). The card keeps Reload beside the error, its primary action with focus handling from Phase 5 (C4) and Phase 6 (W5); the plan's "duplicate removed" isn't done, and this row records that deviation. |
| C6 | No listener for `prefers-reduced-transparency`; Material card borders and Glass's dialog backdrop under `prefers-contrast: more` | ACCEPT the first two, REJECT the third | The listener is added; Material cards get `--border-control` edges under more contrast. The dialog backdrop's blur sits behind the modal, not under text, and only applies when the user turned Reduce transparency off. |
| C7 | Hex-scan loopholes; a vacuous focus-return test; untested unmount cleanup | ACCEPT | The scan needs a path separator after `themes`, keeps `//` inside URLs, and matches `RGB(`, `oklch(`, `color-mix(` and the other colour functions in any case. The focus test moves focus into the dialog first. New test: after the graph unmounts, a theme change or pointer input doesn't reach it. |

Tests after the fixes: Vitest 63 (was 61), `tsc` clean.

## 2026-12-21 — Phase 8 grill

Graph visual styles. The user's brief (research → prototypes → integration, with stops after each) is summarised in `docs/plans/phase-8.md`.

| # | Decision |
|---|---|
| F1 | Two records: Phase 8 = research + prototypes, closed by the user's style picks; Phase 9 = integration into `app/`, with its own grill, plan, Neon review and gates. |
| F2 | `tools/tests/make_graph_fixtures.py` (fixed seed) writes `app/fixtures/graphs/graph-{small,medium,large}.json` at 150 / 1,500 / 10,000 nodes; small and medium committed, large git-ignored and rebuilt on demand; a Python test checks determinism and the schema. |
| F3 | The fixtures carry `created` now; Phase 9 adds `created` to `build_graph.py` and the app. Phase 8 doesn't touch `vault/`. |
| F4 | Research split: Neon takes visual styles (the 8 named + 4 or more found) and prior art; Claude takes interaction styles, rendering approaches and the black-hole technique and its cost. Claude opens every URL Neon cites. Neon gets 10 approved domains plus web search and cites only pages it saved. |
| F5 | The user runs a benchmark page on the desktop (RX 9070 XT) and the laptop (Yoga Pro 7) and saves its JSON; Claude's headless Edge run is a smoke check only. Claude's sessions run on the laptop. |
| F6 | Recordings: an in-page 8 s canvas capture (`captureStream` + `MediaRecorder`) made in the user's foreground desktop run, about 1–2 MB each. Screenshots: Claude's headless run, fixed seed and camera, 1400 px wide. |
| F7 | `prototypes/graph-styles/` is its own Vite + plain TypeScript project with a shared `common/` (loader, interaction layer, bench) and one module per style behind the interface Phase 9 lifts into the app; `prototypes/` gets an AGENTS.md Map row. |
| F8 | Pass targets: desktop medium ≥ 60 fps median and ≥ 45 fps 1 % low, large ≥ 30 fps or the style states it stops at medium; laptop medium ≥ 30 fps at a reduced setting; the loop sleeps when idle. A style that misses stays in the gallery, marked failing. |
| F9 | `prototypes/` is deleted in Phase 9's last commit; the gallery, bench results and research stay in `docs/research/`. |

## 2026-12-21 — Neon's review of the Phase 8 plan

Isolated hand-off `handoffs/2026-12-21-phase-8-plan-review/`. No denied actions; `handoff verify` clean.

| # | Neon's point | Verdict | Reason |
|---|---|---|---|
| P1 | The style interface assumes 3d-force-graph owns the scene, loop and picking, so it can't host cosmos.gl, instanced shader styles or a lensing pass without a Phase 9 redesign | ACCEPT | Styles are renderer adapters: `mount`, `setData`, `setState`, `update`, `resize`, `pick` (on undistorted positions), `flyTo`, `setQuality`, `getStats`, `dispose`. The shared layer owns data, input, search and state. |
| P2 | The research hand-off's network is unverified; several domains are bot-gated; no cache path, output schema or Lantern constraints in the brief | ACCEPT, **refines F4** | A probe comes first and is recorded; the domain list becomes `github.com`, `api.github.com`, `raw.githubusercontent.com`, `*.github.io`, `threejs.org`, `tympanus.net`, `obsidian.md`, `registry.npmjs.org`; bot-gated sites (Dribbble, Behance, Shadertoy, Observable, npmjs.com) go to Claude; cache under the hand-off's `cache/`; schema and constraints in the brief. If nothing fetches, Neon stops and Claude does that half. |
| P3 | rAF is vsync-capped, a flat 10 s run mixes compile, settling and steady state, Edge's heap is rounded and VRAM invisible | ACCEPT, **refines F8** | Timed load and settling, 2 s warm-up, a 10 s scripted orbit scored on P50 / P99 frame time; refresh rate, DPR, `renderer.info`, preset and user agent recorded. F8 reads as P50 ≤ 16.7 ms / P99 ≤ 22 ms (desktop) and P50 ≤ 33.3 ms (laptop). Recording is a separate run. |
| P4 | `clusters_of` is O(N²) (0.33 s at 500 nodes, minutes at 10,000); pure power-law has no communities; the desktop lacks the git-ignored large file | ACCEPT | Planted communities with hubs, bridges and summary leaves; `clusters_of` on small and medium, planted clusters numbered and named by `build_graph`'s rules on large. The bench is one self-contained HTML file with the fixtures inlined, so the desktop needs no repo. |
| P5 | Idle sleep vs. animated styles; `renderer.info` misses extra contexts; Scope says no `app/` while step 1 writes `app/fixtures/`; light mode untested | ACCEPT | Sleep: when hidden, or when motion is reduced or the style is static and nothing moved for 2 s; off in the bench. Smoke test counts WebGL contexts. Scope narrowed to `app/src/` and `app/src-tauri/`. Each style gets a light-mode look from Classic light, or is marked dark-only, with screenshots in both. |

## 2026-12-21 — Neon's Phase 8 research

Isolated hand-off `handoffs/2026-12-21-phase-8-research-styles/` (visual styles and prior art, F4). No denied actions; `handoff verify` clean. Merged with Claude's half into `docs/research/graph-visuals.md`.

| # | Point | Verdict | Reason |
|---|---|---|---|
| R1 | 13 visual styles, 16 prior-art projects, 64 saved sources, licences flagged (GPL, AGPL, ELv2, unlicensed marked no copy) | ACCEPT | Claude re-opened every source: all exist, licences and star counts match. Corrected: constellation-journal's 365 stars are fixed, not a cap; cygnostik/orrery uses JPL approximations, not "deterministic Keplerian angles"; Hypernovum's height follows links only in its fallback mode; second-brain-3d's "dark-only" isn't stated (dropped); Neomas's site shows no graph view. Unverified version pins dropped. |
| R2 | Network probe: `curl.exe` can fetch but can't write files in the sandbox; Neon saved stdout with its write tool; `read_url_content` isn't in its toolset; Codrops is behind a Cloudflare challenge | ACCEPT | Recorded for later research briefs: allow `write_file` saving, expect Cloudflare on Codrops. |
| R3 | `handoff land --remove` copied only RESULT.md: the git-ignored `cache/` wasn't seen as changed, and the snapshot was deleted with it | NOTE | Waymark gap: a git-ignored `may_write` path never lands. No harm here (Claude re-opened every source, F4), but a future brief that needs its cache back must not ignore it, or land without `--remove` and copy it first. |
| R4 | Neon's top 6: constellation, neural, lantern festival, galaxy, black hole, topographic archipelago | ACCEPT, as the proposed shortlist | Same six from Claude's side; three work in light mode, three are dark-only. Goes to the user at Stop 1. |

## 2026-12-21 — Phase 8 Stop 1

| # | Decision |
|---|---|
| F10 | Shortlist approved by the user, all six: neural, galaxy, black hole, lantern festival, constellation, topographic archipelago (`docs/research/graph-visuals.md`). |
| F11 | Prototype installs approved, into `prototypes/graph-styles/node_modules/` only: `three` 0.188.0, `3d-force-graph` 1.81.5, `d3-force-3d` 3.0.9, `@cosmos.gl/graph` 3.6.2, `vite` 8.4.5, `typescript` 7.1.2, `playwright-core` 1.66.1. |

## 2026-12-21 — Neon's review of the Phase 8 prototypes (step 5)

Run through the usage-limit hand-off (`gemini-handoff`, `.handoff/CLAUDE-HANDOFF-20261221-phase-8.md`), not as the isolated hand-off the plan names: Neon worked in the main checkout. Its changes were checked to touch only `prototypes/graph-styles/src/` and the gallery screenshots (`vault/`, `app/src/`, `app/src-tauri/`, `tools/build_graph.py` untouched); Claude reviewed the diff, rebuilt, and re-ran the smoke checks (36/36).

| # | Neon's point | Verdict | Reason |
|---|---|---|---|
| N1 | Neural's light-mode dendrites rendered near-black | ACCEPT | One uniform line colour and opacity for all dendrites, plus a small overlay for the focused note's links; the new screenshot reads as pale ink. |
| N2 | Hot-path costs: Neural rewrote every dendrite colour on each hover (the bench hovers every 500 ms) and scanned all links; Black hole rebuilt its focus geometry every frame; Constellation's bench orbit recomputed the home box per frame; `pick()` allocated per node | ACCEPT | Overlay plus a per-node link list; a reused dynamic buffer; precomputed orbit speeds; the stored home; an allocation-free pick loop. These would have skewed P99 in the bench. |
| N3 | The bench dialog and its scrim stayed over the canvas while scoring; `layoutMs` took the wrong key; no `finally` | ACCEPT | The dialog closes during runs with progress in the status line; the exact layout key is recorded (null for analytic layouts); `try/finally`; blob URLs revoked; a laptop verdict added. |
| N4 | Baseline's By group used clusters; the lens drew a phantom horizon when behind the camera; Galaxy spun its starfield, blew out its nebulae and ignored By group; Lantern updated hidden embers; Topographic built its terrain twice, had a hard slab edge and clipped the near island | ACCEPT | All fixed; screenshots regenerated and checked. |
| N5 | `uPixel` not set on HiDPI until a quality change; a drag didn't cancel fly-to; rapid style switches could mount two styles; unbounded `dt`; spread over all dates; recorder re-entrancy | ACCEPT | All fixed; the switch guard disposes a mount that lost the race. |
| N6 | Phase 9 notes: cosmos.gl unused; black-hole stars don't group by cluster; lanterns are small at the home camera; topo headlamp shading and nearest-cell pin heights; `contexts.ts` keeps lost contexts | NOTE | Carried to Phase 9. cosmos.gl stays installed but unused in Phase 8 (the 10,000-node styles build without it; their speed is for the bench to show). |

## 2026-12-22 — Phase 8 Gate 2

| # | Decision |
|---|---|
| F12 | All six styles go into Phase 9: neural, galaxy, black hole, lantern festival, constellation, topographic archipelago. Claude suggested four (without lantern festival and topographic); the user chose all six. |
| F13 | Phase 8 closes without the F6 recordings: every style can be watched live in the bench page. |
| F14 | The desktop bench ran in Firefox 162, not Edge. It is accepted for F8 (P50 6.2 ms against 16.7 ms); Phase 9 confirms frame times in the app itself (WebView2). |

## 2026-12-22 — Phase 9 decisions (made by Claude, the user away)

The user ran `/lantern-next` with "im going to be gone so do everything automatically with help from gemini 4 neon". So there was no grill: Claude answered its own questions, and both gates are pre-approved (E0). Any row can be overturned.

| # | Decision |
|---|---|
| E0 | The user's message is the approval for Phase 9's Gate 1 and Gate 2, given in advance. It doesn't cover pushing, `vault/raw/`, or deleting anything git can't restore. |
| E1 | Default style: Neural. It's the first image in the brief ("notes as neurons firing in a brain"), works in light and dark, and shows clusters and links. |
| E2 | Every style must look right at 1, 3 and 15 pages: the real graph has 3 today. |
| E3 | `3d-force-graph` goes; today's look isn't kept as a seventh style. It was the least smooth in both benches, and Neural and the flat map cover its uses. |
| E4 | The 2D fallback is its own style on Canvas 2D, so it also works where WebGL doesn't. |
| E5 | Dark-only styles (Galaxy, Black hole) keep a dark canvas in light mode with a note, as Aurora does. |
| E6 | Quality: Auto starts at High (both machines hold it), steps down over a 24 ms median, and remembers. A chosen preset steps down only over 33 ms and only for the run. "Keep" pins it. |
| E7 | Data is sorted by `created`, so the timeline is a draw range in every style. |
| E8 | A missing `created` falls back to `updated`; `graph.json` stays version 1. |
| E9 | Withdrawn while building: the layout is cached for the run only. It settles at once at today's size and in about 2 s at 1,500 pages, so a saved copy isn't worth its invalidation rules yet. |
| E10 | The loop drops to 30 fps after 20 s without input. Always-moving styles would otherwise keep the GPU busy all day. |
| E11 | Glassmorphism gets an opaque `--graph-bg`: bloom needs one. |
| E12 | The list view is a table in place of the canvas; the Pages list beside the graph stays and collapses. |
| E13 | Focus mode is in the window, not OS fullscreen. |
| E14 | Suggested themes: Neural–Material 3, Galaxy–Aurora, Black hole–Classic, Lantern festival–Glassmorphism, Constellation–Bauhaus, Topographic–Neumorphism, Flat map–Classic. Suggestions only. |
| E15 | Left out: shortest path, minimap, cluster collapse, first-person camera, filters. None is in the brief's Phase C list. |
| E16 | Neon fixes the three weak-spot styles and reviews the plan and the code. |

### Neon's plan review (handoffs/2026-12-22-phase-9-plan-review/)

| # | Point | Verdict |
|---|---|---|
| E17 | The 30 fps idle cap would read as slow frames, and 22 ms trips on one missed frame at 90 Hz | Accepted: throttled frames and the first second aren't judged; the limit is 24 ms or 1.4 times the screen's own gap. |
| E18 | A draw range alone isn't enough: instance counts, tree order, pulses, picking, focus | Accepted: the cut is nodes and links in `ViewState`; every style has a `cut()`; the terrain is raised again from the shown notes. |
| E19 | 0 to 15 pages break the styles | Accepted: no style is mounted for an empty graph, and each style is checked and tuned at 1, 3 and 15 pages. |
| E20 | Focus reloads rebuild the graph; mount and dispose race; context loss; the layout cache key | Accepted: an unchanged graph isn't rebuilt; the engine waits a tick and checks before mounting; loss listeners go before disposal; the saved cache is gone (E9). |
| E21 | Dark tokens: drop `:root` from the theme selectors so a wrapper can be dark | Partly: the values are looked up in the stylesheets instead, so no theme file changes; labels take the style's own colours. |
| E22 | Undefined: where `created` comes from, what picks do, `Esc` order, key guards, the worker file | Accepted: all written into the plan. |

### While building (Claude)

| # | Decision |
|---|---|
| E23 | Black hole: names and clicks go through the same bend as the picture, so they land on the stars as drawn (P1 had them on the unbent positions, which put names inside the black centre). |
| E24 | Each style frames the whole graph at the window's own shape, and frames it again when the window changes, until the camera is moved. Galaxy and Black hole start inside their outer arms once a graph is big (hundreds of pages). |
| E25 | The style panel stands beside the map, not over it, when there's room: the style being chosen stays in full view. |
| E26 | The app may write lines to its own log (`log_line`), escaped and cut at 300 characters. That's a seventh command in the app's allow-list; it can't name a file. |
| E27 | Under 400 pages the glowing styles glow less and Black hole has a smaller disc: a small graph is seen from close by. |
| E28 | The timeline is a bar under the map, not a panel over it: at 900 × 600 it covered the legend and the zoom buttons. |

### Neon's style polish (handoffs/2026-12-22-phase-9-style-polish/)

| # | Point | Verdict |
|---|---|---|
| E29 | Seven fixes: lantern framing and glare, topographic sea and relief, black-hole glare, constellation rings, galaxy dust | Accepted, all seven, after looking at every style at 1, 3, 15 and 1,500 pages (Neon's sandbox couldn't take screenshots). One addition by Claude: larger stars in Black hole on a small graph, where an unlinked page was a speck. |

### Neon's code review (handoffs/2026-12-22-phase-9-code-review/)

Each accepted bug got a test that failed before its fix, except where noted.

| # | Point | Verdict |
|---|---|---|
| E30 | An open timeline goes wrong when the vault loses its first day; `N` then throws | Accepted: the day is worked out from the data on each read (`dayIn`), and an empty list is guarded. |
| E31 | Opening a page the timeline hides never moves the camera | Accepted: ending the timeline flies to the open page. |
| E32 | A style left while it's being built keeps its graphics context until the layout is done; `dispose()` can throw | Accepted: it is thrown away at once, and a late layout stops there. No abort signal: the check after the layout does the same. |
| E33 | Frames over 250 ms never lower the quality; a hidden or busy start spoils the screen measurement | Accepted: up to 1 s counts as a slow frame, a hidden start is measured again (no test), and the measurement uses the shorter gaps. |
| E34 | `log_line` could pass for the app's own lines, or flood the log | Partly: lines start with `page:` and stop at 500 a run (the cap has no test). No closed list of events: it's a local log. |
| E35 | No names when zoomed in on a corner of a big graph; layout read every frame; Black hole's highlighted links can vanish | Accepted. The vanishing links were fixed from the code, without a test. |
| E36 | Keyboard focus lost when a button removes itself; Show summaries missing from the list; a repeated name not announced; no way to retry 3D | Partly: all fixed, with **Try again** on the notice. Rejected: Show summaries in a narrow window with a page open, where closing the page brings it back. |
| E37 | Tests that pass with the feature broken | Accepted: camera flights, kept quality, a window in the background, frames that weren't measured, and different created and updated dates. |

Claude's own review found two more: a page opened from search left the highlight on the page the keyboard was on, and
Galaxy and Black hole pushed pages off the map beside the style panel.

### Closing Phase 9 (Claude)

| # | Decision |
|---|---|
| E38 | No Phase 10. The brief's Phase C is built, and what's left needs the user's eyes or the desktop, not more building. The ideas in E15 stay unplanned until the user asks for one. |

## 2026-12-22 — Phase 10: the Extreme preset and realistic graph styles

From the user's brief (`docs/research/phase-10-brief.md`) unless marked *Claude*, which wait for Gate 1.

| # | Decision |
|---|---|
| X1 | E38 is reopened: there is a Phase 10. The brief also replaces parts of the Phase 8 and 9 style designs: fixed positions, links as 1 px lines, pages as glowing balls, presets checked by name, and the ray-march limit in `graph-visuals.md`. |
| X2 | *Claude:* one renderer, three.js `WebGPURenderer` with TSL shaders, on WebGPU or its own WebGL2 backend. Measured in the packaged app without browser flags (`graph-realism.md`). Own WebGL2 was faster in the test, mostly because of one replaceable pass; the ready-made temporal, occlusion and motion-blur passes decided it. |
| X3 | *Claude:* styles use compute only for plain buffers, so the fallback runs the same code. |
| X4 | *Claude:* pages and cords share one solver on the CPU, with small sub-steps. Decoration is on the GPU. |
| X5 | *Claude:* Galaxy's pages turn together with the arms; only the decoration stars orbit faster inside. Otherwise clusters would shear apart and the map would stop being learnable. |
| X6 | *Claude:* Black hole bends light through a precomputed table instead of a ray-march, so High and up get the real picture. |
| X7 | *Claude:* the renderer lives across style switches and styles are scenes on it (see X15). The old style stays on screen until the new one is ready. |
| X8 | No new dependency, asset file or CSP change is needed. |
| X9 | The user's approval is needed at Gate 1, at the look check on Lantern festival, and at Gate 2. Unlike Phase 9 (E0), none is given in advance. |

### Neon's plan review (handoffs/2026-12-22-phase-10-plan-review/)

| # | Point | Verdict |
|---|---|---|
| X10 | The CPU solver is too heavy; cap cords at 2,000 points, far cords on the GPU, catch up 2 steps | Partly: 2 steps and GPU far cords accepted, and the 1,500-page budget is now tested. The cap is 12,000, not 2,000: measured at 5.7 ms a frame on the laptop with cords at half rate. |
| X11 | Drawing paper, flames and cords after the upscaling breaks depth; wrong order of passes | Accepted: everything with a velocity is in the main pass, and depth of field runs before upscaling. Motion blur stays after it. |
| X12 | The test left out the other effects, page-reading particles, 4K and the fallback | Accepted: tested the same day. The whole chain draws the same on both backends; steady 4K is measured on the laptop; the desktop runs it at Gate 1. Three browsers at a time, each checking its backend. |
| X13 | Correcting colours backwards through the tone curve holds at one brightness only | Accepted: each style names a neutrally lit part at middle brightness, and the test samples there. |
| X14 | Moving homes trail, orbits shear clusters, the lens doubles images, flights miss moving pages | Accepted, all four. |
| X15 | One permanent renderer clashes with the Flat map and List; `animated` can't be fixed | Accepted: the renderer lives across style and preset switches, and goes when the map does. |
| X16 | Going back up in resolution would swing; "Keep Extreme" undefined; missing panel note, timer fallback, still births; 1,500 different neurons | Accepted, except the neurons in part: 24 shared shapes, and up to 15 pages each get their own, because small graphs are seen from close by. |

### Neon's four pieces (handoffs/2026-12-22-phase-10-erosion/, -light-bending/, -neuron-shape/, -engraved-atlas/)

| # | Piece | Verdict |
|---|---|---|
| X17 | Neuron shapes (`neuron.ts`) | Accepted as built. Looked at in the running app at 3, 15 and 1,500 pages. The brief left out what a spine needs to bend with its branch, so our worker finds the nearest point of the skin for each. |
| X18 | Light-bending table (`bend.ts`) | Accepted. Its tests compare it with their own step-by-step path of light: worst error 0.34 %. The shader must fold the angle at the closest point, as `along` does. |
| X19 | Erosion (`erosion.ts`) | Accepted on numbers: 0.72 s at 512, pages within 0.002 of their height. Known limit: tight clusters stay smoother than lone islands. How it looks is judged with Topographic. |
| X20 | Engraved atlas (`atlas.ts`) | Accepted on reading and on its compile tests. Very thin strokes must be widened to a pixel and paled by the caller. How it looks is judged with Constellation. |

### While building Neural

| # | Decision |
|---|---|
| X21 | An impulse gives a cell a share that shrinks with its number of links. With a fixed share, well-linked cells fired without pause and never went dark. |
| X22 | In light mode the light inside a branch is nearly neutral, not amber. Amber turned blue stain brown, and colours have to match the legend. |
| X23 | Ambient occlusion is built now (High and up), for styles whose surfaces touch. Lantern festival doesn't use it. |

### While building Black hole and Galaxy

| # | Decision |
|---|---|
| X24 | Low and Medium use the same bending table as High and up, not the old cheap lens. It costs 1.4 ms at Low, and one way of bending means names and clicks agree everywhere. The disc is thin there, and has thickness from High. |
| X25 | A page is a young star with its own tilted disc of dust, not a cloud of gas. The cloud looked like a glowing ball. The disc's dust carries the colour. |
| X26 | Speed is measured on steady frames after a warm-up. The first frames run on a cold graphics card and gave figures up to twice too high. |
| X27 | Galaxy's gas is drawn in the full picture, not in a separate half-size pass as planned. High and Ultra already draw at 80% and rebuild the rest; Extreme draws in full and only shrinks when it falls behind. It meets the laptop's targets, and a second small pass would blur the dust lanes. |
| X28 | A page's link threads share a fixed amount of light once it has more than nine links, in Black hole and Galaxy. A fan of fifty full-strength threads hid the page. |

### While building Topographic

| # | Decision |
|---|---|
| X29 | Routes run on a coarse map (96 by 96) and only for the page in focus. The sea is cheap, climbing is dear, so boats go round islands. A route can be longer than the straight line; its ends still show what is linked. |
| X30 | The anti-aliasing's depth threshold follows the size of a page in every style. It's a share of the camera's range, so in a wide scene it was thicker than a tower, and thrown pages left specks behind. |
| X31 | Picking and the clear-view search know how slim a page is (`slim`). A lighthouse is 0.4 as wide as it is tall; with a full ball, the tower in front took the click. |
| X32 | A light that moves across a still surface is its own object, with its own depth and motion. Painted into the sky, the meteor was wiped by the anti-aliasing, which takes it for noise. |
| X33 | Constellation turns only a little (about 14 degrees). It is a sky seen from one place, or a sheet on a desk; `rig.round` is the limit, and the other styles have none. |
| X34 | On the atlas the pigment is worked out from the paper's colour, so that the legend's colour is what the eye sees. What two thin coats can't reach is mixed paler, which keeps its hue. Within 8 degrees on paper, 12 at night. |
| X35 | The test for a lost graphics device tells three.js about the loss itself. three.js ignores a device that was destroyed on purpose, so the old test could only pass on WebGL. |
| X36 | The test page's `open()` refuses options it doesn't know. A misspelt one was ignored, and four styles' speed tables were measured at the wrong size and in one mode. They are corrected; every laptop target still holds, after Galaxy's gas was made cheaper without a visible change. |

### Neon's code review (handoffs/2026-12-22-phase-10-code-review/)

| # | Finding | Verdict |
|---|---|---|
| X37 | A style given up during its build leaves graphics memory behind | Accepted, and it was worse than described: freeing it while the graphics card still compiled it also logged errors. It's now freed when its build ends. The new switch test found a second leak, a full-size picture per switch in the depth of field; fixed. |
| X38 | `animated` was false at Low and Medium | Accepted: every style moves at every preset, so all report it, and all drop to 30 fps after 20 s. The one still scene is Constellation's paper below High. |
| X39 | The rules for 10,000 pages weren't connected | Accepted: only pages near what the camera looks at bump into each other, and there are no simulated cords. A physics step went from about 3.4 to 1.3-1.9 ms with 7,230 pages drawn. |
| X40 | A page held while the timeline goes back before it stays held | Accepted: it's let go, and a test checks that the world comes to rest. |
| X41 | The lowered resolution carries over to the next style | Accepted: each style and preset starts at its best. "Keep Extreme" remembers its lowest step per style. |
| X42 | Floating specks aren't freed; `simulated` is never read | Accepted: they free their buffers with the style. `simulated` is gone from the table, because the specks run on the GPU at every preset. |
| X43 | Work and memory spent anew in every frame | Accepted: the far-to-near order, the lamplight map, the grid and Constellation's home view keep their buffers. |
| X44 | Planned tests are missing; "ready" came before the first frame | Accepted: clicks on moving pages, 24 switches plus 24 interrupted ones, identical pictures under Reduce motion, hue in both modes. "Ready" now follows the first frame. |
| X45 | An unknown page crashes the Flat map's `where`; reversed `smoothstep` edges are undefined | First half accepted. Second half rejected: the WGSL specification (https://www.w3.org/TR/WGSL/, 17.5, `smoothstep`) defines the falling curve. GLSL doesn't promise it, but on the laptop the WebGL2 fallback looked the same as WebGPU, side by side, in all six styles. |

## 2026-12-23 — Phase 11: a brain, and real constellations

Most decisions are the user's, in `docs/research/phase-11-brief.md`. These fill its gaps; the trials behind them are in `docs/plans/phase-11.md`.

| # | Decision | Why |
|---|---|---|
| Y1 | The brain is made from code, not from a mesh file. | The trial reads as a brain from every side. A mesh stays the fallback after two look rounds. |
| Y2 | Cells on the far side dim, and a very faint surface shows at edges and folds. | Without that, 200 loose cells don't read as anything. |
| Y3 | Styles get the whole graph beside the visible one, and lay out all of it. | Hiding summaries or moving the timeline then can't move a page or flip a shape. |
| Y4 | Brain regions are grown by replaying the pages oldest first. | Arranging from scratch moved half the brain at some additions; replaying moved nobody in 1,282 of 1,300. |
| Y5 | Constellations are given out by the same replay: aim for a figure on reaching a band, take it once there are enough pages. | The brief's order by oldest page, applied to today's sizes, moved 91 clusters that hadn't grown. This keeps its aim: a cluster changes only when it grows. |
| Y6 | The legend reads "Orion · salt-ferry" with the cluster name in the stronger type; styles hand over the names through an optional `notes(whole)`. | The brief's wording, and the engine still never names a style. |
| Y7 | The Chinese figures are CC BY-SA, not BSD, so they go in their own module and wait for the user's yes. | Stellarium, where they come from, says so. |

### Neon's plan review (handoffs/2026-12-23-phase-11-plan-review/)

| # | Point | Verdict |
|---|---|---|
| Y8 | A cluster that books Orion at 16 pages keeps it from one with 50 | Accepted: aiming no longer locks a figure (tested: the 50-page cluster gets Orion). Taking whatever fits at 15 pages is rejected: only two figures have 15 stars, so Orion would never appear. Swapping a stand-in for a real figure stays: without it, 11 of 88 large clusters got a Chinese figure while real ones were free. |
| Y9 | Toggling summaries rebuilds everything, resets the camera and rescales | Accepted: results are kept per `whole`, bounds come from it, the camera stays. Giving hidden pages a place in the physics is rejected: their stars don't move, so they're drawn as scenery. |
| Y10 | Switching to more places at 2,500 pages moves everyone; a full region overflows; old dates reshuffle | Accepted: places are split where they are, and a full region shifts early. Old dates are documented and measured. |
| Y11 | Look-alike Chinese figures, the forming shot's once-per-run flag, pages flying in on the timeline, engraved names, ropes, far-side clicks | Accepted, all in the plan. |
| Y12 | The layout costs more than the 0.5 s allowed; names block the window; the surface and bundles threaten the frame times | Partly: the brain's layout replaces a force layout that already takes about 2 s, and giving out figures took 29 ms at 12,000 pages and 400 clusters. Keeping results and a coarser surface are accepted; frame times are measured at the shape check. |
| Y13 | Tests that a sphere would pass, and other missing tests | Accepted, listed under Tests. |

### While building, up to the shape check

| # | Decision | Why |
|---|---|---|
| Y14 | Brain cells lie on the folds, 0.8 mm above a firmer, jelly-like surface, instead of under a very faint one (changes Y2). | With 200 cells a faint surface showed no folds, and cells under it looked veiled. The user judges this at the shape check. |
| Y15 | Pages only get places that can be seen from outside; the inner walls between the halves stay empty. Cells are smaller than off the brain and their branches lie flat. | Cells on the inner walls couldn't be reached and showed through; upright branches made a hedgehog of it. |
| Y16 | Folds are the zero lines of random waves of one length. | The first folds were broad lumps; these are narrow and winding. |
| Y17 | `BRAIN_FROM` stays 200. | Compared at 150, 200, 300 and 400 pages (`docs/research/graph-shapes/check-threshold.png`): 200 already reads as a brain. |
| Y18 | A figure's pages are bright stars, a cluster's other pages small and dim; on the sheet only the figure is washed with colour. No two pages touch in the layout. | At 19 clusters the loose pages drowned the figures, and stars closer than their size were pushed up to 28 units out of place by the physics. |
| Y19 | A link's two middle points are worked out once (`tracts.ts`): under 16 mm it stays on the surface, over 46 mm it runs through its two regions' gates, and between the halves through one middle place. | Links between the same regions then share a path like tracts do, and nothing is simulated. |
| Y20 | Two pages never push each other further apart than their homes are (`physics.ts`, every style). | On the brain, close neighbours counted as overlapping and shot up to 26 mm off it on opening. |
| Y21 | The brain's surface carries each region's colour faintly and a line where regions meet; by day it's paler than the tissue behind it. | Cluster colours repeat after 8, so neighbours could look like one region; and the light brain had no outline. |
| Y22 | At most 1,200 background cells, drawn only on the near side; the far side's pages use the plainest shape. | The background cells alone were 1.8 million triangles, more than all the pages. |
| Y23 | A style may offer `captions()`: names for parts of its picture. The engine writes them only where pages' names leave room, and only once the part is 44 px large. Constellation uses it at night; by day its names are engraved in the sheet (`lettering.ts`). | The brief's quiet label, without the engine knowing a style, and never over a page's name. |
| Y24 | A real link is an arc and a figure's line is straight, in both modes; both show when they join the same two stars. | They can be told apart by shape, not by colour alone. |

### Neon's code review (handoffs/2026-12-23-phase-11-code-review/)

| # | Finding | Verdict |
|---|---|---|
| Y25 | The brain crashes when one page of 200 or more is visible | Accepted, with a browser test: one visible page of 250, without links. |
| Y26 | Leaving Neural while the brain is being worked out goes on building on a renderer that's gone | Accepted: a style given up stops after each wait. |
| Y27 | Going up to Ultra or Extreme loses the forming shot for good; skipping it draws one wrong frame and undoes a grab | Accepted. A camera that nobody moved now goes home after a change of preset, so in every style with an opening shot that shot plays then, if it hasn't yet. A skipped brain is whole before the touch counts. |
| Y28 | A cluster on a Chinese figure can get stuck on a two-star real one | Accepted, though not as described: it can't happen from 15 pages on, but it did below that, in 36 of 1,200 random runs, and the line above had the same fault. A cluster on too small a real figure now takes the first of a larger size that comes free and that it has the pages for. Figures change at most 3 % more often. |
| Y29 | The Plough and other look-alikes are among the Chinese figures; some stars have no line | Accepted: a Chinese figure goes when 60 % of its stars belong to one real figure, however large that is. 144 are left of 182, and 120 clusters still need no invented one. |
| Y30 | A cluster of one page is drawn dim | Accepted: it's a star like the others. |
| Y31 | The legend works out the whole sky while rendering; scattering could go on for ever | Rejected, measured: the drawing needs the same sky, which is worked out once and kept, so the legend adds nothing. It takes 20 ms at 1,500 pages and 0.57 s at 10,000 in 400 clusters. 10,000 pages in one cluster take 0.52 s, now tested: each page shrinks until it fits. |
| Y32 | Work on every hover and frame; two places with one name share a label | Accepted: the sheet is tinted only when pages come or go, places go by number, and waves of firing make no arrays. |
| Y33 | Change vault empties the demo, `--demo 0` gives 1,500 pages, missing tests | Accepted. The packaged test now starts `--demo` without `--test-mode` and with a `--vault` it has to ignore. |
| Y34 | A brain without links gives the GPU empty buffers | Accepted; Y25's test covers it. |

### Gate 2

| # | Decision | Why |
|---|---|---|
| Y35 | Neural's targets at 1,500 pages on the laptop are 4 / 11 / 12.5 / 19 / 28 ms, Low to Extreme. | Measured 3.7 / 11.1 / 11.9 / 18.9 / 27.0; the brain adds a see-through surface and the bundles. Approved by the user with Gate 2, instead of cutting visuals. |
| Y36 | GitHub's Lantern is public, from the local branch `public`: the same commits with the vault's notes, their pages and the graph made from them never in its history. `main` keeps everything and isn't pushed. Replaces R1. | The user asked for a public repo with those files removed first. New work reaches `public` by cherry-picking commits that don't touch the vault's content; `tools/hooks/pre-push` refuses the rest. |
