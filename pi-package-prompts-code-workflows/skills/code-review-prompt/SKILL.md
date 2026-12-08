---
name: code-review-prompt
description: "Deprecated alias of review; use review. Review selected code or files for correctness, security, performance, and maintainability."
argument-hint: "[files/context]"
disable-model-invocation: true
---

The invocation input is the text the user supplied with this skill: the words after its command (such as `/<skill>` in Claude Code, `/skill:<skill>` in Pi, or `$<skill>` in Codex) or the request in the message that invoked it. It may be empty. Expected form: `[files/context]`.

Review the selected code/files for:

Files/context: the invocation input

1. correctness bugs
2. security risks
3. performance issues
4. maintainability/readability concerns

Return:
- a short summary
- prioritized findings (high -> low)
- concrete fixes with file/line references when possible
- optional quick patch plan
