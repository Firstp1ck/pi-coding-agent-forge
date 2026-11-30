# WebUI startup ownership prerequisite

Remote WebUI can time out while starting a supervised backend and leave the new supervisor and RPC child running. The companion owns its HTTP child, but the existing supervisor API returns no receipt identifying resources created by that startup. Its controller attachment fences another controller, and its shutdown stops the whole scope.

Implement a supported WebUI startup handle that can cancel only its own provisional resources, even when its HTTP child is unresponsive. Preserve pre-existing sessions, resources adopted by another controller, normal detached success and existing direct-launch behavior.

## Decision and ownership

This is a separate shared-package prerequisite under the resumed all-100 goal and accepted REMOTE-ASTRA-R1-03 cleanup requirement. The parent authorizes a local, reversible implementation within the ownership limits below. It does not authorize broader shutdown authority, host adoption, publication or a retry of any provider-rejected task. The previous Remote package-only worker correctly stopped at its boundary; that boundary is unchanged.

One isolated GPT Sol 6.1 high writer owns `pi-package-webui/**` only. The parent owns shared plans, the ledger, integration and finding dispositions. The worker may not edit Remote, utilities, Qt, root dependencies, user edits or another package, and may not spawn children. Use a separate tool-created worktree from the committed parent checkpoint; uncommitted user changes stay out.

Read the current integration contract, `omp-remote-webui-astra-fixes-contract.md`, the Remote prerequisite handoff and `reports/omp-readiness/waves/sol-astra-replacements/remote-startup-prerequisite.json`. The handoff is retained at `/mnt/SSD_NVME_4TB/Development/Reviews/remote-webui-astra-fixes-sol-20261129/handoff.md`. Its copied independent recipes and actual default-supervised results are the behavioral baseline. Current WebUI is 0.11.5; Remote 0.1.11 has separate accepted A1/A2 fixes and an unresolved A3.

## Required interface behavior

Provide one supported WebUI library boundary for preparing a startup, passing its identity into the HTTP/server startup, committing it after matching readiness, and cancelling it on failure. Exact export names and private transport encoding are implementation choices; document the actual contract. The caller must receive its handle before the launched HTTP process can create supervised resources. A health result from another startup must not commit this handle.

The supervisor is the authority for tab ownership and adoption. It must record ownership as part of creating each resource, rather than infer it from PID lists, port ownership, filesystem snapshots or elapsed time. Pre-existing tabs are never assigned to the new startup. A newly launched supervisor is owned only while its startup receipt remains authoritative and no other controller has adopted it.

Cancellation must work through the supported handle without attaching as an active controller, fencing a controller, sending scope-wide shutdown, or trusting arbitrary caller-supplied tab/PID lists. Authentication must bind the request to the startup and supervisor incarnation. Reuse established local authentication and built-in cryptographic primitives. Keep private capabilities out of argv, health responses, events, logs, provider messages and persisted tab/session metadata. Do not add a global grant or human approval bypass.

Another server controller taking over the resources constitutes adoption. Adoption and cancellation must have a defined atomic ordering: if adoption wins, the old handle cannot terminate those resources; if cancellation wins, a later attach cannot recover or restart the cancelled provisional resources. A cancellation helper's own management connection must not count as adoption. Disconnection alone must not silently commit a failed startup.

Commit transfers provisional resources to normal retained-session management. After commit, cancellation with that handle is a no-op with an explicit result. Repeated cancel/commit calls and lost/retried responses must not duplicate children, reapply effects or acquire unrelated resources. Reject stale, foreign, unknown or unauthenticated handles before mutation. Bound outstanding startup records and release terminal records without enabling replay against a successor supervisor.

Account for in-flight create/replace operations so they cannot spawn an unowned late child after cancellation settles. Await owned child exit and report cleanup failures explicitly. Use existing exact-process termination machinery and bounded escalation. Never scan process names or kill a port owner. The existing 12-second readiness deadline stays unchanged; cleanup has a separate finite documented deadline, and failure cannot be reported as a ready/detached success. Do not use scope shutdown if an ownership/adoption check is unavailable.

Do not change the ordinary SIGTERM retention policy or disable supervision. Existing direct launches without a startup handle keep their current semantics. Preserve Pi/OMP backend selection, stored sessions, RPC payload fidelity, native update/restart fences, state incarnation checks and user-facing authentication/PIN/LAN policy.

## Compatibility and delivery

