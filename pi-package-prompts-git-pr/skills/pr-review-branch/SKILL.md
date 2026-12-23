---
name: pr-review-branch
description: "Review the current branch against its intended PR base and save or return findings without editing code."
argument-hint: "[base-branch]"
disable-model-invocation: true
license: MIT
---

Review what this branch would merge and save a report. Do not change code, and do not post anything.

**Range.** Use the target of the existing PR, then the base the user named, then the default branch. Review `git diff <remote>/<base>...HEAD`, because a local base branch may be old. Uncommitted changes are outside the review. Say so if there are any.

**What counts as a finding.** A defect that this change causes or makes reachable. For each one, follow the changed code from a real caller to its result and name the input or state that triggers it. Establish what should happen from the issue, the docs or the previous release, not from the new code or its tests. Follow the project's review criteria if it has some.

Check these, because they are easy to miss:

- The path after a failure: partial writes, retries, stored data from an older version, permissions of an ordinary account.
- Callers outside the diff that rely on the old behavior, and other clients of the same API.
- Whether each new test fails without the fix. A fixture that forces a race needs a real caller that can produce that order.
- A performance claim needs the workload, and proof that both versions return the same result.

Try to disprove each finding before you keep it. Weaknesses that existed before go into the summary as one line, not into the severity lists. No style remarks.

**Severity.** High: wrong results, lost data, a security hole or a broken main path. Medium: a real failure with limited reach or an easy recovery. Low: worth fixing, but harmless if it stays.

## Report

Save to `dev/PR/review-<branch>.md` under the repository root (with `/` in the branch name written as `%2F`) if `dev/PR/` already exists, is git-ignored, or the user asked for a saved file; otherwise return the report in chat (or ask before creating `dev/PR/` and suggest adding `dev/PR/` to `.gitignore` or `.git/info/exclude`). Use these headings, and write "None." under an empty severity:

```markdown
Branch `feat/example` at `<head sha>`, base `origin/main`, merge base `<sha>`

## Summary
Verdict in one or two sentences. Then what was run with its result, and what was not verified.

## High
### H1. Saving twice drops the second edit (`src/store.ts:88`)
Trigger, expected and actual result, evidence (reproduced, or traced in code), smallest correction.

## Medium

## Low

## Suggested Fixes
Order of work by finding ID. Say which fixes belong together. Do not repeat the findings.
```

The IDs and the head commit let `pr-review-implement` match the report to the code. Reply with the path, the verdict and the High findings.
