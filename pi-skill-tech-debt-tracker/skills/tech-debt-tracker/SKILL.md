---
name: tech-debt-tracker
description: Find, assess and prioritize technical debt, or update a project's existing debt backlog. Use when asked what to clean up first, whether something is worth fixing, or which deferred work still matters. Not for fixing the code itself.
license: MIT
---

# Technical debt tracker

Deliver a short ranked list where each item says what it costs today and what to do about it. A reader should be able to pick the first item and start. Five items with evidence beat thirty observations.

Debt is a cost somebody keeps paying, or a trade-off somebody chose. Old, long, duplicated or unfashionable code is not debt by itself. A bug or security hole that hurts users now is not debt either: put it first, separately, so it does not wait in a backlog.

## Find the evidence

Start with what the project already records: its tracker, a debt file, decision records, `TODO` and `FIXME` comments, skipped tests. Keep existing identifiers. Never start a second list next to an existing one.

Then let history show where work is expensive (POSIX shell; on Windows PowerShell use `git log --since='12 months ago' --no-merges --format= --name-only | Where-Object { $_ } | Group-Object | Sort-Object Count -Descending | Select-Object -First 20 Count,Name`):

```bash
git log --since='12 months ago' --no-merges --format= --name-only | sed '/^$/d' | sort | uniq -c | sort -rn | head -20
git log --since='12 months ago' --no-merges -i -E --grep='^(fix|revert|hotfix)' --format= --name-only | sed '/^$/d' | sort | uniq -c | sort -rn | head -20
```

A file high in both lists is a candidate, not a finding. Ignore lockfiles, generated files, changelogs and version bumps. Read a few of the commits to see whether they share a cause. In a shallow clone or a repository with squashed imports, say that history is not usable.

Check each `TODO` or old ticket against the current code. Many are already done or no longer apply.

## Judge each item

- **Cost:** who pays, how often, and how you know. "Every new export format needs the same edit in four files; it happened in 5 commits since June" is a cost. "Hard to maintain" is not.
- **If we wait:** what gets worse, and when. If nothing does, recommend accepting it.
- **Smallest useful fix:** often not the rewrite. Name what must keep working and how to check it.
- **Effort:** a rough size, plus the unknown that could change it.

Rank by how often the cost is paid and what it blocks, against the effort. Move an item up when planned work touches the same code. Do not turn severity into a deadline, or invent an owner. The ranking is a proposal until the user accepts it.

Label what you measured, what you read in the code and what you expect. One look at a codebase does not show a trend.

Example:

> **1. Export formats are registered in four places** (`export/registry.py:40`, `api/schema.py:112`, `ui/formats.ts`, `docs/formats.md`)
> Cost: 5 commits since June edited all four, and 2 fixes followed because one was missed (a81c3f0, 77de012).
> Fix: generate the API and UI lists from the registry. Existing format IDs must not change; the export contract tests cover them. Small, unless the UI build cannot read Python output.
> Now, because the planned XLSX export would be the sixth time.
>
> **Accept: the hand-written CSV parser.** 90 lines, no fixes in two years. Look again if we need quoted newlines.

Keep accepted items with the reason and what would reopen them, so nobody has to argue it again.

## Update a backlog

Assessing is read-only. Write to a tracker or file only when the user asked for that, follow its format, and leave unrelated entries alone. If there is no list, return yours in the reply and suggest a place in the repository.

Mark an item resolved only after you have seen the change and its check in the current code. A closed ticket proves neither. Mark obsolete items with the evidence instead of deleting them.
