# Extended review report

Scale the report to the work. Keep evidence close to the finding and avoid
screenshots that repeat the same state. Use the conversation unless the user or
project workflow requests saved artifacts. Show captured images through the
active client's supported display; do not provide only paths.

## Scope and outcome

Record the target, revision/build when available, reviewed tasks, environment
and isolation evidence without secrets, test roles, driver, viewports/devices
and selected budget. Explain intentional exclusions and unavailable capability.

Give a scoped outcome:

- **FAIL:** a checked behavior demonstrably failed. List coverage gaps as well.
- **INCOMPLETE:** no confirmed failure, but a selected check lacks required
  evidence or could not run. Identify what would unlock it.
- **PASS within reviewed scope:** all selected checks passed with sufficient
  evidence. State exclusions; do not imply whole-product release readiness.

An observation without a known expected business rule is a question or evidence
gap, not a confirmed defect. Use applicable project review priorities. A narrow
reach does not excuse a demonstrated correctness, data-integrity or access defect.
For change reviews, separate pre-existing weaknesses from introduced findings.

## Coverage ledger

| Journey / probe | Expected result and basis | Status | Observed result / evidence or reason |
| --- | --- | --- | --- |
| Name the task and concrete experiment | Requirement/domain example/convention | PASS / FAIL / BLOCKED / NOT RUN | Identify the actual observation or missing capability |

Use exactly one status per planned check:

- **PASS:** executed against the stated target and observed the meaningful
  outcome; check persisted state where applicable.
- **FAIL:** executed and observed a contract violation, with evidence.
- **BLOCKED:** selected for execution but prevented by access, authorization,
  environment, missing expectations or required tools. Include the exact blocker.
- **NOT RUN:** excluded by scope, budget or non-applicability, with a reason.

Split a row if one part passed and another could not run. Do not silently turn
missing evidence into a pass or manufacture a coverage percentage.
For a partially executed selected check, keep only the verified portion PASS
and mark the unverified remainder BLOCKED with its missing evidence/capability.
Use NOT RUN when that remainder was excluded by scope or budget. Capture, agent
pixel inspection and client image display are separate facts: failed display
does not erase a completed inspection, and capture alone does not prove one.

## Findings

For each finding provide:

1. A concise title, impact, applicable review criterion, severity and reach.
2. Target route/view, account role, fixture and starting state.
3. Minimal numbered actions, including the deliberate mistake or injected fault.
4. Expected result with its independent basis, then the actual observed result.
5. Relevant UI screenshots, actual persisted/output checks, and redacted
   console/network/log evidence where available. State unavailable evidence.
6. Reproduction frequency and whether it was safe to repeat. Label simulated
   failures and supplemental API/code evidence separately from GUI execution.
7. A suspected cause or smallest repair when supported, clearly distinguished
   from the observed failure. Do not edit the app as part of this report.

Do not require irrelevant screenshots or database queries to report a clear
keyboard/navigation defect. Conversely, a success toast cannot prove a write.
Source locations help when available; they are not a prerequisite for black-box
findings. Classify preference-only suggestions separately from defects.

## Limits and cleanup

List untested roles/platforms, unavailable visual/diagnostic capture, emulated
versus actual device/assistive checks, and any unresolved expected behavior.
Distinguish safe fault simulation from real service behavior.

Record created fixture IDs and final state: removed/restored, intentionally
retained under authorization, or leftover with reason and next cleanup action.
Include reviewer-owned processes, tabs and restored fault settings when relevant.
Never imply that a crash or blocked cleanup restored the environment.
Confirm cleanup with a fresh read. Report an in-scope app cleanup/delete defect
as a FAIL finding as well as residue; distinguish a demonstrated failure from
an unknown commit outcome after a failed request.
