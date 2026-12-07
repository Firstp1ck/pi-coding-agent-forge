---
name: summary-prompt
description: "Summarize latest repository changes with context, impact, and unresolved items."
disable-model-invocation: true
---

Summarize the latest work done in this branch/repo.

Process:
1. Inspect recent commits and changed files.
2. Explain what changed and why it matters.
3. Note risks, follow-ups, or unresolved items.

Output format:
- `## What Changed`
- `## Why It Matters`
- `## Risks / Follow-Ups`

Constraints:
- keep concise
- grounded in actual code changes
- avoid generic statements
