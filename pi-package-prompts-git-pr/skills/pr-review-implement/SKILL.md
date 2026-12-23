---
name: pr-review-implement
description: "Implement valid PR-review suggestions safely and document accepted vs rejected items."
argument-hint: "[review-file]"
disable-model-invocation: true
license: MIT
---

Apply the review suggestions that are right, and record a decision for every one. Do not commit, push or answer reviewers unless the user asked for it.

**Pick the review.** Input is the text after the command, or the request in the invoking message. Use the file it names. Without one, use `dev/PR/review-<branch>.md` for the current branch, with `/` written as `%2F`. Never take the newest file in `dev/PR/`: it may belong to another branch, and `review-implementation-summary.md` is this skill's own output. If the file is missing, or names another branch, stop and ask.

**Check each suggestion first.** A review is a claim, not an order. Compare the head commit in the report with the current one, because a later commit may have solved the point already. Then follow the code from the real caller and reproduce the failure where you can.

| Decision | When |
|---|---|
| `apply` | The failure is real and the fix is correct. You may use a smaller fix than the suggested one. Say so. |
| `reject` | Wrong, already fixed, outside this PR, or the fix would break behavior that callers rely on. Name the evidence. |
| `open` | You cannot confirm it, or it needs a decision about behavior, data or design. Name the question. Do not edit. |

An unconfirmed high-severity finding is `open`, never `reject`. A real defect stays `open` when its fix is too large for this PR.

**Fix.** Make the smallest change that removes the cause. Look for the same mistake at sibling call sites. Run the reviewer's failing case before and after, and add a test when it can catch the defect. Keep unrelated edits in the worktree as they are.

**Record.** Write `dev/PR/review-implementation-summary.md` under the repository root if `dev/PR/` already exists, is git-ignored, or the user requested a saved summary; otherwise return the summary in chat (or suggest adding `dev/PR/` to `.gitignore` or `.git/info/exclude`). Start with the review file, the branch and the commit you worked on. Then one entry per suggestion, in the order and with the IDs of the review: decision, reason, changed files, check with its observed result, and what is not verified. If the existing summary is for another review, say in your reply that you replaced it.

Reply with the number of applied, rejected and open items, and the open questions in full.
