---
name: memory-summarize
description: "Summarize recent daily memory into a concise context brief"
argument-hint: "[date-range|topic|recent]"
disable-model-invocation: true
---

The invocation input is the text the user supplied with this skill: the words after its command (such as `/<skill>` in Claude Code, `/skill:<skill>` in Pi, or `$<skill>` in Codex) or the request in the message that invoked it. It may be empty. Expected form: `[date-range|topic|recent]`.

Summarize recent Pi memory into a short context brief.

Scope: the invocation input
If empty, use the newest daily memory files from `~/.pi/agent/memory/`.

Read:
1. `~/.pi/agent/MEMORY.md`
2. `~/.pi/agent/memory/index.json` if present
3. Relevant daily files under `~/.pi/agent/memory/`

Return:
- `## Context Brief`
- `## Active Preferences / Rules`
- `## Recent Decisions`
- `## Open Follow-ups`
- `## Sources`

Rules:
- Be concise and source-grounded.
- Separate durable facts from transient notes.
- Do not edit files.
- Include confidence per section and explain any confidence below 90/100.
