# Safety Guard: native OMP delete/move policy decision

Status: **approved by the user on 2026-11-29: fresh human approval each time**. The user selected “Fresh human approval each time (Recommended)” in response to the policy question. This authorizes the bounded implementation assignment below; implementation and independent review remain unfinished. Safety Guard remains 0.3.3 in the integration checkout, with unchanged package tree `53825b24e71165752002ea41f66b57e22bc24a95`.

[Worker contract](omp-safety-guard-worker-contract.md) · [Current integration contract](omp-current-contract.md)

The implementation attempt has since stopped at a supported-host prerequisite. Public static inspection and pre-execution events report `.env`, but stock native replacement/deletion recover and mutate `nested/.env`. Parent verified the restored package and frozen evidence in `reports/omp-readiness/waves/safety-guard-target-binding-parent/audit.json`. The policy is approved; implementation is blocked on binding that approval to actual targets. No further user policy choice is pending, and the untested partial refactor is not accepted for integration.

## Why a decision is needed

OMP's native edit supports deletion, moves and multi-file patches. Existing Pi edit grants identify tool, resolved path and working directory; they do not distinguish these actions from content replacement. Applying those grants to the new actions would broaden their authority. The approved worker contract requires stopping before changing approval semantics.

Actual direct and nested OMP calls report the move source in their convenience path fields while omitting the destination. The public native inspector reports both. The diagnostic observer refused execution; the synthetic source and destination retained their original bytes. This is a port compatibility gap, not a demonstrated bypass of a shipped OMP adapter.

## Approved policy: fresh human approval

When Safety Guard is enabled, native edit requests containing a delete or move require a fresh human decision, including actions on otherwise unprotected paths. Inspect every source and destination through the public native inspector before evaluating the request. Existing content-only edit behavior and Pi behavior remain unchanged.

Present the entire proposed operation set and its resolved sources/destinations. Bind approval to the exact patch, working directory, session and inspected targets, then revalidate before execution. One approval permits that invocation only. A repeated invocation requires another decision. Mixed content/delete/move patches use the same single decision for the complete invocation.

Do not reuse or persist edit-path grants for an invocation containing delete/move. Optional model review cannot authorize it. Closing, cancellation, deadline, missing UI, failed inspection or changed targets refuse the invocation without mutation or new grants. Preserve existing on-disk formats and ordinary content-only grants.

## Unselected alternative: refuse native delete/move

While Safety Guard is enabled, refuse native edit requests containing delete/move before mutation, with a clear explanation. Continue adapting ordinary content edits and the other approved guard behavior. This deliberately leaves native delete/move unavailable through the guarded tool until a separate policy is approved.

## Verification after the choice

Use harmless synthetic files and the real direct native edit and nested eval transport. Check ordinary content behavior against the Pi baseline. For the chosen policy, verify source/destination and multi-file inspection; protected source/destination handling; exact operation binding; refusal on cancellation, unavailable UI and retargeting; no cached or model approval; no new stored grant; and byte-exact refusal/approved outcomes. Repeat meaningful cases from source and the final extracted archive in OMP, with Pi regressions. Required independent Sol/Neon reviews follow parent integration.

The original diagnostic worker is terminal with no package changes. The user's decision resolves its approval-policy stop condition and authorizes a new isolated implementation assignment under the updated worker contract. Preserve the original diagnostic evidence. Package acceptance, publication and installed-host replacement remain unauthorized; fresh Sol/Neon review and parent verification remain required.
