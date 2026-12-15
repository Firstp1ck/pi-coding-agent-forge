# Managed delegation in Pi Web UI

**Status** Proposed for implementation. No runtime changes. Based on Pi Web UI 0.12.1 at `ca28fc91`.

When I ask Pi to have two agents review a change, I want to keep working in the parent conversation. If I restart the Web UI while one finishes and the other needs an answer, I should be able to see both outcomes, answer the right agent and know which results reached the parent.

## Why Pi should own this

The [Subagents panel](../../pi-package-webui/TECHNICAL.md#subagent-observability) can already show independently launched work. The Web UI only controls runs whose owners expose those actions. Its [overview](../../pi-package-webui/DEVELOPMENT.md#unified-subagent-observability) deliberately filters old terminal rows on startup. Use it to display tasks. Keep the durable record of work owed to a parent separately.

T3 gives us two useful precedents. [Its server](https://github.com/pingdotgg/t3code/blob/8a7ec2a64655773ba1eda8f278059cf1905b01f6/docs/internals/01_architecture.md) records what it accepted before it runs the operation. [Its Pi adapter](https://github.com/pingdotgg/t3code/blob/8a7ec2a64655773ba1eda8f278059cf1905b01f6/packages/provider-pi/src/server/adapter.ts#L190-L197) distinguishes observing provider children from controlling them. Give each Web UI delegation a separate, managed Pi RPC session.

A future [external T3 connection](https://github.com/pingdotgg/t3code/blob/8a7ec2a64655773ba1eda8f278059cf1905b01f6/docs/user/outside-agents.md#available-tools-and-limits) could launch and follow a T3 thread. [T3 checks for its own active parent run](https://github.com/pingdotgg/t3code/blob/8a7ec2a64655773ba1eda8f278059cf1905b01f6/apps/server/src/mcp/OrchestratorMcpService.ts#L3281-L3303) before accepting `delegate_task`. Keep standalone Pi usable without T3 installed.

## First release

Start with local review and research tasks. Users opt in for a persisted project session and see that each child and automatic continuation can consume provider quota. Start with one child, then allow at most three active or reserved children across the Web UI scope. Depth is one. A single participating parent plus three children uses four Pi processes. Other open tabs still consume resources. This limit does not govern external agents.

- Shared workspace, read-only project tools. A dedicated launch profile must enforce the intersection of the parent's permissions and the child allowlist. Disable shell, edits, network tools, delegation, dynamic tool changes and unrelated extensions in the child. This limits Pi tools and gives no OS sandbox guarantee. Refuse launch if the profile cannot be enforced.
- Inherit the parent's current model and effort by default. For review tasks with configured reviewer models, use the assigned slot's model and effort from the parent's [launch settings](../../pi-package-webui/TECHNICAL.md#subagent-observability). Show the effective choice in the task row and reject unavailable settings, unsupported selections and unauthorized fallback. Leave explicit model overrides for later.
- A child may ask a question using the existing blocking request path. A question pauses that child until answered, cancelled or expired. Include question time in the task deadline and report expiry.
- Keep current workflows, external registrations and third-party subagents under their existing owners. They gain no control privileges from appearing beside a managed task.

### Later work

Add writing agents only after isolation tests pass. Use [worktree creation](../../pi-package-webui/lib/server/git-worktree-sessions.mjs) with an explicit base commit, a new branch, empty session and dedicated tab. Reject path or branch reuse. Explain that uncommitted parent edits are absent. Keep changes and show the branch and path on exit, cancellation or partial failure. Leave merging and cleanup to an explicit user action.

Model choice, steering, general child chat, nested delegation, provider handoffs, coordinated rollback and remote agents each need a separate decision. They are outside the first release.

## Who owns the work

Introduce one delegation service under `pi-package-webui/lib/server/`. The active Web UI server owns decisions and the private task records for its agent root and port. The [detached supervisor](../../pi-package-webui/bin/pi-webui-rpc-supervisor.mjs) continues to own Pi processes, pending input and bounded event replay. Keep the supervisor protocol unchanged in the first slice. During an HTTP outage, live children can continue. New launches and result delivery wait for an active controller.

1. **Accept.** Offer asynchronous delegate, status and cancel tools through the [Pi helper](../../pi-package-webui/lib/webui-helper-core.mjs) only for a compatible, supervised, persisted Pi project session. Bind requests to the originating transport, current session, branch of conversation and generation. Verify the binding again before each action. Tool arguments, a shared workspace and general recovery access cannot establish parent authority. Deny child launches, sibling control and stale callers at the server.
2. **Reserve.** Serialize admission and record the caller's stable request ID, input fingerprint, task ID, parent identity, intended child tab ID, effective policy and deadline before spawning. A duplicate with identical input returns the existing task. Reject mismatched reuse. Check capacity and reserve in the same operation. Fence the old controller during replacement. No work starts on a failed storage write.
3. **Launch.** Use a dedicated supervised tab and a fresh session, with only the task brief as conversation context. Verify the child identity and effective model before prompting. Persist intent before dispatch and correlate the prompt with a structured task marker. Attach to an existing matching child on recovery. A missing acknowledgement never justifies sending a second prompt.
4. **Observe.** Follow the child RPC stream. Keep lifecycle, pending question, stop request and delivery state separate. Correlate the final assistant response with the accepted prompt and settlement. Require positive evidence on recovery. Idle state, plain text containing an ID, a process exit or a missing heartbeat alone cannot prove success.
5. **Stop.** A child cancel targets that task only. Stop on the parent cancels its active managed children and suppresses automatic follow-up. Closing an output view has no execution effect. Block settling or replacing a parent with active work until it finishes or the user stops it. If the session changes anyway, quarantine late results for inspection. Bound cancellation, verify process exit and keep the slot occupied when termination is unconfirmed.

Use an atomic, versioned local record per task and a single serialized writer. Keep a private bounded result or a validated reference to the original session, plus IDs, revision, timestamps, failure reason and receipts. Exclude raw RPC streams, credentials and full conversation copies. On reattach, load records and reconcile against the supervisor snapshot and the relevant Pi sessions before enabling mutations. Keep incompatible or damaged state for recovery and disable affected launches. Document retention before release. Purge only resolved records under the agreed policy. Keep outstanding results available and fail closed at capacity.

The [server](../../pi-package-webui/bin/pi-webui.mjs) can preserve sessions on HTTP replacement or SIGTERM. SIGINT requests shutdown. After supervisor loss, reboot or an unconfirmed stop, show interrupted or unknown work until reconciled. Never claim in-flight model requests survived. Old helpers, direct mode, `--no-session` and OMP retain their current behavior without managed launch controls.

### Assign reviewers across separate calls

The [existing slot policy](../../pi-package-webui/lib/subagent-launch-policy.mjs) counts occurrences within one call. Managed delegation needs to count across calls. When reviewer models are configured, reserve the first free configured slot for that parent session in the same operation as capacity. Store the slot ID, occurrence, settings revision, model and effort with the task. Reject if none is free. Replays reuse the assignment. Release it only after confirmed termination or a confirmed pre-launch failure. Keep the current policy for existing tools.

### Contracts to prove in step 0

Use the tab's own RPC stream for typed requests from the helper. Return correlated receipts to that helper through a private command. Prove the round trip works while a tool is active and cannot deadlock behind its own turn. If it fails, stop and revise the transport before building the remaining steps. Validate caller and session on the server. Reject duplicate or replayed events from a previous controller. Do not grant authority from ordinary status messages. Bind the conversation to an ancestor entry and invalidate the binding on navigation away from that branch.

Choose and test finite deadlines for admission, runtime, questions, result delivery and shutdown. Count a child waiting for input against the cap. Prevent answers after cancellation starts, reconcile any pending requests with the supervisor on exit and clear both the parent alert and the child dialog. An incomplete input snapshot requires a warning and a refresh. Never auto-answer.

## Decide what "returned" means

The [workflow extension](../../pi-extension-workflows/index.ts) already sends a result as a follow-up. Scheduling that follow-up, storing the message in Pi and generating another model turn are separate events. The [helper request service](../../pi-package-webui/lib/server/helper-requests.mjs) can also time out while the recipient continues working.

- Record the child's terminal outcome and pending result together. Give it a stable delivery ID. Hold delivery in the record while the parent is busy, compacting, blocked, in an incompatible mode or has queued user work. Recheck eligibility on state changes and attach. Never bypass the parent's prompt restrictions.
- Deliver a bounded result with provenance to the original parent only. Let the receiver check that ID against durable session evidence before accepting a replay. Serialize receipt checks and delivery per parent.
- If dispatch definitely failed before acceptance, keep the result ready. If acceptance is uncertain, look for the matching receipt. Without proof either way, show "Delivery unknown" with the result available to inspect. Never automatically repeat a possibly accepted turn.
- A restart of the HTTP server should cause no duplicate result. Loss of the supervisor or the model process can interrupt execution. Preserve the last known state and require an explicit decision before starting new paid work.

## What the user sees

Ask for delegation in the existing composer. For example, "Have one agent check the retry logic and another check the tests. Tell me where they disagree." Return task IDs and show one row per accepted child. A rejected launch explains why and creates no process or worktree.

Use the existing [Agents views](../../pi-package-webui/public/app.js) in Compact Overview and Activity, Classic Subagents, More → Subagents on phone and tablet, and the existing legacy mobile section. Reuse the same controls and selection across layouts.

| Action | Expected behavior | Failure or exit |
| --- | --- | --- |
| Inspect a child | Show title, model, workspace, execution state and result delivery under its parent. Open read-only output in the existing overlay or terminal view. | Show unavailable output and last known state explicitly. Closing returns focus and leaves work, drafts and checkouts intact. |
| Answer a question | Attention identifies the parent, child and request. Open the existing decision dialog. Route by child generation and request ID. | Keep input after a definite failure. Check an uncertain submission before allowing another send. Retire expired or answered requests. |
| Cancel one child | Confirm the named task, disable duplicate clicks and show "Stopping" until termination is confirmed. Siblings continue. | On failure show the current state and available actions. Stop and result delivery are separate outcomes. |
| Reconnect | Refresh the parent group and pending decisions from authoritative state. Restore selection only if it still exists. | Show a reconnect warning if state is incomplete. Never submit a prompt on page load. |

Keep the [existing lifecycle values](../../pi-package-webui/lib/agent-run-protocol.mjs). Represent pending input, cancellation and delivery separately. Count each child once, even if the session also emits helper events. Exclude managed rows from automatic dismissal while action or delivery is outstanding. Dismissing a row only changes visibility. The [activity controller](../../pi-package-webui/public/activity-agents-controller.mjs) must derive its confirmation from the operation receipt. In `sendDialogResponse` and the one-shot responder, retire a managed question only when the target acknowledges or reconciliation shows it has expired or closed.

## Resource limits and measurements

Classify managed child tabs before tab hydration and preserve the classification through metadata updates. Keep a small task reference in supervisor metadata. Exclude these children from normal tab lists, workspace save and restore, last-tab rules, session summaries, file watchers and ordinary tab mutation routes. Reserve space under the supervisor's 64-tab limit, including other live and starting sessions. Release the process and slot after securing the outcome. A delivery pending at the parent need not keep the child alive.

Send a small state change to the parent's existing event stream and refresh Attention for background decisions. Fetch detail by task ID on demand. Do not copy token streams into task records or create a polling timer per child. Keep [stream backpressure](../../pi-package-webui/lib/server/sse-delivery.mjs) and output-mode negotiation. Rebuild the bounded managed-task index on startup. The [external registry](../../pi-package-webui/lib/agent-run-registry.mjs) remains separate.

Measure a baseline before changing the event path. Replay identical fixtures with one parent, three children, 200 events per second total, 200 registry records and two clients for 60 seconds. Repeat with a slow client, an HTTP replacement and ten launch/stop cycles. Record machine, OS, Pi version, input sizes, cold and warm launch latency, resident memory per process, open handles, disk writes and event-loop delay. Compare both results and timings.

- Proposed targets on the reference machine are p99 event-loop delay and p95 overview latency below 50 ms each, a visible question within 500 ms and reconciliation within 5 seconds of server readiness for the bounded fixture. Exclude model inference. Revisit targets after the baseline and explain misses before expanding concurrency.
- Require zero leaked child processes, no extra workspace watchers for uninspected children, no unbounded queues and no lost decisions. A slow viewer must not block the others. Reduce concurrency if host limits require it.
- Defer registry caching, replay-buffer changes and stream serialization changes until measurements identify a bottleneck. Do not infer a speedup from code inspection.

## Implementation order and estimates

These planning ranges assume one engineer familiar with the Web UI. They include tests and review. Worktree writing and other runtimes are additional projects.

| Step | Work and exit condition | Working days |
| --- | --- | --- |
| 0. Prove the Pi boundary | Use a real detached supervisor on Windows and Linux. Demonstrate a parent tool request, one restricted child, reviewer slot assignment, a durable completion marker and an idle parent wake. Interrupt delivery and test session replacement. Confirm actual helper behavior across supported Pi versions. | 1–3 |
| 1. One child end to end | Implement admission, durable records, launch, inspect, cancellation and return. Force HTTP loss on either side of each operation. Reject mismatched identities and prove the result remains accessible. | 5–9 |
| 2. Decisions and parallelism | Route two simultaneous questions, handle failures, then increase the cap to three. Complete the shared UI across desktop and mobile and verify the disabled paths. | 4–7 |
| 3. Release checks | Run recovery, resource and compatibility tests below. Independently review ownership and crash recovery. Update the package README with first use, TECHNICAL with limits and safety, and DEVELOPMENT with contracts and fixtures. | 5–10 |

Allow **15–29 working days** for this restricted release. Re-estimate after step 0. If a supported runtime cannot prove receipt or enforce the launch policy, keep automatic delivery or delegation disabled there and report the limitation. The earlier 6–10 week estimate included broader control and worktree support.

## Decisions from the first discussion

- Accepted the shared recommendation to keep Pi standalone, reuse supervised sessions and make task state independent of the display. Accepted existing UI entry points, explicit ownership, input recovery and lightweight child profiles.
- Chose the existing child request transport with parent-facing Attention. Child questions remain owned by their original process. Keep the parent composer available.
- Rejected an unconditional exactly-once guarantee. A message can have an unknown outcome across a process failure. Require evidence before automatic retry.
- Deferred a larger global pool, a blocking wait tool, editable child terminals and automatic worktree cleanup. The first release needs evidence that three children can finish without displacing user sessions or losing results.

## Release evidence

Use disposable agent roots, a fake provider with controlled replies and real supervisor processes. Repeat the core flow with a supported stock Pi in isolation before enabling it for users. Keep model calls and private session data out of automated fixtures.

| Scenario | Required observation |
| --- | --- |
| Race two clients for the final slot | Count accepted tasks, actual processes and workspace creations. One new task wins. Replaying its request returns the original ID. Reusing the key with changed inputs fails. |
| Request two reviews in separate calls | With two configured slots, each gets its intended model and effort. A third review is refused while both are occupied. Reattach and replay without reassigning either. With no reviewer defaults, verify inheritance. |
| One child retries, another settles | A low-level `agent_end` or compaction cannot finish a child. The parent can keep working. A child completion never completes the parent turn. |
| Two children ask with the same raw request ID | Only the intended child receives the answer. A failed submission preserves text. Changing parent or child generations invalidates old actions. |
| Disconnect through completion | Close every browser. Stop only the HTTP process. Complete a child and force [replay eviction](../../pi-package-webui/lib/rpc-supervisor-protocol.mjs) with more than 512 events or 4 MiB. Reattach on the same root and port. Check task, answer and delivery records independently of the visible rows. |
| Lose an acknowledgement | Interrupt the connection before dispatch, after dispatch and after parent acceptance. Count actual parent entries and turns. No blind resends. Leave ambiguous outcomes visible, even with Auto-Clear on. |
| Cancel, replace or lose a process | Race cancellation with normal completion and close a pending dialog. Verify the winning outcome, sibling progress, no stale answers, no orphaned children and no automatic re-execution after supervisor loss. |
| Upgrade or disable | Exercise old and new clients, incompatible helpers, OMP, existing workflows and external agent rows. Disable new admissions while allowing inspection and shutdown of owned work. Preserve saved Pi conversations. |

Extend the [supervisor harness](../../pi-package-webui/tests/durable-rpc-supervisor-harness.test.mjs), [request tests](../../pi-package-webui/tests/server-extension-ui-requests.test.mjs), [observability](../../pi-package-webui/tests/browser/subagent-observability.spec.mjs), [ownership](../../pi-package-webui/tests/browser/overview-agent-ownership.spec.mjs) and [mobile coverage](../../pi-package-webui/tests/browser/mobile-foundation.spec.mjs). Exercise Compact, Classic, legacy phone, phone v2 and tablet. Verify keyboard use, screen reader labels, focus return, 320 px width, zoom, long titles and preserved drafts on success and failure.
