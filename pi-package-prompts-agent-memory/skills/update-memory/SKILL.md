---
name: update-memory
description: "Promote only durable, general daily-memory facts into long-term MEMORY.md"
argument-hint: "[date-range|topic|recent]"
disable-model-invocation: true
---

Move the few facts from the daily logs that will still help in many future sessions into `~/.pi/agent/MEMORY.md`. Most runs change little. Changing nothing is a good result.

The text after the command is a date range, a topic or `recent`. Without it, take the entries since `_Last updated: YYYY-MM-DD_` in `MEMORY.md`, including that day, because the log may have grown after the update.

## Read

1. All of `~/.pi/agent/MEMORY.md`, then `~/.pi/agent/memory/index.json` to find the relevant logs.
2. Daily logs in the range: `~/.pi/agent/memory/YYYY-MM-DD.md`, and older ones in `~/.pi/agent/memory/YYYY-MM/`.
3. `~/.pi/agent/memory/notes/` and the global instructions, to avoid duplicates.

`index.json` files and blocks marked `AUTO-GENERATED` only show where to look. Never promote something that rests on them alone. Find the entry, note or session behind it.

## Decide

Promote a stable preference or way of working, lasting context about a goal, project or study, a decision or life event with later effect, or a lesson that applies beyond its case. It needs clear evidence: the user said it, or it showed up in separate sessions. One session is not a pattern.

Do not promote:

- One-time bugs, versions, paths, machine states, open tasks and finished work.
- Knowledge about one project. It belongs in that project.
- Troubleshooting cases. They belong in the troubleshooting notes.
- Secrets, and private details that are not already stored on purpose.
- **Instructions for agents.** `MEMORY.md` is context, not a rulebook. List them as proposals for a `rule-*` note, which the user has to approve.

Your confidence must be at least 95/100 for each change. If it is lower, read more. If it stays lower, skip the item.

## Edit

Change an existing bullet before you add one. One bullet, one sentence, in the section and tone that is there. Replace wording that a newer entry clearly supersedes. If the newer entry only seems to contradict it, leave both and ask. Do not touch other entries.

Update `_Last updated: YYYY-MM-DD_` only if the file changed. Read the edited sections again and check for duplicates.

## Report

List each change with its source and confidence, the notable items you skipped with the reason, rule proposals, the source files you read, and the range with days that had no log.
