# Extended review report

Scale the report to the work. Keep evidence close to the finding and avoid
screenshots that repeat the same state. Keep the shared workflow file in the
project and deliver the full report in chat unless requested elsewhere.
Show captured images through the active client's supported display.

## Scope and outcome

Record the target, revision/build when available, reviewed tasks, environment
and isolation evidence without secrets, test roles, driver, viewports/devices
and selected workflow/pass budget. Name each round’s GUI agent and its actual
execution role; disclose a user-authorized parent-only override or unavailable
delegation. Explain intentional exclusions and unavailable capability.

Give a scoped outcome:

- **FAIL:** an observed failure remains unresolved. List coverage gaps as well.
- **INCOMPLETE:** no open failure, but a required check or fresh round lacks
  evidence or could not run. Identify what would unlock it.
- **PASS within reviewed scope:** all required checks passed on the final candidate with sufficient
  evidence. State exclusions; do not imply whole-product release readiness.

An observation without a known expected business rule is a question or evidence
gap, not a confirmed defect. Use applicable project review priorities. A narrow
reach does not excuse a demonstrated correctness, data-integrity or access defect.
For change reviews, separate pre-existing weaknesses from introduced findings.

## Collected workflows

Link the [shared workflow file](workflows.md#shared-workflow-file) and identify
the workflows added or updated. Keep the detailed pass ledger and repair
history in this report. If the file could not be saved, include its proposed
three sections and the reason. Summarize goals, starting conditions,
ordinary routes, interruptions and expected outcomes. Separate selected
workflows from those collected but not run. Record any missing user context.

Summarize [placement](workflows.md#check-placement) for reviewed workflows.
Give the expected frequency and its basis, the current location and why to
keep it or move it to a named alternative. Flag assumptions and group similar
decisions. Include the original finder's reassessment for any repaired route.

## Coverage ledger

Give each normal and deviating pass its own row. Include planned but unfinished
passes so a successful normal route cannot hide missing repetition or recovery.

| Workflow / pass | Starting state and deviation | Expected result and basis | Status | Endpoint and evidence or reason |
| --- | --- | --- | --- | --- |
| ID / normal, correction or interruption | Fixture and named step; normal route or specific wrong turn | Requirement/domain example/convention | PASS / FAIL / BLOCKED / NOT RUN | Verified completion, safe exit, reproduced failure or execution gap |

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

## Interruption and return results

For each tested interruption, distinguish what the UI offers from what was
executed and verified. Use available, absent, unknown or untested for Save and
Resume availability; give each execution check its coverage status. Do not label
an absent optional feature FAIL without a violated expectation.

| Workflow / pass and interruption | Visible exit / reentry choices | Save and resume availability | Retained work and actual return endpoint | Status / evidence |
| --- | --- | --- | --- | --- |
| ID and step where work stopped | Continue, correct, retry, cancel, leave or restart as actually offered | State each separately and what was exercised | Fields, workflow position, browser/server persistence, missing/duplicate effects and next safe action if unfinished | PASS / FAIL / BLOCKED / NOT RUN with evidence or reason |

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
   from the observed failure. Keep the finder’s report separate from the repair agent’s edits.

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

## Repair history and final outcome

Keep each original FAIL in its round’s ledger. Add one row per repair attempt.

| Finding and round | Original finder | Repair agent and independent verification | Change and checks | Same finder’s GUI recheck and evidence | Remaining issue |
| --- | --- | --- | --- | --- | --- |

For each attempt, include a short [action comparison](workflows.md#count-actions-and-assess-alternatives)
here. Keep these details outside the three-section project catalog.

| Route and input method | Start → actual endpoint | Ordered actions | Count by type and total |
| --- | --- | --- | --- |
| Before / after / alternative | Identify any stop at failure | Mark retries or workarounds | Observed, reconstructed or unknown |

Give the change in clicks and total actions only for comparable outcomes.
Include the repair agent's decision and the original finder's independent
usability judgment, best alternative and reason for keeping or changing the
route. Distinguish demonstrated savings from proposals.

Identify the fresh reviewer, candidate and result of each subsequent round.
Record the stop reason and any outstanding failures or missing rechecks. Mark
a finding resolved only after its original finder verifies the correction.
Distinguish a successful recheck from an independent clean round. If repairs
were made and the fresh round could not finish, report INCOMPLETE unless an
unresolved failure requires FAIL.
