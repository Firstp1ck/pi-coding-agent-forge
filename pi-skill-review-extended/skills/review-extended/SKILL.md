---
name: review-extended
description: Discover GUI workflows for exploratory testing and record them in a shared project file. For live reviews, test ordinary use, mistakes, recovery and save/resume. Have a different agent verify and fix each failure, the original finder review the fix, and a fresh GUI reviewer look for more. Ordinary code reviews keep their usual scope.
license: MIT
---

# Extended GUI and website review

Portable instructions requiring authorized browser or GUI tools for live checks.
The active harness owns tool routing, permissions and resource limits.

A workflow is a sequence of at least two deliberate GUI actions that a user
takes toward a specific goal with an observable outcome. Actions include
pressing buttons, scrolling, dragging, typing, keyboard shortcuts and touch
gestures. Count a continuous drag or scroll as one action. Waiting, observing
the result and taking screenshots do not count.

Discover workflows as thoroughly as possible across the whole requested scope,
including short two-action journeys, unusual paths, mistakes, cancellations,
interruptions and recovery. Exercise each selected workflow repeatedly.

For discovery alone, follow [workflow collection](references/workflows.md).
Update the project catalog from available evidence, preserve existing results
and stop before live execution or repairs.

For live reviews, the main agent coordinates sequential reviews and repairs.
Invocation includes
reversible tests inside a verified disposable boundary, a shared workflow
catalog and focused local fixes for verified failures in the authorized project.
Honor review-only requests.
Never assume permission to edit a third-party target, install tools, publish,
deploy or redesign the app. Runtime and session limits always apply.

## Establish the target and test boundary

Read [runtime and safety](references/runtime-and-safety.md) before interacting.
Resolve the app/URL, current build or revision, requested scope, intended users,
main tasks, available roles and relevant requirements from existing context.
Ask only for missing information that blocks useful work.

Verify where writes and external effects go. A local frontend can use production
services. Confirm the relevant database/storage and any notification, payment or
webhook destination without exposing secrets. Use disposable accounts and data
with a unique run marker. If isolation or authorization is missing, continue safe
read-only checks and mark affected mutation probes BLOCKED. Do not ask again for
individual reversible actions already covered by the verified boundary.

Fixture setup is part of that boundary: signup, verification and password reset
may send real messages. A request to test a feature or use disposable accounts
does not authorize newly discovered shared/production destinations or real
external effects. Report the mismatch before writing, then use an isolated path
or obtain authorization covering those actual effects if it is not already given.

Check target readiness before navigation. Use the current harness's approved
browser/GUI/device tools and an owned session. Never open or foreground desktop
windows. A missing or failed required driver is a coverage gap; follow the
runtime's allowed retry/fallback rules. Resizing a browser is not device testing.

## Collect workflows and choose repetitions

The main agent reads [workflow collection and execution](references/workflows.md)
and any existing shared workflow catalog before planning. Use the requested
file, the project's existing catalog or, by default, `docs/gui-workflows.md`
under the app or package root. Choose workflows from the user's actual tasks,
requirements and usage guides. Ask for missing context when it would change
the review. Label workflows inferred from the UI as assumptions.
Map all supported routes you can identify before choosing a test subset.

Read [probe catalog](references/probe-catalog.md) to choose plausible deviations
for those workflows. State a finite time and pass budget. Keep the full
inventory even when only some routes fit the test budget. For each selected
workflow, complete the normal route, then repeat it at least twice with a different
deviation on each repeat. Report a blocked or unfinished repeat explicitly;
one successful run does not establish recovery coverage.

Record each workflow's starting state, user goal, expected result and independent
basis. Include completion, safe exit and return points. Do not derive correctness
solely from source, tests or a success toast. Unknown business rules become
questions or verification gaps. Check saved results through a fresh read.

## Assign one GUI agent per round

The parent collects scope, establishes the test boundary and briefs exactly one
separate agent to execute all selected workflows and repeats sequentially. Reuse
that agent for the round and its fix reviews. Keep its identity available. The
parent does not run a second GUI exploration alongside it. Follow the ownership,
handoff and unavailable-delegation rules in
[workflow collection and execution](references/workflows.md).

## Explore as a human

The GUI agent follows these steps for each workflow and its repeated passes:

