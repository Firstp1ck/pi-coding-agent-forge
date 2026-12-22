---
name: memory-summarize
description: "Summarize recent daily memory into a concise context brief"
argument-hint: "[date-range|topic|recent]"
disable-model-invocation: true
---

Write a brief that lets someone continue recent work after a few days away. Read only.

The text after the command is a date range, a topic or `recent`. Without it, take the newest seven days that have a log. State the period you covered.

Read the daily logs `~/.pi/agent/memory/YYYY-MM-DD.md`, the older ones in `~/.pi/agent/memory/YYYY-MM/`, `~/.pi/agent/MEMORY.md`, and `~/.pi/agent/memory/notes/rule-*.md` for rules. A block marked `AUTO-GENERATED` is a machine summary of sessions. Use it to find topics, and label what rests on it alone.

Merge entries about the same work into its latest state. An item that a later entry closes is not open anymore. For an open item that a quick look can settle, such as a merged branch or an existing file, look and say what you found.

- `## Context Brief`: two or three sentences with what matters most now.
- `## Active Preferences / Rules`: only rules from `rule-*` notes and preferences from `MEMORY.md` that affect this work.
- `## Recent Decisions`: the decision, its reason and its date.
- `## Open Follow-ups`: the next step, and since when it is open.
- `## Sources`: files read, and days without a log.

Leave out empty sections. End each section with its confidence, and explain a score below 90/100. Mark an uncertain claim where it stands. Never repeat secrets or private details that the work does not need.
