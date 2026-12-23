---
name: fix
description: "Fix a reported issue end-to-end with focused changes and verification."
argument-hint: "[issue/context]"
disable-model-invocation: true
license: MIT
---

Fix the reported issue and show that the reported symptom is gone. Input is the text after the command, or the request in the invoking message.

If the input is a review finding labeled low, minor, P3, P4, nit, optional or suggestion, or no failure on a real user path has been shown, start with the gate below.

## Workflow

1. **List the requirements.** Take them from the request and the project's sources, including behavior that must stay. Keep assumptions separate. Note checks that already fail before your change.
2. **See it fail.** Get a repeatable signal for the actual symptom: a failing test, a command, a request, a replayed trace. If the cause is not obvious, reduce the case and test one hypothesis at a time, with a check whose result differs if you are wrong. If the environment is not available, work from logs and code, call the cause inferred, and name the evidence that would confirm it.
3. **Fix the cause.** When practical, write the regression test from step 4 first. Make the smallest coherent change at the place where the wrong state is created, not where it becomes visible. Look for sibling callers with the same mistake. Keep compatibility, validation, cleanup and cancellation as they are.
4. **Add a test that would have caught it**, at the boundary where the bug occurs, when practical. Take the expected value from the requirement, not from the new code. See it fail without the fix for the intended reason.
5. **Run the original scenario again**, then the affected checks. For a performance fix, compare equal workloads and check that the results are the same. Remove temporary instrumentation.
6. **Compare the final diff with the list from step 1.** Each requirement is satisfied, unmet or unverified, with a code reference or an observed result. Fix deviations inside the scope and check again. Do not say done while a required behavior is unmet or unverified. Name the gap.

Do not reset, stash or commit other work to get a clean reproduction, and do not weaken or skip a check to get a green result. Redact secrets in commands, traces and reports.

Report the cause, the change, the commands with their results, the outcome of the comparison in step 6, and what is not verified. A simple fix needs a few sentences.

## Low-impact review findings

This gate keeps a small reviewed change from growing through accepted nits. Before editing, take the user's place and answer each question in one line:

1. **Would a user do this?** Name the realistic path. A sequence that only a test or a contrived setup produces does not count. A path an attacker can choose does.
2. **What does it cost?** Lost work or data, a wrong result they act on, a blocked task, extra steps, or only a cosmetic flaw.
3. **Is the damage one-way?** One-way damage cannot be undone: deleted data, a wrong record saved or sent, a gap in an audit trail, an exposed secret. Two-way damage goes away with a retry, a reload or a correction by hand.
4. **Would the user notice?** Wrong data stored in silence is worse than a visible error.
5. **What does the fix cost?** Production lines and files, compared with the change under review, and any new pattern, abstraction, option or dependency.
6. **How often?** Weigh frequency times cost. Rare and two-way is almost always a deferral.
7. **Does something already catch it?** If the system boundary rejects the bad input, the fix only repeats validation.
8. **Is the fix riskier than the bug?** Changing behavior that others rely on needs more reason than a low-impact finding gives.
9. **Is a cheaper mitigation enough?** A clear error message can turn silent damage into a visible, two-way problem.

Then decide:

- **Fix** when the damage is one-way, or a realistic path leads to a real cost, and the fix fits the size limit. One-way damage outranks the reviewer's label; report such a finding as underrated.
- **Mitigate** when a cheaper change removes the one-way or silent part.
- **Defer** otherwise. Leave the code unchanged and give the answers as the reason.
- **Pre-existing** if the reviewed change did not cause it. Report it, do not fix it here.

**Size limit:** all fixes for low-impact findings from one review together stay inside the files and functions the reviewed change touched, and add no more production lines than that change did. Tests do not count. A wording, naming or cosmetic fix needs no new test. A fix that needs more points at a design problem. Do not edit. Report it as a **design decision** with the component, the proposed approach and its estimated size, because changing the design needs approval. Damage that is one-way still blocks the change until that decision is made.

Compare against the reviewed change with `git diff --numstat <base> <reviewed>` and `git diff --numstat <reviewed>`.

Report every finding once: fixed, mitigated, deferred, pre-existing or design decision, with its answers in short form.
