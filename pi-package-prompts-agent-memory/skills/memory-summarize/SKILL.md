---
name: memory-summarize
description: "Summarize recent daily agent memory into a concise context brief."
argument-hint: "[date-range|topic|recent]"
disable-model-invocation: true
license: MIT
---

Write a brief that lets someone continue recent work after a few days away. Read only.

Resolve `<memory-root>` to the user's configured private memory directory (in Pi, `$PI_CODING_AGENT_DIR` or `~/.pi/agent/`; ask if unknown). Never access another agent's store by default.

The text after the command is a date range, a topic or `recent`. Without it, take the newest seven days that have a log. State the period you covered.

Read the daily logs `<memory-root>/memory/YYYY-MM-DD.md`, any older ones in `<memory-root>/memory/YYYY-MM/`, `<memory-root>/MEMORY.md`, and `<memory-root>/memory/notes/rule-*.md` for rules. A block marked `AUTO-GENERATED` is a machine summary of sessions. Use it to find topics, and label what rests on it alone.

Merge entries about the same work into its latest state. An item that a later entry closes is not open anymore. For an open item that a quick look can settle, such as a merged branch or an existing file, look and say what you found.

- `## Context Brief`: two or three sentences with what matters most now.
- `## Active Preferences / Rules`: only rules from `rule-*` notes and preferences from `MEMORY.md` that affect this work.
- `## Recent Decisions`: the decision, its reason and its date.
- `## Open Follow-ups`: the next step, and since when it is open.
- `## Sources`: files read, and days without a log.

Leave out empty sections. Mark uncertain or unverified claims where they stand and cite sources. Never repeat secrets or private details that the work does not need.
