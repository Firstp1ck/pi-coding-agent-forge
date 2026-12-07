---
name: memory-rule-add
description: "Draft a scoped Pi memory rule note from a repeated preference or workflow"
argument-hint: "<rule/preference>"
disable-model-invocation: true
---

The invocation input is the text the user supplied with this skill: the words after its command (such as `/<skill>` in Claude Code, `/skill:<skill>` in Pi, or `$<skill>` in Codex) or the request in the message that invoked it. It may be empty. Expected form: `<rule/preference>`.

Draft a rule note for the repeated preference or workflow given in the invocation input.

Before writing, verify:
1. It is durable and likely useful across future sessions.
2. It is not already covered by the agent's global instructions (for example `~/.pi/agent/AGENTS.md`), `MEMORY.md`, or existing rule notes.
3. It does not contain secrets, credentials, private data, or transient one-off context.

Target path:
- `~/.pi/agent/memory/notes/rule-<short-slug>.md`

Output:
- `## Rule Draft`
- `## Why It Belongs as a Rule`
- `## Duplicate / Privacy Check`
- `## Confidence`

Rules:
- Keep the rule short, imperative, and scoped.
- Ask before writing if evidence is weak or privacy-sensitive.
- If writing, re-read the note to verify it saved correctly.
- Include confidence and explain anything below 95/100.
