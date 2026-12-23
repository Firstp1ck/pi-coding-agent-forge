---
name: spec-vs-impl-checker
description: Compare a specification, plan, issue or README promise with the code. Traces each requirement to the implementation and to checks that ran, and finds missing, deviating and unrequested behavior. Not for a release go/no-go decision, which acceptance-tester gives.
license: MIT
---

# Specification versus implementation

The result tells the reader which promises the code breaks, which it keeps, and which nobody has shown yet. Reading code and running a check are different evidence, so they are reported separately. The comparison is read-only. It does not include fixes.

## Fix the two sides first

- **Requirements:** use the document the project treats as current, and cite its version or section. Keep existing requirement IDs. If two sources disagree, or the text allows two readings, that is an open decision for the owner. It is not a defect in the code.
- **Target:** name the revision, and say whether staged, unstaged and untracked changes are included. A commit diff leaves out uncommitted work.

## Compare

1. Split the source into single, observable statements. Include the ones that hide in prose: limits, defaults, error behavior, ordering, permissions, compatibility, migration, "never" and "only". One sentence often holds three requirements, and the last one is the one that gets lost.
2. For each statement, find the code that does it and follow it from the real entry point. Code that exists but is never called, sits behind a disabled flag, or covers only one of two callers does not implement the requirement. Compare exact values, units, names and boundary cases. Names, comments and commit messages prove nothing.
3. Find the test and ask if it would fail when the requirement is broken. A test that repeats the code's own wrong assumption, or mocks the part in question, is inadequate.
4. Run the relevant focused checks when the request allows running them. Record command, result, revision, environment and failures that existed before. A result from an older revision counts only if nothing relevant changed since.
5. Go the other way too: behavior in the change that no requirement asks for, and constraints that were removed. Say whether each supports a requirement or needs approval.

## States

| Dimension | Values |
| --- | --- |
| Implementation | Matches on inspection / Partial / Missing / Deviated / Ambiguous / Not inspected / Inaccessible |
| Validation | Relevant check passed / Failed / Not run / Inadequate test / Blocked / Inspection only |

Say **verified** only when a relevant check passed against the target and would have caught the violation. Ambiguous means unclear intent. Not inspected means you know the code only from someone's description. Inaccessible means you tried to read it. Several validation gaps can apply at once: a test can be inadequate and also not run. List each, because each needs a different next step.

## Report

Lead with the most consequential broken promise, or with the statement that none was found. Then findings, then the trace table. In the validation column, give the evidence and its limit. For three requirements or fewer, sentences are enough.

> **Retries are not capped** (spec 4.2: "at most 5 attempts, then the job is marked failed")
> `worker/retry.ts:31` checks `attempt > 5` with `attempt` starting at 0, so a job runs 6 times and is then dropped without a status change. Deviated in both parts. `retry.test.ts` asserts 6 calls, so it confirms the bug. Fix: compare with `>=` and set the failed status in the same branch.

| Requirement | Code | Implementation | Validation | Gap |
| --- | --- | --- | --- | --- |
| 4.2 attempt limit | `worker/retry.ts:31` | Deviated | Inadequate test, not run | Test expects 6 attempts |
| 4.3 backoff doubles | `worker/retry.ts:44` | Matches on inspection | Not run | None in the code |

Keep risks you infer apart from violated requirements, and do not present a design you would prefer as a violation. List every requirement you could not check. If you give a percentage, say of what. Save a file only when asked or when the project's workflow requires it, and only in the established location or tracker.
