---
name: issue-fix
description: "Convert an issue into a root-cause analysis and step-by-step implementation plan."
argument-hint: "<issue-url|id|summary>"
disable-model-invocation: true
---

The invocation input is the text the user supplied with this skill: the words after its command (such as `/<skill>` in Claude Code, `/skill:<skill>` in Pi, or `$<skill>` in Codex) or the request in the message that invoked it. It may be empty. Expected form: `<issue-url|id|summary>`.

Analyze the issue named or described in the invocation input and produce an implementation plan.

Required steps:
1. Read issue details and related code paths.
2. Define root cause (or most likely causes with confidence level).
3. Identify impacted modules, interfaces, and side effects.
4. Propose implementation steps in execution order.
5. Add validation plan (tests/checks) and rollback considerations.

Save to:
- `dev/ISSUES/issue-fix-plan.md`

Output sections:
- `## Problem`
- `## Root Cause`
- `## Impacted Areas`
- `## Implementation Plan`
- `## Validation`
- `## Risks / Rollback`

No code edits in this workflow.
