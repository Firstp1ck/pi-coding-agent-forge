---
name: update-memory
description: "Promote only durable, general daily-memory facts into long-term agent MEMORY.md."
argument-hint: "[date-range|topic|recent]"
disable-model-invocation: true
license: MIT
---

Move the few facts from the daily logs that will still help in many future sessions into `<memory-root>/MEMORY.md`. Most runs change little. Changing nothing is a good result.

Resolve `<memory-root>` to the user's configured private memory directory (in Pi, `$PI_CODING_AGENT_DIR` or `~/.pi/agent/`; ask if unknown). Never access another agent's store by default.

The text after the command is a date range, a topic or `recent`. Without it, take the entries since `_Last updated: YYYY-MM-DD_` in `MEMORY.md` (if present), including that day, because the log may have grown after the update.

## Read

1. All of `<memory-root>/MEMORY.md`, and any existing index file in `<memory-root>/memory/` if present to locate relevant logs.
2. Daily logs in the range: `<memory-root>/memory/YYYY-MM-DD.md`, and any older ones in `<memory-root>/memory/YYYY-MM/`.
3. `<memory-root>/memory/notes/` and the active host's global instructions (if readable), to avoid duplicates.

Any index files and blocks marked `AUTO-GENERATED` only show where to look. Never promote something that rests on them alone. Find the entry, note or session behind it.

## Decide

Promote a stable preference or way of working, lasting context about a goal, project or study, a decision or life event with later effect, or a lesson that applies beyond its case. It needs clear evidence: the user said it, or it showed up in separate sessions. One session is not a pattern.

Do not promote:

- One-time bugs, versions, paths, machine states, open tasks and finished work.
- Knowledge about one project. It belongs in that project.
- Troubleshooting cases. They belong in the troubleshooting notes.
- Secrets, and private details that are not already stored on purpose.
- **Instructions for agents.** `MEMORY.md` is context, not a rulebook. List them as proposals for a `rule-*` note, which the user has to approve.

Only promote items with direct, verified source evidence; if evidence is weak or conflicting, skip the item and note why.

## Edit

Change an existing bullet before you add one. One bullet, one sentence, in the section and tone that is there. Replace wording that a newer entry clearly supersedes. If the newer entry only seems to contradict it, leave both and ask. Do not touch other entries.

Update `_Last updated: YYYY-MM-DD_` (if the file uses that marker) only if the file changed. Read the edited sections again and check for duplicates.

## Report

List each change with its source evidence, the notable items you skipped with the reason, rule proposals, the source files you read, and the range with days that had no log.
