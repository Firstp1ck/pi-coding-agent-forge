---
name: summary-prompt
description: "Deprecated alias of summary; use summary. Summarize latest repository changes with context, impact, and unresolved items."
disable-model-invocation: true
license: MIT
---

Summarize the latest work for someone who was not there. This is read-only.

**Scope.** On a feature branch, take everything since the default branch. On the default branch, take the work since the last release or the last connected group of commits. Include uncommitted changes and label them. State the range you chose in one line.

Read the diffs, not only the commit messages. Describe the end result: work that was reverted or replaced on the way does not belong in it, unless it explains an open question.

- `## What Changed`: start with the most important result in one sentence. Then group by effect, not by file or commit, and name the main changed files behind each group so the reader can check the claim.
- `## Why It Matters`: the problem it solves, and for whom. If the reason is not in the commits, issue or plan, say that instead of guessing.
- `## Risks / Follow-Ups`: failing or missing checks, unfinished steps, TODOs added in this range, decisions that are waiting. Say which checks you saw pass and which were not run. Write "None found." when that is the case.

Keep it short enough to read in a minute.
