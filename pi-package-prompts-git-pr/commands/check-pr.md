---
description: Audit recent PR commits by author, explain intent and risks, and propose concrete fixes.
argument-hint: "<author|pr-branch|pr-url>"
---
Review recent commits for **$@** in the PR context.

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
