---
status: done
---
# Phase 2 — Claude export importer

Turn a Claude.ai data export into one raw markdown file per conversation in `vault/raw/claude/YYYY/MM/`, append-only across re-runs. Decisions from the grill are numbered G1–G9, and Neon's plan-review verdicts are logged alongside them in `docs/decisions.md`.

## Scope

- `tools/import_claude.py`: standard library only (Python 3.14 is installed).
- Reads only `conversations.json` from the export. `users.json`, `projects.json` and anything else in the export are ignored (G9).
- Writes new files only; never edits, renames or deletes an existing file.
- Never commits. Claude commits an approved import (G7).
- Out of scope: ingesting into the wiki (Phase 3), other importers (Phase 6), projects and project knowledge files.

## Who may write to raw/ (G1)

`AGENTS.md` gets an exception: `tools/import_*.py` may add new files to `vault/raw/`, but only in a real run that follows a dry run you've seen and approved. Files written that way count as your original material. Claude still never writes raw files by hand. The deny rules in `.claude/settings.json` and the pre-commit hook in `tools/hooks/pre-commit` stay as they are; both allow new files.

Once an imported file is committed it is permanent, including any redaction (see Secrets). The dry run is the checkpoint for getting it right.

## Input

```bash
python tools/import_claude.py <export> [--dry-run] [--vault vault]
```

`<export>` is the emailed zip (read in place with `zipfile`), the unzipped folder, or `conversations.json` itself (G5). `--vault` defaults to `vault` relative to the repo root.

Expected shape of `conversations.json` (no real export is on this machine yet, so this is from the documented format and gets checked on your first dry run): a list of conversations, each with `uuid`, `name`, `created_at`, `updated_at` and `chat_messages`. Each message has `uuid`, `sender`, `created_at`, `text`, and optionally `content` (blocks of type `text`, `thinking`, `tool_use`, `tool_result`), `attachments` (`file_name`, `extracted_content`) and `files` (`file_name`).

Tolerance:
- A message's `content` blocks are used when the list is non-empty; otherwise its `text`.
- A missing or null `name` gives the title `untitled`.
- `sender` `human` is shown as **You**, `assistant` as **Claude**, anything else as the raw value.
- An unknown block type becomes one line, `> [unsupported block: <type>]`, so nothing disappears silently.

Validation: before writing anything, the whole export is parsed and every message checked for `uuid`, `sender` and `created_at`. Any failure stops the run with an error naming the conversation, and nothing is written (G5).

## Output

