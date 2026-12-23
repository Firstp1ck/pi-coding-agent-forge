---
name: work-on
description: "Start, update, or resume work; reassess existing work with DROP or CONTINUE before proceeding."
argument-hint: "<outcome or work to resume>"
disable-model-invocation: true
license: MIT
---

Start or resume work and carry it to a verified result. Input is the text after the command, or the request in the invoking message. If the goal is still unclear after reading the context, ask one question.

## Existing work: decide first

Do not continue from a summary. Read the conversation, plan, issue and PR with their later corrections, and any referenced session or discussion through the host's tools. Fetch the relevant remote refs when allowed. Then check on the current default branch if the problem still exists, and look for merged fixes, competing PRs and changed requirements. Compare an existing PR with its actual base. Say what you could not verify.

Open with one decision and its evidence:

- **DROP** needs clear evidence that the goal is completed, superseded, removed or no longer useful. Stop, explain, and link the replacement, saying if it is merged or only proposed. Record the reason in the active plan if there is one, without marking unfinished milestones complete.
- **CONTINUE** applies in every other case, also when the evidence is unclear. Verify the last milestone that is marked done, then resume at the first unfinished step. If the goal holds but the code no longer fits, name the smallest credible rework first.

Age, effort already spent, a clean rebase or another open PR do not decide it. If continuing needs a different goal or scope, ask before that part and go on with the rest.

Neither decision allows more than the user did. Deleting files or branches, closing or commenting on issues and PRs, rebasing, pushing and closing or resolving sessions/threads need their own authorization.

## New or continued work: carry it out

1. Say what observable result counts as done, and for whom.
2. Use the project's workflow for this kind of work. For a defect, reproduce the symptom first and check the same symptom at the end. For a refactor, pin the behavior callers rely on. For a design or plan, deliver the recommendation with trade-offs and stop there. For a large feature, use the `feature-development-workflow` skill if it is available.
3. Decide routine questions yourself. If a requirement is expensive, state the cost and a cheaper alternative before you build it.
4. Verify through the normal entry point a user would take, then run the relevant checks.

For work over several sessions, keep one active plan with the last verified result and the next unfinished step. Follow the project's plan lifecycle, and archive the plan once completion is verified.

## Report

For existing work, lead with DROP or CONTINUE and why. Then the goal in a sentence, what is verified and how, what is not, what remains or blocks, one next action, and your confidence with what limits it. Keep observed facts apart from judgment, and proposed work apart from finished work. A small completed change needs only a few sentences.
