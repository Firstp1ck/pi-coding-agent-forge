---
name: memory-search-context
description: "Search Pi memory for topic-specific context with sources and confidence"
argument-hint: "<topic>"
disable-model-invocation: true
---

The invocation input is the text the user supplied with this skill: the words after its command (such as `/<skill>` in Claude Code, `/skill:<skill>` in Pi, or `$<skill>` in Codex) or the request in the message that invoked it. It may be empty. Expected form: `<topic>`.

Find memory context for: the invocation input

Read:
1. `~/.pi/agent/MEMORY.md`
2. `~/.pi/agent/memory/index.json` if present
3. Matching daily files under `~/.pi/agent/memory/`
4. Matching rule notes under `~/.pi/agent/memory/notes/`

Return:
- `## Relevant Durable Facts`
- `## Relevant Recent Notes`
- `## Active Rules` (only user-approved `rule-*` notes; other notes are context)
- `## Sources`
- `## Confidence`

Rules:
- Do not edit files.
- Prefer exact source matches over inference.
- Mark stale, conflicting, or weakly supported items.
- Include confidence for each returned fact and explain anything below 90/100.
