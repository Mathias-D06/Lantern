# Phase 2 — Claude export importer

Turn a Claude.ai data export into one raw markdown file per conversation in `vault/raw/claude/YYYY/MM/`, append-only across re-runs. Decisions from the grill are numbered G1–G9 and logged in `docs/decisions.md`.

## Scope

- `tools/import_claude.py`: standard library only (Python 3.14 is installed).
- Reads only `conversations.json` from the export. `users.json`, `projects.json` and anything else in the export are ignored (G9).
- Writes new files only; never edits, renames or deletes an existing file.
- Never commits. Claude commits an approved import (G7).
- Out of scope: ingesting into the wiki (Phase 3), other importers (Phase 6), projects and project knowledge files.

## Who may write to raw/ (G1)

`AGENTS.md` gets an exception: `tools/import_*.py` may add new files to `vault/raw/`, but only in a real run that follows a dry run you've seen and approved. Files written that way count as your original material. Claude still never writes raw files by hand, and the deny rules and pre-commit hook stay as they are.

## Input

```bash
python tools/import_claude.py <export> [--dry-run] [--vault vault]
```

`<export>` is the emailed zip (read in place with `zipfile`), the unzipped folder, or `conversations.json` itself (G5). `--vault` defaults to `vault` relative to the repo root.

Expected shape of `conversations.json` (no real export is on this machine yet, so this is from the documented format and gets checked on your first dry run): a list of conversations, each with `uuid`, `name`, `created_at`, `updated_at` and `chat_messages`. Each message has `uuid`, `sender` (`human` or `assistant`), `created_at`, `text`, and optionally `content` (blocks of type `text`, `thinking`, `tool_use`, `tool_result`), `attachments` (`file_name`, `extracted_content`) and `files` (`file_name`). When `content` is present it is used; otherwise `text`.

Validation: before writing anything, the whole export is parsed and every message checked for `uuid`, `sender` and `created_at`. Any failure stops the run with an error naming the conversation, and nothing is written (G5).

## Output

Path: `vault/raw/claude/<YYYY>/<MM>/<YYYY-MM-DD>-<slug>-<id8>.md` (G3).
- Date, year and month come from the file's first message, in UTC.
- `slug` is the conversation title lowercased, non-alphanumeric runs replaced by `-`, trimmed to 60 characters; `untitled` when empty.
- `id8` is the first 8 characters of the conversation `uuid`.
- If the target path already exists, the run stops before writing anything; a file is never overwritten.

File:

```markdown
---
source: claude-export
title: "Sleep schedule ideas"
conversation_id: a1b2c3d4-…
first_message_id: …
last_message_id: …
first_message_at: 2026-11-23T09:14:00Z
last_message_at: 2026-11-23T10:02:00Z
continues: 2026-11-20-sleep-schedule-ideas-a1b2c3d4.md   # continuation files only
---

## You · 2026-11-23 09:14 UTC

How should I…

> **Attachment: notes.txt**
> extracted text, quoted line by line

## Claude · 2026-11-23 09:15 UTC

> used web_search: "query"

Here's what I found…
```

Content rules (G2):
- Your messages and Claude's replies are kept in full under `## You` and `## Claude` with timestamps.
- Attachment `extracted_content` is quoted under its message; a file with no extracted text gets one line naming it.
- Each `tool_use` becomes one line, `> used <name>: <short input>`; `tool_result` content is dropped.
- `thinking` blocks are dropped. Conversations with no messages are skipped.

## Re-runs and continuations (G4)

- Existing state is read from the headers of the files already in `vault/raw/claude/`; there is no separate state file.
- For each conversation, new messages are those with `created_at` after the newest existing file's `last_message_at`. Edited or branched messages carry a later date, so they land here in time order.
- New messages go into a new file dated by its own first message, with the current title and a `continues:` line naming the previous file. No new messages, no file.

## Secrets (G6)

Before rendering, message text is scanned and matches are replaced with `[REDACTED:<kind>]`:

| kind | pattern (sketch) |
|---|---|
| `anthropic-key` / `openai-key` | `sk-` followed by 20+ key characters |
| `github-token` | `ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, `github_pat_` followed by key characters |
| `aws-access-key` | `AKIA` followed by 16 uppercase letters or digits |
| `private-key` | `-----BEGIN … PRIVATE KEY-----` through the matching `END` line |
| `password` / `api-key` | `password`, `passwd`, `secret`, `api_key`, `apikey`, `token` followed by `:` or `=` and a value |

The dry run lists each redaction as conversation title, kind and the first 4 characters plus `…`. The secret itself is never printed.

## Report

Dry run and real run print the same report: one line per file (`new` or `continues`, path, message count), then each redaction, then totals for new files, continuation files, unchanged conversations and skipped empty conversations. A real run then writes the files and prints the paths written, for the commit (G5).

## Committing an import (G7)

After you approve a dry run, Claude runs the real import and commits only the reported files, by explicit path, as `import | claude export YYYY-MM-DD (N files)`. No `log.md` entry: imports don't change the wiki.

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
3. A later export with new messages creates a continuation with `continues:`, and the earlier file is byte-for-byte unchanged.
4. An edited message dated later lands in the continuation file.
5. Empty conversations are skipped; an untitled chat is named `untitled`.
6. Attachment text is quoted, tool calls are one line, thinking is dropped.
7. Each secret pattern is redacted, and the report shows only the masked form.
8. `--dry-run` writes nothing and reports the same counts as a real run.
9. A malformed export exits with an error and writes nothing.
10. Two chats with the same title on the same day get different names.
11. Zip, folder and `conversations.json` inputs produce identical output.

## Neon (G9)

Neon builds nothing in this phase. It reviews this plan (step 4) and the finished diff (step 8).

## Done means

- All 11 tests pass.
- A dry run and a real run against a fake export into a temporary vault behave as the report describes.
- If you have a real export: its dry run has been shown to you, and the real import runs and is committed only after your yes. If you don't have one yet, the real import waits and the phase can still close.
- Neon's code review is done, accepted points are fixed, and the tests pass again.
- `AGENTS.md`, `README.md` and `docs/roadmap.md` are updated.