Bump WebUI's patch version for the added public capability, expected 0.11.6. Keep existing clients and stored data compatible wherever the new capability is unused. Advertise and check protocol support before a new caller takes controller ownership. A live older supervisor that cannot honor the handle must produce a clear bounded refusal without fencing it, replacing it, stopping its sessions or silently falling back to broad cleanup. Do not migrate or restart live supervisors during verification.

The worker changes no first-party consumer ranges. The parent will identify consumers that use the new API and raise their minimum and version when integrating that consumer. Remote integration is a later sequential unit. Qt does not acquire a new minimum merely because it exists in the repository. Required versions remain unpublished until a separately authorized release.

Keep README usage and essential retention behavior in the human guide, complete compatibility/failure behavior in TECHNICAL, and API/protocol, implementation and contributor checks in DEVELOPMENT. Do not expose private paths or capability values in guides or evidence summaries.

## Verification

Use the actual shared implementation and production-default supervisor. A copied companion fixture may call the new WebUI boundary; do not edit the Remote product package or label a fixture as integrated A3 closure.

| Case | Required independent observation |
| --- | --- |
| Baseline populated timeout | Original helper leaves the new supervisor/RPC alive before containment; retain the failure |
| New populated timeout | Pause the exact launched HTTP child before readiness; cancel removes its provisional RPC child and newly owned supervisor before harness cleanup |
| New empty timeout | Failed empty startup leaves no owned HTTP/supervisor process |
| Pre-existing scope | Failed startup preserves independently identified retained supervisor, tabs, session bytes and usable RPC |
| Concurrent launch | A different launch's resources survive cancelling this launch |
| Adoption | A newer controller can adopt resources; the old handle cannot cancel them or fence that controller |
| Cancellation ordering | Exercise create/replace overlap and both adoption/cancel orderings; no late owned child or delayed fixture write |
| Successful startup | Matching readiness commits; HTTP/backend outlive the caller, and later cancel does not stop them |
| Replayed/foreign/stale request | Explicit bounded result, no unrelated mutation and no successor-instance effect |
| Older supervisor | Refuse the unsupported ownership feature without attachment/fencing or retained-session changes |
| Pi and OMP | Actual backend startup and cancellation on both hosts; no external inference |

Use the existing independent `populated`, `empty` and pre-existing recipes as the expected resource model. Copy them before adapting. Tests must fail on the old behavior or on a narrowly reverted ownership guard; an import failure alone is not behavioral sensitivity evidence. Test the real authenticated local transport, not only a mocked handle. Verify the HTTP-unresponsive case before claiming that an in-process cleanup callback solves the prerequisite.

Run appropriate existing supervisor/protocol/client and full WebUI checks on exact source and a separately extracted final archive. Keep runtime archives clean and separate from contributor test copies. Reproduce archive bytes/modes, protected policy/session behavior and first-party minimum exports. Retain non-green baseline checks as such; focused tests do not waive them.

All executable checks use `~/.local/bin/t3-build` before private allowlisted HOME/XDG/agent/TMPDIR. Put all new artifacts beneath `/mnt/SSD_NVME_4TB/Development/`. Use bounded loopback-only network and private PID/mount namespaces for resistant-child probes. Observe owned process absence before harness teardown, preserve retained controls and account for every owned process. No real sessions, credentials, LAN interfaces, kernel modules, external inference, installed dependency writes, foreground windows, publication, push or CI.

Capture actual native/browser behavior with finite output/time/request bounds. Preserve raw terminal/browser records, inspect and show nominated PNGs, and distinguish diagnostics from acceptance screenshots. Do not synthesize terminal success cards. Retain failed attempts and exact commands/exits.

## Handoff, review and stop conditions

Commit package paths only. Write unique ignored `handoffs/omp/webui-startup-ownership.md` and `reports/omp-readiness/screenshots/pi-package-webui/startup-ownership/` artifacts in the isolated checkout. Report identity, base/result commit and package tree, changed paths, exact commands/exits, before/after behavior, source/archive identity, inspected captures, cleanup, failures, omissions and integration instructions. Do not replace canonical WebUI provenance or declare package readiness.

Stop if the implementation requires broader cancellation authority, changing existing authentication/LAN/approval policy, modifying another package, adopting live hosts, inferring ownership from snapshots, weakening update admission, or an incompatible session migration. Report concrete evidence and leave the affected product boundary unchanged. Ordinary implementation choices inside the stated ownership contract do not require another permission request.

After parent integration and independent verification, fresh Sol and Astra R1 review this new shared API against this contract. At most one bounded R2 follows accepted R1 fixes. This does not reopen earlier WebUI review findings. Remote retains its two original reserved R2 slots; those run only after a separately integrated A3 consumer patch. No R3 or acceptance waiver is created.
