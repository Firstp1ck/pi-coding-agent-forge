---
name: code-review-prompt
description: "Deprecated alias of review; use review. Review selected code or files for correctness, security, performance, and maintainability."
argument-hint: "[files/context]"
disable-model-invocation: true
license: MIT
---

Review the files, selection or diff the user names after the command. Without a target, review the uncommitted changes, or ask if there are none. Do not edit anything.

Follow the project's review criteria if it has some. Otherwise the order is wrong results, lost or invalid data, security, tests that pass while the behavior is broken, performance at realistic size, then maintainability.

Report a finding only if you can name the input or state that triggers it. Read the callers before you call something a bug, because a check may already exist there. Try to disprove each finding. For a diff, keep weaknesses that existed before in a separate note.

Start with the verdict in one sentence. Then the findings, worst first:

> **High: a retry charges the customer twice** (`src/pay.ts:41`). When the response times out, `charge()` runs again without the idempotency key. Pass the key from the first attempt. Traced in code, not run.

Finish with what you did not check. If nothing is wrong, say that and stop. Do not fill the list with style remarks.
