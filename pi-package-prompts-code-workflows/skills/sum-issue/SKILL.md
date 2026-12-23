---
name: sum-issue
description: "Read-only DROP or CONTINUE assessment of a feature or fix, its verified status, and next step."
argument-hint: "[issue, PR, branch, or work context]"
disable-model-invocation: true
license: MIT
---

Tell the user if the current feature or fix is still worth finishing, where it stands and what comes next. Use the context given with the command to identify the work, otherwise the active task. If the target is unclear, ask one question.

Do not modify working-tree files, branches, plans, issues, or PRs. Fetch the relevant remote refs first when allowed. Editing files or plans, rebasing, pushing, commenting, closing or deleting is not part of it, whatever the decision is.

## Check before you judge

Earlier summaries, plan checkboxes and PR descriptions are claims. Verify the ones your decision depends on.

1. **Goal:** read the conversation, plan, issue and PR, including later corrections. Read any referenced session or discussion with the host's tools before you say anything about it.
2. **Need:** does the original problem still exist on the current default branch? Look at the code or run the check, not only at titles.
3. **State:** compare the work with the PR's actual base. Read live issue, PR, CI and review state when you can.
4. **Competition:** look for merged fixes, other PRs and changed requirements. An open competing PR is a proposal, not proof that the problem is solved.

## Decide

- **DROP** needs clear evidence that the goal is completed, superseded, removed or no longer useful. Link the replacement and say if it is merged or only proposed.
- **CONTINUE** applies in every other case, also when the evidence is unclear. If the goal holds but the code no longer fits, it is still CONTINUE, with the smallest credible rework as next step.

Age, effort already spent, a clean rebase or another open PR do not decide it.

## Report

Lead with **DROP** or **CONTINUE** and one sentence with the strongest evidence. Then short bullets:

- **What this is:** the problem, the intended result and why it matters.
- **Where it stands:** verified progress with links, and live CI and review state. Say what you could not check.
- **What remains:** one to three concrete steps or blockers, or none.
- **Next action:** one action or decision, with your recommendation.
- **Confidence / uncertainty:** the level and what limits it.

No commit log and no history of edits.