Path: `vault/raw/claude/<YYYY>/<MM>/<YYYY-MM-DD>-<slug>-<id8>.md` (G3).
- Date, year and month come from the file's first message, in UTC.
- `slug` is the redacted conversation title lowercased, non-alphanumeric runs replaced by `-`, trimmed to 60 characters; `untitled` when empty.
- `id8` is the first 8 letters or digits of the conversation `uuid` (other characters are dropped, so an export can't steer a path outside the folder).
- If that path is taken (a continuation on the same day as its previous file), add `-2`, `-3`, … before `.md`. An existing file is never overwritten.

Header values are written as JSON strings, which are valid YAML double-quoted strings, and read back with `json.loads`, so titles with colons, quotes or newlines round-trip exactly.

```markdown
---
source: "claude-export"
title: "Sleep schedule ideas"
conversation_id: "a1b2c3d4-…"
first_message_id: "…"
last_message_id: "…"
first_message_at: "2026-11-23T09:14:00Z"
last_message_at: "2026-11-23T10:02:00Z"
continues: "raw/claude/2026/11/2026-11-20-sleep-schedule-ideas-a1b2c3d4.md"
---

## You · 2026-11-23 09:14 UTC

How should I…

> **Attachment: notes.txt**
> extracted text, quoted line by line

## Claude · 2026-11-23 09:15 UTC

> used web_search: {"query": "…"}

Here's what I found…
```

`continues:` appears in continuation files only, as a vault-relative path with `/` (AGENTS.md path rule).

Content rules (G2):
- Your messages and Claude's replies are kept in full under `## You` and `## Claude` with timestamps.
- Attachment `extracted_content` is quoted under its message; a file with no extracted text gets one line naming it.
- Each `tool_use` becomes one line: `> used <name>: <input>`, the input as compact JSON on one line, cut to 120 characters with `…`. `tool_result` content is dropped.
- `thinking` blocks are dropped. Conversations with no messages are skipped.

## Re-runs and continuations (G4)

- Existing state is read from the headers of the files already in `vault/raw/claude/`; there is no separate state file.
- The newest existing file for a conversation is the end of its `continues:` chain: the file no other file continues. Timestamps only break a tie if the chain is broken.
- For each conversation, messages are sorted by `created_at`, then by their order in the export. New messages are those after the message whose `uuid` is the newest existing file's `last_message_id`. If that ID is no longer in the export, new messages are those with `created_at` after `last_message_at`.
- Edited or branched messages carry a later date, so they land in the continuation in time order.
- New messages go into a new file dated by its own first message, with the current title and a `continues:` path to the previous file. No new messages, no file.

## Secrets (G6)

Redaction runs over everything that reaches the file: the title, message text, attachment text and tool inputs. Matches are replaced with `[REDACTED:<kind>]`:

| kind | pattern (sketch) |
|---|---|
| `api-key` | `sk-` or `sk_live_` / `sk_test_` followed by 20+ key characters |
| `github-token` | `ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, `github_pat_` followed by key characters |
| `aws-access-key` | `AKIA` followed by 16 uppercase letters or digits |
| `google-api-key` | `AIza` followed by 35 key characters |
| `slack-token` | `xox[abprs]-` followed by key characters |
| `jwt` | three base64url segments starting `eyJ`, separated by `.` |
| `bearer` | `Bearer ` followed by 20+ token characters |
| `private-key` | `-----BEGIN … PRIVATE KEY-----` through the matching `END` line |
| `assignment` | `password`, `passwd`, `api_key`, `apikey`, `access_token`, `secret_key` or `client_secret`, then `:` or `=`, then a single value of 8+ non-space characters |

Bare words like "token" or "secret" in prose never match; only the shapes above do. The dry run lists each redaction with the conversation title and the line it was on, with the secret already replaced by `[REDACTED:<kind>]`, which names the kind. The line is cut to 100 characters starting just before the first redaction, so the marker is always visible. The secret itself is never printed.

## Report

Dry run and real run print the same report: one line per file (`new` or `continues`, path, message count), then each redaction, then totals for new files, continuation files, unchanged conversations and skipped empty conversations. A real run then writes the files and writes their absolute paths, one per line, to the file given by `--written <file>` (G5). An export whose messages have a shape the importer doesn't expect stops the run, naming the conversation, before anything is written.

## Committing an import (G7)

After you approve a dry run, Claude runs the real import with `--written`, then stages exactly those files with `git add --pathspec-from-file=<file>`, which avoids Windows command-length limits on large imports, and commits as `import | claude export YYYY-MM-DD (N files)`. No `log.md` entry: imports don't change the wiki.

## Files

| File | Change |
|---|---|
| `tools/import_claude.py` | new |
| `tools/tests/test_import_claude.py` | new; builds its fake exports in temporary folders |
| `AGENTS.md` | importer exception in the Vault section (G1) |
| `README.md` | add the importer and tests to the tree and a usage line |
| `docs/roadmap.md` | Phase 2 status |

## Tests (G8)

`python -m unittest discover tools/tests`, standard library only, each test on a fake export in a temporary folder and a temporary vault:

1. First import: expected files, names, folders and headers.
2. Re-running the same export writes nothing.
3. A later export with new messages creates a continuation with a vault-relative `continues:`, and the earlier file is byte-for-byte unchanged.
4. An edited message dated later lands in the continuation file.
5. Empty conversations are skipped; an untitled or null-named chat is named `untitled`.
6. Attachment text is quoted, tool calls are one truncated line, thinking is dropped, empty `content` falls back to `text`, and an unknown block type gets its placeholder.
7. Each secret pattern is redacted in titles, text, attachments and tool inputs; prose like "the token: a unit" is left alone; the report shows only redacted lines.
8. `--dry-run` writes nothing and reports the same counts as a real run.
9. A malformed export exits with an error and writes nothing.
10. Two chats with the same title on the same day get different names.
11. Zip, folder and `conversations.json` inputs produce identical output.
12. A continuation on the same day as its previous file gets a `-2` suffix, and a third gets `-3`.
13. A new message with the same `created_at` as the last imported one is not dropped.
14. A title with a colon, quotes and a newline survives the header round trip.

Added after Neon's code review:

15. Re-runs after several same-second continuations, and after a rename, write nothing.
16. JSON-quoted assignments (`"api_key": "…"`) are redacted in text and tool inputs.
17. A redaction late in a long line is visible in the report.
18. When `last_message_id` is gone from a later export, the timestamp fallback finds the new messages.
19. A timestamp with a UTC offset is filed by its UTC date.
20. An unexpected message structure stops the run with nothing written.
21. Notes without an importer header in `raw/claude/` are ignored, and a hostile conversation id can't escape the folder.

## Neon (G9)

Neon builds nothing in this phase. It reviews this plan (step 4) and the finished diff (step 8).

## Done means

- All 21 tests pass.
- A dry run and a real run against a fake export into a temporary vault behave as the report describes.
- If you have a real export: its dry run has been shown to you, and the real import runs and is committed only after your yes. If you don't have one yet, the real import waits and the phase can still close.
- Neon's code review is done, accepted points are fixed, and the tests pass again.
- `AGENTS.md`, `README.md` and `docs/roadmap.md` are updated.

## Roadmap entry

- [x] **Phase 2 — Claude export importer** · `done 2026-11-23`
  `tools/import_claude.py`, standard library only. One file per conversation in `vault/raw/claude/YYYY/MM/`. Re-runs are append-only: a continued chat gets a new dated file, never an edit. `--dry-run` flag. Tests run against a fake export.
