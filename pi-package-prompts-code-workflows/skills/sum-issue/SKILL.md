---
name: sum-issue
description: "Use when the user invokes sum-issue for a read-only DROP or CONTINUE assessment of a feature or fix, its verified status, and next step."
disable-model-invocation: true
---

## When to use

Run only when the user invokes this skill for a brief, evidence-based assessment of the current feature or fix. Use any context supplied with the invocation to identify the work; otherwise use the active task. If the target cannot be resolved, ask one focused question.

## Workflow

### Verification of the current state

1. Re-read the relevant conversation, active plan, referenced files, issues, and PRs, including later corrections. When a referenced thread can be read through the host's tools, read it before making claims about its work. Treat earlier summaries as context to verify.
2. Establish the intended outcome and what has actually been built or attempted. Check whether the original problem still exists in the current default branch. Fetch relevant remote refs when available; use a PR's actual base to assess its implementation.
3. Check relevant live issue and PR state, merged fixes, competing implementations, and changes to architecture or requirements. An open competing PR is a proposal, not proof that the problem is solved. Verify applicable CI and review state when available.
4. Identify the remaining work, conceptual conflicts, and blockers. Keep the investigation focused on the requested work. State unavailable evidence and distinguish verified facts from inference.

### Recommend DROP or CONTINUE

- **DROP:** Clear evidence shows the goal is already completed, superseded, removed, or no longer useful under current requirements. Cite the evidence and link a replacement when there is one, distinguishing an open proposal from a merged solution.
- **CONTINUE:** The goal remains useful, or the evidence for dropping it is inconclusive. State uncertainty. If the goal holds but the implementation no longer fits, recommend CONTINUE with the smallest credible rework as the next step.

Age, sunk effort, a clean rebase, and the mere existence of another open PR do not decide relevance. Default to CONTINUE when dropping is a borderline call.

## Report

Lead with **DROP** or **CONTINUE** and one sentence explaining why. Keep the rest easy to scan:

- **What this is:** The problem, intended outcome, and why it matters.
- **Where it stands:** Verified progress, relevant links, and applicable live CI/review state.
- **What remains:** One to three concrete blockers or remaining steps. Say when none remain.
- **Next action:** One concrete action or decision, recommendation first.
- **Confidence / uncertainty:** Confidence level and the evidence or access gaps that limit it.

Use plain language and concise bullets. Omit commit logs and a chronological account of edits.

## Scope and safety

This skill produces a read-only assessment. A bounded fetch of relevant refs is allowed. Do not edit project or plan files, implement changes, rebase, push, delete resources, stop processes, close issues or PRs, post comments, or settle threads as part of the briefing. DROP and CONTINUE are recommendations, not additional authorization. Existing permission for those actions remains available to the appropriate execution workflow.
