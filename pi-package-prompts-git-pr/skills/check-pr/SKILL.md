---
name: check-pr
description: "Audit recent PR commits by author, explain intent and risks, and propose concrete fixes."
argument-hint: "<author|pr-branch|pr-url>"
disable-model-invocation: true
---

The invocation input is the text the user supplied with this skill: the words after its command (such as `/<skill>` in Claude Code, `/skill:<skill>` in Pi, or `$<skill>` in Codex) or the request in the message that invoked it. It may be empty. Read whitespace-separated arguments in order and keep quoted phrases together. Expected form: `<author|pr-branch|pr-url>`.

Review recent commits for the author, PR branch, or PR URL given in the invocation input, in the PR context.

Workflow:
1. Identify the PR's base, head, and the commits relevant to the requested author or branch. Use the PR's commit list where available. A squash entry on the default branch cannot establish who wrote each branch commit.
2. For each relevant commit, explain the behavior it changes. Check the combined diff before reporting a defect because a later commit may already have fixed it.
3. For a critical logic issue, name the caller or input that reaches it, the expected result, and what the patch does instead. Ground the finding in code or an observed check. Identify a missing check separately from a demonstrated defect.
4. For each critical issue, provide a specific fix approach.

Return format:
- `## Commit Walkthrough`
- `## Critical Findings`
- `## Suggested Fixes`

Rules:
- Cite files/functions when possible.
- If evidence is insufficient, say so explicitly.
- No code changes unless user asks.
