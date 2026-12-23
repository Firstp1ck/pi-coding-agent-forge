---
name: issue-fix
description: "Convert an issue into a root-cause analysis and step-by-step implementation plan."
argument-hint: "<issue-url|id|summary>"
disable-model-invocation: true
license: MIT
---

Find the cause of an issue and write a plan that someone else can carry out. Do not edit code or comment on the issue.

Input is the text after the command, or the request in the invoking message: an issue URL, an ID or a summary.

1. Read the issue with its comments and linked PRs. Later comments often correct the first report. If you cannot read it, ask for the text.
2. Check that the problem still exists on the current default branch. If it is already fixed, say so with the commit or test, and stop without a plan.
3. Follow the reported action through the code to the point where it goes wrong. Reproduce it when that is cheap and safe. The reporter's explanation is a hypothesis too.
4. Decide between causes with a check that would give different results. A cause is **confirmed** only by a reproduction or a complete code path. Otherwise write **likely**, your confidence, and the check that would settle it. The first step of the plan is then that check.

## Save the plan

Use the repository's place for active plans, such as `plans/planned/`. Without one, save under `dev/ISSUES/` if that directory is already used or git-ignored; otherwise ask where to save (or return the plan in chat and suggest adding `dev/ISSUES/` to `.gitignore` or `.git/info/exclude`). Name the file after the issue: `issue-<id>-<short-name>-plan.md`, or `issue-<short-name>-plan.md` without an ID. Update an existing plan for the same issue, and never overwrite one for another issue.

- `## Problem`: trigger, actual result, expected result, link.
- `## Root Cause`: the path with file and line, and confirmed or likely.
- `## Impacted Areas`: callers, stored data and interfaces that see a different behavior. Leave the section out if there are none.
- `## Implementation Plan`: ordered steps. Each names the file, the change and why it is needed. Start with the test that fails today.
- `## Validation`: exact checks with the expected result, including the original scenario.
- `## Risks / Rollback`: only real risks. If the change alters stored data, say how to get back.

Plan the smallest change that removes the cause. List a decision the user must make as an open question with your recommendation. Reply with the path, the cause in one sentence and the open questions.
