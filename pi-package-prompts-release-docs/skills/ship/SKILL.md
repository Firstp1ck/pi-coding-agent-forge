---
name: ship
description: "Prepare a change for shipping with verification, release notes, commits, and risks."
argument-hint: "[change/context]"
disable-model-invocation: true
---

The invocation input is the text the user supplied with this skill: the words after its command (such as `/<skill>` in Claude Code, `/skill:<skill>` in Pi, or `$<skill>` in Codex) or the request in the message that invoked it. It may be empty. Expected form: `[change/context]`.

Prepare this change for shipping.

Change/context: the invocation input

Do:
1. Verify tests/checks and note results.
2. Draft concise changelog/release notes.
3. Draft conventional commit message(s).
4. Flag deployment risks + rollback notes.

Output format:
- Verification
- Release notes
- Commit message(s)
- Risks & rollback
