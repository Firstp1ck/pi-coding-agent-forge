---
name: bounded-code-repair
description: Fix one defined bug or make one small refactor within named files, prove the cause first, and check the result with a real test run. For small or local models. Not for new features, architecture, security audits or text-only changes.
license: MIT
compatibility: Works in any Agent Skills host. A host with the reliability extension can enforce the file boundary.
---

# Bounded code repair

A small patch is only useful if it fixes the cause. A passing command, a diff or a statement alone does not show that.

## Portable Workflow

1. **Reproduce.** Run the failing test or write the smallest input that shows the bug. Note the exact failure. If it cannot be reproduced, say so and do not patch a guess.
2. **Find the cause.** Read the function, its callers and its tests. State the cause in one sentence that explains the observed failure. Check whether the test or the code is wrong before choosing which one to change.
3. **Set the boundary.** Use the files the user named. Otherwise use the file with the cause and its test. The default limit is three files and one behavior; only the user or the governing workflow can widen it. If a correct fix needs a caller, a shared type or a dependency, say why and ask when the user limited the files.
4. **Patch.** Change the cause, not the symptom. Keep the public interface and unrelated lines as they are.
5. **Check.** The new or existing test must fail before the patch and pass after it. Then run the tests of the direct callers.
6. **Read the diff.** Remove anything the fix does not need.

After a failed check, go back to step 2 with the new output. Repair at most twice on the same theory; then the theory is wrong, so report what was ruled out.

**Example.** `parse("a,,b")` returns two fields instead of three. Cause: `split(",").filter(Boolean)` drops empty fields. Adding a special case for `",,"` would make the test green and leave `"a,"` wrong. Remove the filter, test both inputs, and check the callers that relied on having no empty strings.

## Safety

- Existing files need a fresh inspection right before the change. A partial inspection allows an exact edit inside the part you read, never a whole-file overwrite.
- Do not weaken tests, add a skip, or raise a timeout to get a green result.
- When the fix relies on a library's behaviour, check the installed version and keep that dependency evidence for the report.
- Stop for a migration, a security decision or an interface change; these need the user.

## Report

Give the cause, the change and the check with its result, before and after. Name checks that were not run and callers that could be affected. For how to judge validation evidence, read [references/CODE-SCOPE-AND-VALIDATION.md](references/CODE-SCOPE-AND-VALIDATION.md).

## Pi Adapter

Only when the `reliability_*` tools are present:

- Set the scope with `reliability_scope`; the host enforces paths, tools, budgets and exact validation commands. Narrow the root of a recursive search that would enter forbidden folders.
- Every `bash` or `powershell` check needs a confirmed coding scope and a single-use approval for that exact command. `/reliability map <criterion_id> bash <exact command>` only links the result to a criterion.
- Partial reads allow one unique exact `edit` inside the span; `write` needs a full current read.
- Record library contracts with `reliability_evidence`, action `record-dependency`. The completion gate needs this for each external package in changed static imports, and an exact-diff review for ambiguous changes.
- Completion needs mapped, host-observed validation. Finish plan steps with `reliability_record_progress` or `reliability_submit_worker_result`; editing Markdown does not count.
- After a changed instruction, do not repair until the user has run `/reliability input confirm`; check older results again afterwards.
