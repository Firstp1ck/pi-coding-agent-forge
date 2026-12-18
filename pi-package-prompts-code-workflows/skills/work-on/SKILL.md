---
name: work-on
description: "Use when the user invokes work-on to start, update, or resume work; reassess existing work with DROP or CONTINUE before proceeding."
argument-hint: "<outcome or work to resume>"
disable-model-invocation: true
---

## When to use

Run only when the user invokes this skill to start, update, or resume work. The invocation input is the text the user supplied with this skill: the words after its command (such as `/<skill>` in Claude Code, `/skill:<skill>` in Pi, or `$<skill>` in Codex) or the request in the message that invoked it. It may be empty. Expected form: `<outcome or work to resume>`.

Work request: the invocation input.

## Workflow

### Establish the work

Read the applicable project instructions and inspect the workspace and working tree. For new work, identify the intended user, first usable outcome, and constraints that affect the design. For existing work, trace the affected behavior and read the relevant conversation, active plan, issue, and PR, including later corrections. When a referenced thread can be read through the host's tools, read it before making claims about its work. Treat earlier summaries as context to verify. If the goal is still unclear, ask one focused question.

### Decide whether existing work should continue

Before implementing or resuming existing work, verify whether its problem still exists in the current default branch. Check relevant live issue and PR state, merged fixes, competing implementations, and changes to architecture or requirements. Use the PR's actual base when assessing its implementation. Fetch the relevant remote refs when available; state what could not be verified. Keep the investigation focused on the requested work.

Lead the assessment with one decision and its evidence:

- **DROP:** Clear evidence shows the goal is already completed, superseded, removed, or no longer useful under current requirements. Stop pursuing it and explain why. Link a replacement when there is one, distinguishing an open proposal from a merged solution. Record the reason and evidence in the existing active plan when present, without marking unfinished milestones complete.
- **CONTINUE:** The goal remains useful, or the evidence for dropping it is inconclusive. State uncertainty. An outdated implementation still gets CONTINUE when the goal holds; identify the smallest credible rework before proceeding. Verify the last milestone against current work and resume from the first unfinished step.

Age, sunk effort, a clean rebase, and the mere existence of another open PR do not decide relevance. If continuing requires a materially different goal or scope, present the decision before doing that dependent work. Continue independent work already authorized by the request.

### Carry out the authorized work

1. State what observable result will count as done. Apply the shared architecture guidance where relevant. If a requirement carries a material cost, explain the consequence and recommend an alternative. Handle routine choices within the agreed design.
2. Follow the path that fits the request. For a new capability, use the available feature-development-workflow skill and its lightweight or complex path. For a defect, follow the available fix workflow and recheck the original symptom. For a refactor, identify and preserve the behavior callers rely on. For design or planning alone, deliver the recommendation, trade-offs, and verification approach. For other work, follow the applicable repository workflow.

## Verification

Verify implemented changes through their normal entry point and run the relevant checks. Report the result and any unverified behavior. For work spanning sessions, keep the last verified result and next unfinished step in one active plan. Follow the project's plan lifecycle and archive the plan after verifying completion. A small completed change needs only a brief report.

## Scope and safety

DROP does not itself authorize deleting files or branches, stopping processes, closing issues or PRs, posting comments, or settling threads. CONTINUE does not itself authorize rebasing or pushing. Apply the user's existing authorization and the host's workflow rules to those actions. Preserve unrelated changes and user-owned resources.

## Report

For existing work, lead with DROP or CONTINUE and the reason. Briefly state the goal and why it matters, verified status and relevant links, actual blockers or remaining work, and one concrete next action. Distinguish observed facts from judgment and report confidence and uncertainty. Separate a proposed rework from completed implementation and verification.
