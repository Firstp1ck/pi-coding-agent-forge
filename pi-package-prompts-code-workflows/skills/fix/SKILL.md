---
name: fix
description: "Fix a reported issue end-to-end with focused changes and verification."
argument-hint: "[issue/context]"
disable-model-invocation: true
---

The invocation input is the text the user supplied with this skill: the words after its command (such as `/<skill>` in Claude Code, `/skill:<skill>` in Pi, or `$<skill>` in Codex) or the request in the message that invoked it. It may be empty. Expected form: `[issue/context]`.

Fix the reported issue end-to-end.

Issue/context: the invocation input

Low-impact review findings:
Apply this gate when the input is a review finding labeled low, minor, P3, P4, nit, optional, or suggestion, or when no failure on a real user path has been shown. Before editing, put yourself in the user's place and answer each question in one line:
1. Would a user do this? Name the realistic path that reaches the problem. A sequence that only a test or a contrived setup produces does not count; a path an attacker can choose does.
2. What does it cost the user when it breaks? Lost work or data, a wrong result they act on, a blocked task, extra steps, or only a cosmetic flaw.
3. Is the damage one-way or two-way? One-way damage cannot be undone: deleted or overwritten data, a wrong record saved or sent, a gap in an audit trail, an exposed secret. Two-way damage goes away when the user retries, reloads, or corrects it by hand.
4. Would the user notice? A visible error or obviously wrong output costs less than wrong data that is stored or reported silently.
5. What does the fix cost? Count the production lines and files it would change, compared with the change under review, and name anything new it adds: a pattern, abstraction, option, or dependency.
6. How often does it happen? Weigh frequency times cost. A rare problem with two-way damage is almost always a deferral.
7. Does something already catch it? If a check at the system boundary already rejects the bad input or state, the fix only repeats validation.
8. Is the fix riskier than the bug? A fix that changes behavior other code or users rely on needs more reason than a low-impact finding gives.
9. Is a cheaper mitigation enough? A clearer error message or a visible warning can turn silent damage into a visible, two-way problem in a line or two.

Decide from the answers:
- Fix it when the damage is one-way, or when a realistic path leads to a real cost, and the fix fits the size limit. One-way damage outranks the reviewer's label; report such a finding as underrated.
- When a cheaper mitigation removes the one-way or silent part of the damage, apply it instead of the larger fix.
- Otherwise leave the code unchanged and report the finding as deferred, with the answers as the reason.
- Weaknesses the reviewed change did not cause are pre-existing. Report them; do not fix them here.

Size limit: together, the fixes for low-impact findings from one review stay inside the files and functions the reviewed change touched, and add no more production lines than that change did. Tests do not count toward the limit, and a wording, naming, or cosmetic fix needs no new test. If a fix needs more, the finding points at a design problem in the component. Do not edit; report it as a design decision with the affected component, the proposed approach, and its estimated size. Changing the design is a separate task that needs approval.

Workflow:
1. Read the reported symptom, applicable project instructions, affected code and tests, and current worktree state. Distinguish intended behavior, observed failures, and baseline failures. Record a short checklist of the issue's requirements and applicable constraints, including behavior that must be preserved, using the user's request and authoritative project sources. Keep assumptions separate and do not invent requirements. For low-impact review findings, apply the gate above first and continue only with the findings it keeps.
2. Establish a repeatable signal for the actual symptom: a focused failing test, CLI/HTTP reproduction, trace replay, or relevant captured evidence. Run it before relying on it. For a straightforward cause, keep the investigation short. For an ambiguous failure, minimize the reproduction, rank falsifiable hypotheses, and test one distinguishing prediction at a time.
3. If the failing environment is unavailable, use logs/traces and bounded inspection, clearly label inference, and name the evidence that would confirm it. Do not claim a reproduction or verified fix you could not observe. Seek a missing consequential decision or access when it blocks safe progress.
4. Add a regression test at a boundary that catches the real bug when practical. Derive its expected result independently and observe it fail for the intended reason. Implement the smallest coherent fix while preserving compatibility, validation, resource cleanup, and cancellation behavior.
5. Re-run the original scenario and affected checks. For a performance regression, compare equivalent workloads and confirm result correctness. Remove temporary instrumentation.
6. Before declaring completion, review the final diff and verification evidence against the requirements checklist. Mark each item satisfied, unmet, or unverified, with a concrete code reference or observed check result appropriate to the requirement. Check for scope drift, low-impact fixes that exceed the size limit, changed preservation constraints, and weakened or skipped checks. Resolve confirmed deviations within the authorized scope, rerun affected checks, and reassess the affected requirements. Do not silently waive requirements or claim completion while required behavior remains unmet or unverified; report the exact gap or blocker. Scale review effort to risk and follow the project's independent review rules when applicable.
7. Report root cause, changes, commands/results, the requirements review outcome, and unverified limits. For each low-impact finding, report whether it was fixed, deferred, pre-existing, or raised as a design decision, with its one-line answers. Keep the checklist and report concise for a simple fix.

Constraints:
- Keep changes focused.
- Avoid unrelated refactors unless required.
- If blocked, explain exactly what's missing.
- Redact secrets in commands, traces, and reports. Do not reset, stash, or commit unrelated work to obtain a clean reproduction.
- Investigation and test effort should follow risk. A simple fix does not require a full debugging ceremony, new dependencies, or delegation.
