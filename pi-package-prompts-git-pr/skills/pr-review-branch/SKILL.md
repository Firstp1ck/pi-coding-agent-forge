---
name: pr-review-branch
description: "Review the current branch against its intended PR base and save findings without editing code."
disable-model-invocation: true
---

Use the target of the existing PR or the base named by the user. Otherwise review against the target repository's default branch.

Hard rule:
- **Do not modify code**. Review only.

Review scope:
1. Read the combined diff. Use the issue, expected behavior, or prior release to establish what should happen.
2. Trace the changed operation from a real caller to its result. Check the relevant failure path, stored state, permissions, and project conventions. For changes spanning clients, identify which client paths the evidence covers.
3. Inspect whether the test exercises the condition that caused the bug. A fixture that forces a race needs a real caller that can produce that ordering. For a performance claim, check the workload and whether both versions returned equivalent results.
4. Order findings by severity. Cite the changed code, reachable trigger, consequence, and smallest correction. Record material verification gaps separately in the summary.

Save report to:
- `dev/PR/review-<current-branch>.md`

Output sections:
- `## Summary`
- `## High`
- `## Medium`
- `## Low`
- `## Suggested Fixes`
