---
name: review-extended
description: Perform an extended interactive GUI or website review like a human user. Navigate real screens, make plausible mistakes, try to expose failures, and verify recovery and saved state with screenshots and reproducible findings. Use for requested exploratory, adversarial functional, or human-style app testing; ordinary code reviews keep their usual scope.
license: MIT
---

# Extended GUI and website review

Portable instructions requiring authorized browser or GUI tools for live checks.
The active harness owns tool routing, permissions and resource limits.

Use the app as a person with a goal: complete a task, take a wrong turn, recover,
and check the result. Try to expose real failures with plausible mistakes.
Random clicking and screenshots of idle pages do not establish working behavior.

This is a review. Do not fix app code, redesign screens, install tools, publish
findings or start delegates unless the user or applicable policy separately
authorizes that work. Invocation covers live GUI exploration and ordinary
reversible tests within a verified disposable test boundary. Existing runtime
and session authorization always applies.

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

## Select journeys and observable expectations

Read [probe catalog](references/probe-catalog.md) and choose checks that fit the
actual app. Inventory the main screens and controls briefly, then prioritize the
core user goal and consequential writes. Set and state a finite time or scenario
budget proportional to the request. A focused component needs fewer journeys
than a whole-app review. Expand coverage when evidence points to shared risk.

For each selected journey, record the starting state, user goal, expected outcome
and its basis: user requirements, domain examples, accepted previous behavior or
established control semantics. Do not derive correctness solely from the app's
source, tests or success toast. An unknown business rule becomes a question or
verification gap; do not invent a rule. Observe actual state through a fresh
read/reopened record as well as immediate feedback where persistence matters.

## Explore as a human

For each journey:

1. Start from the ordinary entry point and complete the task through visible
   controls. Assess first-time comprehension, feedback and the resulting output.
2. Introduce meaningful mistakes. Think of a hurried, distracted, mistaken or
   returning user: wrong record/button, invalid paste, repeated submit, Back,
   refresh, cancel or stale tab. Choose only plausible actions with known effects.
3. Try the recovery path. Check retained input, understandable errors, focus,
   cancellation/undo when offered, retry and return to the intended task.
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

## Confirm findings and finish

Read [report template](references/report-template.md). Minimize a failure to
clear steps from a known state. Confirm it again when safe; a destructive or
intermittent failure can be reported with the actual evidence and frequency
without forcing another damaging attempt. Separate observed defects, suspected
causes, uncertain expectations and pre-existing issues for change-scoped reviews.

Stop when the selected journeys have evidence, the budget expires, or a safety
boundary/required capability blocks further progress. Do not keep repeating a
failing driver or expand into load testing or unrestricted security scanning.
An effect outside the approved test boundary stops the affected experiments.
Preserve evidence and report the state before attempting cleanup.

Restore browser-local settings/fault controls and only review-owned fixtures or
processes within existing authorization. Verify cleanup; report leftovers. Close
only sessions/tabs you own as required by the runtime, preserving user sessions.

Deliver a scoped outcome, coverage ledger and reproducible findings. Each planned
check is PASS, FAIL, BLOCKED or NOT RUN with evidence or a reason. Prioritize
using the applicable review criteria; distinguish correctness/data/security
blockers from cosmetic concerns and unsupported preferences.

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