1. Start from the ordinary entry point and complete the task through visible
   controls. Assess first-time comprehension, feedback and the resulting output.
   [Check placement](references/workflows.md#check-placement) against how often
   the intended users need each action or setting in this context.
2. Introduce meaningful mistakes. Think of a hurried, distracted, mistaken or
   returning user: wrong record/button, invalid paste, repeated submit, Back,
   refresh, cancel or stale tab. Choose only plausible actions with known effects.
3. Try the recovery path. Check retained input, understandable errors, focus,
   cancellation/undo when offered, retry and return to the intended task.
   At an interruption, identify the visible options to continue, retry, cancel,
   leave, save or resume. Exercise the relevant paths and verify what happens to
   unfinished work. A safe exit or completed return must be observable; a spinner,
   dismissed dialog or vanished error alone is not an endpoint.
4. Reopen or reload relevant views. Check for missing/duplicate writes, stale
   results, partial state and disagreement between detail/list/derived outputs.
   Treat an uncertain save outcome as uncertain until an independent read settles it.
5. Inspect the rendered result and capture important transitions and defects.
   Observe console/network errors or relevant logs when tools expose them.
   A handled validation response is not automatically a defect.

Cover keyboard-only operation, focus/overlay exits, navigation continuity and a
materially different viewport or zoom when applicable. Include a returning-user
path. Mark unavailable checks explicitly rather than silently dropping them.

Add targeted failure probes where features and tools support them: delayed or
failed requests, out-of-order search, session expiry, role boundaries, stale
updates, imports/uploads, batch actions, clipboard/download outputs, and job
interruption. Use benign fixtures. Label injected failures and their mechanism;
a simulated response does not prove a real backend failure or guarantee.

After an interaction times out, inspect current state before repeating it. A
deliberate repeat-click experiment is different from blindly retrying a tool.
Never substitute direct API calls, DOM manipulation or test hooks for the GUI
journey. They may provide bounded diagnostics or supplemental authorized probes,
clearly identified as such.

## Confirm findings and hand off

Read [report template](references/report-template.md). Minimize a failure to
clear steps from a known state. Confirm it again when safe; a destructive or
intermittent failure can be reported with the actual evidence and frequency
without forcing another damaging attempt. Separate observed defects, suspected
causes, uncertain expectations and pre-existing issues for change-scoped reviews.

End the exploration round when the selected journeys have evidence, the budget expires, or a safety
boundary/required capability blocks further progress. Do not keep repeating a
failing driver or expand into load testing or unrestricted security scanning.
An effect outside the approved test boundary stops the affected experiments.
Preserve evidence and report the state before attempting cleanup.

Restore browser-local settings/fault controls and only review-owned fixtures or
processes within existing authorization. Verify cleanup; report leftovers. Close
only sessions/tabs you own as required by the runtime, preserving user sessions.

## Repair failures and continue

The main agent runs the [repair and review loop](references/workflows.md#repair-and-review-loop).
Set finite limits for the whole run, fresh rounds and repair attempts up front.
For each FAIL, spawn a different agent to independently verify and fix it.
Before editing, the repair agent [counts the user's actions](references/workflows.md#count-actions-and-assess-alternatives)
and checks whether a shorter route or better placement fits the existing design
and architecture.
Reduce unnecessary clicks and other effort where compatible.

Resume the exact GUI agent that found the failure. Have it repeat the journey,
recount the actions and reassess placement and usability against the best
alternative it can identify. Record the comparison and rationale in
the report.

Once the round's findings have dispositions, the main agent
must spawn a fresh GUI reviewer to look for further failures, even if every
fix passed. A successful recheck alone never ends the loop. Stop on a complete
fresh round with no FAIL, a binding limit or a blocker. An initial clean round
also ends the review. In review-only mode, report after exploration.

After each round and fix review, the main agent updates the
[shared workflow file](references/workflows.md#shared-workflow-file). Keep only
three sections in order — **Workflows found**, **Workflows tested** and
**Potential workflows**. Rate each tested route `PASS`, `FAIL` or `FIXED`.
Keep detailed history in the report and link the file there. Review-only
mode leaves the checkout unchanged unless the user requests documentation.
If writing is unavailable or excluded, include the proposed Markdown and the
reason in the report.

Deliver a scoped outcome, coverage ledger and reproducible findings. Each planned
workflow pass is PASS, FAIL, BLOCKED or NOT RUN with evidence or a reason. Include
the collected workflow catalog, the deviation and endpoint for each repeat, and
an interruption table showing exit/reentry options and actual save/resume results.
Prioritize using the applicable review criteria; distinguish correctness/data/
security blockers from cosmetic concerns and unsupported preferences.

Capture, inspect and show representative screenshots and relevant failure states
using the active client's supported image display. If capture or agent pixel
inspection is unavailable, the affected visual/layout checks cannot PASS.
If only client image display fails after successful agent inspection, retain
that inspection evidence and report the separate display gap. A file path alone
proves neither pixel inspection nor successful image display.
Keep credentials and personal data out of retained artifacts. Report actual live
interaction, persistence and visual evidence separately from source inspection,
mocked faults, viewport emulation and untested platforms. This review does not
certify whole-app security, accessibility or release readiness.
