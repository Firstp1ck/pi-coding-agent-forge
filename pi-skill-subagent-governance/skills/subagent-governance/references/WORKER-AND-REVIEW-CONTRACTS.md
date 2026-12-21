# Worker And Review Contracts

Read this when you write a worker or reviewer task, or judge what came back. The rules in `../SKILL.md` apply.

## Example worker task

> **Outcome:** Invoices with more than 100 lines export completely. Today the export stops at line 100, and customers get wrong totals.
>
> **Decided:** Page through the existing `listLines` API. Do not raise its limit, because other callers depend on it. Read `docs/export.md` and `src/export/invoice.ts` first. The cause is confirmed: line 58 reads only the first page.
>
> **Your tree:** `/work/export-fix`, branch `fix/export-pages`, base `a1b2c3d`. You are the only writer. Change only `src/export/**` and `tests/export/**`. Do not touch `package.json` or `src/api/**`.
>
> **Check:** `npm test -- tests/export`. Add a case with 101 lines that fails without your change. Do not run the full suite.
>
> **Stop and ask** if the API needs a change, or if the cause is a different one.
>
> **Return:** status, final revision, changed files, each check with its result, what you did not check, and anything that differs from this task. Commit your work. Do not push.

What makes it work: the reason is in it, so the worker can judge a case the task did not foresee. The decision has its reason, so it is not "improved" away. The check can fail. The limits are paths and not intentions.

Give the direction and let the worker compare it with the code. If the code contradicts the task, the worker reports it and does not quietly redesign. Leave out step-by-step instructions for things it can work out.

## Judge a handoff

Ask for a corrected report when it describes intentions instead of changes, names checks without results, or claims success although expected changes are missing. Do not fill the gaps with your own assumptions.

Before you integrate, look for:

- edits outside the paths, also when they are useful;
- changed interfaces, schemas or dependencies that the report does not mention;
- weakened, skipped or deleted tests;
- a decision that belonged to you or the user.

Undo, reassign, or request the correction. After each integrated stream, run the checks of the parts that meet. Resolve conflicts yourself, because no worker has seen the other side.

Do not end a non-interactive turn while a required child is still running. Its result would be lost.

## Reviewer task

Give the exact target, such as a base and head revision, the requirements, and one question per reviewer. Leave out your own suspicion, or it will come back confirmed. Ask for the location, the violated requirement or failure, a reproduction or the reasoning, the severity, and the smallest fix. Reviewers do not edit.

## Decide on findings

- **accepted:** you reproduced it or traced it in the code, and it matters for this change.
- **rejected:** wrong, a matter of taste, or a duplicate. Note the evidence.
- **deferred:** real, but outside this change. Record where it goes.
- **needs verification:** plausible, not yet shown. Settle it before you call the work complete.

Settle disagreement with a reproduction, never with a vote. How many reviewers a change needs is a decision of the user or the project, not of this skill.
