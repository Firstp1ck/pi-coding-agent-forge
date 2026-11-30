# Development guide: Todo Progress for Pi and OMP

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Source layout

- `index.ts` owns extension registration, checklist extraction, Pi lifecycle hooks, commands, widget rendering, persistence calls, and continuation dispatch.
- `omp.ts` adapts OMP registration, prompt blocks and awaited input/context ordering, final-run settlement, and session restoration.
- `goal-runtime.ts` owns the serializable goal state model, checkpoint validation, restore validation, progress deduplication, pause/resume transitions, and retry bounds.
- `tests/follow-up-delivery.test.mjs` provides the extension lifecycle harness and end-to-end controller regressions without model or network calls.
- `tests/goal-runtime.test.mjs` covers pure state, checkpoint, progress, restore, and bound behavior.

## Pi 1.2 startup compatibility

The native startup regression uses the selected SDK's `_startRun` and `_prepareRun` methods when present, alongside the older startup path. Its event adapter accepts the new discriminated trigger and legacy prompt arguments. Pi 1.2 marks preflight busy; pausing during a held `before_agent_start` therefore requests abort immediately, and the canceled controller delivery must still never reach the model boundary. Installed-session tests in `tests/pi-087-compat.test.mjs` independently cover durable resume, canonical history and actionable boundaries.

## Checklist flow

The registered `todo_update` tool supplies full snapshots in all Pi modes. It validates and normalizes the entire input before mutation, checks both the tool and context abort signals, translates public statuses to the existing private checklist statuses, and replaces the ordered list directly. It updates visibility, clamps the existing scroll offset, records completion guidance, and consumes the post-compaction replacement allowance. It does not apply the Markdown overlap or status-delta heuristics. Identical snapshots do not append state or redraw the widget.

The tool reuses the existing state, cloned persistence snapshots, and TUI rendering. It does not start, resume, or replace a durable goal. An unfinished goal supplies the canonical label regardless of the submitted checklist label. Omitting the optional label removes a previous checklist-only label; explicit empty tasks clear the list while preserving an unfinished durable goal.

Assistant Markdown is split into checklist blocks outside fenced code. The best block is merged with the active list, favoring overlap with prior items. Status-only deltas can update existing items but cannot replace an active list with unrelated work. A completed list requires a goal check before another list starts. Successful compaction permits one complete replacement list.

Checklist lines are stripped from the finalized visible assistant text after they are copied into widget state. The injected hidden checklist context keeps the current list available to the model. Ordinary final assistant text clears the widget; interrupted and tool-use endings preserve it.

OMP's canonical replacement removes only the line positions reported by the existing checklist-block parser. Unrelated text, indentation, blank lines, original line endings, fenced examples and untouched text blocks remain byte-exact. Pi retains its existing shared-helper normalization. The parser's optional line callback does not change checklist selection or introduce another Markdown parser.

Checklist state is stored as version-1 `todo-progress-state` custom entries. These entries do not enter model context. The current active branch supplies the latest valid snapshot during restore.

## `todo_update` integration contract

Parameters:

```typescript
{
  tasks: Array<{ text: string; status: "pending" | "in_progress" | "completed" }>;
  goal?: string;
}
```

`tasks` is required and accepts zero to 12 entries. `text` must be nonblank and no longer than 1,000 characters; optional `goal` must be nonblank and no longer than 2,000 characters. Additional properties are rejected in the outer object and task entries. Runtime validation also protects direct extension calls that bypass SDK schema validation. Length limits apply before normalization; trimming and collapsing whitespace apply consistently to task text and labels. A zero-task array explicitly clears the checklist. A successful update emits a concise count acknowledgement or clearing acknowledgement, with no duplicate Markdown checklist.

Successful tool result `details` has exactly this shape:

```typescript
{
  type: "todo-progress";
  version: 1;
  tasks: Array<{ text: string; status: "pending" | "in_progress" | "completed" }>;
  goal?: string;
}
```

This is the full current normalized task snapshot, independently cloned from input and persisted checklist state. The optional result label is limited to 2,000 characters; an oversized canonical durable goal is omitted from these display details, not truncated or changed in internal state, the terminal widget, or goal context. Empty tasks remain explicit. Internal `todo`, `partial`, and `done` values are never exposed in these details. There are no tool-supplied plan, node, turn, or run identities. Validation and cancellation failures throw and never emit successful snapshot details.

The T3 consumer must inspect successful completed `todo_update` results and validate the type discriminator, version, and snapshot before projecting them into its existing native Tasks UI. The extension itself does not emit T3 events or implement a T3 panel. Both the extension and supporting T3 Pi adapter must be deployed for native Tasks display.

`promptGuidelines` belongs to the registered tool and Pi includes it when active. The policy injected at `before_agent_start` and the checklist `context` hook also check `pi.getActiveTools()` on each invocation. They prefer full structured snapshots and prohibit duplicate checklist chat only while `todo_update` is active. Disabled tools or runtimes without the active-tool query retain Markdown guidance and parsing. The existing hidden checklist and goal contexts remain available, including completion checks and compaction recovery.

## Goal state and identities

Explicit goal state is stored separately as version-1 `todo-progress-goal-state` custom entries. The state contains:

- durable goal text and goal identity;
- the identity of the current low-level run;
- controller status and optional pause reason;
- the latest validated checkpoint;
- continuation and consecutive no-progress counters;
- progress revisions and up to 100 bounded progress digests;
- whether a continuation was dispatched but has not started.

The goal identity stays stable for the explicit goal. The run identity changes for every actual low-level agent run, including automatic continuation, native retry, and recovery after compaction. Checkpoints must match both identities, so a checkpoint from a prior run is rejected. Retry counters remain across low-level runs; explicit resume resets the continuation budget and consecutive no-progress count.

Running and waiting states restored on startup, reload, or tree navigation are persisted back as paused. Completed and blocked states remain terminal. The controller never restarts restored work without `/goal-resume` or a user-requested `goal_resume` call. Every append deep-clones goal state because Pi's session manager retains object references; older branches must not acquire future checkpoint mutations.

## `goal` contract

The agent calls `goal` with `{ goal: string }`. The schema rejects additional properties; runtime validation rejects missing, blank, non-string, or oversized text. `createGoalRequest` shares whitespace normalization, the 100,000-character limit, and identity creation with `/goal`.

The tool calls the same `activateGoal` helper as the delivered `/goal` kickoff, but starts within the current run. It does not dispatch a slash command or promote agent-authored text to a user message. The existing tool-result continuation provides the next model request, with the durable goal context already injected. Normal tool preflight hooks and the current run's policies still apply.

Successful results contain a visible `Goal:` preview, status, identities, and continuation/pause guidance. `details` contains `goalId`, `runId`, and `status`. The preview is limited to 2000 characters with a truncation notice; persisted goal text and injected context retain the full goal. Creation does not terminate the run.

Guards:

- Require a sole tool call in the assistant batch to avoid racing sibling work.
- Reject an aborted tool or context signal before activation, and observe cancellation after activation.
- Reject creation while a user `/goal` kickoff is pending.
- Reuse identical normalized running goals without resetting identities, checkpoints, checklists, or continuation budgets. Reject a different goal while one is unfinished.
- Reject paused, blocked, and waiting goals. Only user commands may replace them; `goal_resume` can resume them on user request.
- Require a delivered ordinary user request before creating a new goal. Activation, terminal checkpoints, explicit pause, and restore consume or clear this permission. Controller continuations and custom notifications do not grant it.
- Exclude `goal` calls from observable progress so repeated controller calls cannot defeat the no-progress limit.

`GOAL_TOOL_GUIDELINES` and the checklist policy instruct agents to call `goal` before multi-step work instead of merely printing a label. Simple conversation and user requests without automatic continuation are excluded. An active goal is reused across checklist changes. Scope preservation and the user's opt-out are prompt-level requirements, not semantic checks of the submitted goal text. If the goal tools are unavailable, checklist labels still work without starting the controller.

## `goal_resume` contract

The agent calls `goal_resume` with `{ goalId: string, runId: string }`, matching the stopped goal context exactly. The schema bounds both strings to 200 characters and rejects additional properties. The tool rejects missing or stale identities, missing goals, running or completed goals, sibling tool calls, aborted tool/context signals, pending messages, and queued `/goal` kickoffs.

A delivered ordinary user message while the goal is paused, blocked, or waiting grants one opportunity to resume. Activation, resume, explicit pause, automatic pause, terminal checkpoints, restoration, and custom-message delivery clear that permission. This guard prevents autonomous budget resets without new user input. It does not classify the meaning of the user's words. Tool guidelines, the checklist policy, and stopped-goal context instruct the agent to call `goal_resume` when the user indicates resume intent, but not for status questions, clarifications alone, stop requests, or notifications. Scope and approval constraints still apply.

Both resume entry points call the shared `resumeGoal` helper and `resumeGoalRuntime`. They preserve the goal identity, text, checklist, progress revision, and deduplication history; rotate the run identity; clear the checkpoint and pause reason; reset continuation and no-progress counters; and snapshot the current progress revision as the settlement baseline.

The command still requires an idle session without pending messages and dispatches a correlated continuation. The tool binds the resumed state to the current agent sequence, observes cancellation, and returns without dispatching a message or terminating the run. Its text and `details` report the new `goalId`, `runId`, and `status`; subsequent checkpoints must use the new run identity. Old checkpoint ownership is cleared, so a resumed blocked/waiting goal can complete normally in this run. Neither resume tool calls nor their results count as observable progress.

## `goal_checkpoint` contract

Every checkpoint requires:

- `status`: `continue`, `completed`, `blocked`, or `waiting`;
- exact `goalId` and `runId` values from injected goal context;
- a nonempty bounded `summary`.

Status-specific fields are:

- `continue`: nonempty `remainingWork` list and `nextAction`;
- `completed`: nonempty `coverage` and `verificationEvidence` lists;
- `blocked`: `blockerCause` and `requiredIntervention`;
- `waiting`: `waitingFor` and `jobId`.

A completion whose verification list consists only of skipped, absent, or unverified claims is rejected. This is shape and obvious-negative validation, not semantic proof.

Terminal checkpoints return a user-readable summary, including completion evidence, blocker intervention, or waiting reference, but do not terminate the tool turn. Pi makes one more model request so the assistant can give a normal final reply that carries useful conversation details beyond the checkpoint fields. A terminal checkpoint must be the only tool call in its assistant batch. Pi preflights sibling calls before concurrent execution, so validating the finalized assistant batch prevents a terminal checkpoint from racing with sibling work.

A text-only assistant reply after the tool result leaves the terminal checkpoint intact. A later assistant tool call or non-controller tool work in the same low-level run invalidates it as fresh work. This invalidation cannot change a paused state and does not reopen a completed goal during a later unrelated run.

## Lifecycle integration

The controller follows Pi’s native lifecycle:

1. The `goal` tool activates within the existing run. `/goal` uses `sendUserMessage` with a uniquely identified controller envelope and records the matching in-memory pending identity. This preserves Pi's native input interception and prompt-startup hooks instead of bypassing them through `sendMessage`. Native busy-session follow-ups keep Pi's existing queue semantics.
2. For `/goal`, `message_start` activates the goal only when that exact kickoff identity is delivered; identical ordinary user text cannot activate it. Tool-created goals share the activation helper but do not need a kickoff.
3. `agent_start` binds or rotates the low-level run identity.
4. `context` removes transport envelopes, preserves the user-authored kickoff, and converts automatic continuation envelopes to custom context. Automatic continuation does not supply new user authorization. The hook also injects the current goal, identities, status, and checkpoint guidance.
5. assistant and tool events update checklist state, invalidate stale terminal checkpoints, and record bounded progress digests.
6. `agent_end` records the latest stop reason and pauses native aborts immediately.
7. `agent_settled` runs only after Pi has exhausted native retries, automatic compaction recovery, and queued continuations. Final provider failure or truncation pauses here; otherwise the controller may dispatch one correlated continuation through native prompt startup. This reapplies per-run policies that Pi clears at settlement.

Repeated `agent_settled` events for the same agent sequence are ignored. Pending messages, waiting state, terminal state, pause, failed dispatch, three no-progress runs, and the 20-continuation ceiling all suppress another follow-up.

`pi.sendUserMessage()` has a void extension API. Synchronous dispatch failures pause immediately. An outstanding dispatch that reaches another settled boundary without starting is also paused. Asynchronous preflight failures cannot be observed directly through this API; `/goal-pause` then `/goal-resume` provides recovery.

A user prompt or non-waking custom notification delivered after a terminal checkpoint retires that checkpoint's execution ownership, even when Pi drains the message in the same low-level run. Subsequent clarification replies cannot reopen a completed or blocked goal. Same-turn late tool work still invalidates terminal evidence, while the expected post-checkpoint assistant reply does not.

## Cancellation and waiting

Abort signals are captured from active lifecycle and compaction events. An already-aborted signal pauses immediately. Each observed goal/run identity has one listener per signal; the listener checks that identity before changing current state.

Explicit pause clears pending goal activations and marks their uniquely identified kickoff messages as canceled without clearing Pi’s unrelated message queue. Canceled kickoff and continuation envelopes are neutralized and filtered from model context. Continuations are accepted only while the matching goal/run remains runnable. If an asynchronous startup hook finishes after pause, a canceled standalone controller delivery requests native abort before model work; canceled deliveries within an unrelated queue do not abort that unrelated run. Explicit pause also requests native abort when its active goal is already running.

A waiting checkpoint suppresses automatic continuation. A later non-controller custom message starts a fresh assessment run. Pi exposes no generic independently verifiable job registry here, so custom notification content and stored `jobId` remain attestations; the wake means “reassess” rather than “job succeeded.”

## Observable progress and bounds

Checklist states and successful non-controller tool input/output are serialized in stable key order, hashed with SHA-256, and persisted only as bounded digests. Duplicate digests do not advance the progress revision. Neither checkpoint prose nor goal-creation or resume tool calls count as progress.

`todo_update` records changed task snapshots through the same checklist digest used by Markdown extraction. Its generic tool acknowledgement is excluded from tool progress so a changed snapshot counts once, and labels, errors, cancellations, and repeated snapshots cannot evade the no-progress limit. Display-only `todo_update` calls preserve terminal checkpoints at assistant-message, tool-start and tool-end boundaries; completion/clearing acknowledgements cannot reopen a completed, blocked or waiting goal. Ordinary late execution tools still invalidate premature terminal checkpoints. Other goal controller transitions remain intact.

Restore clamps continuation, no-progress, revision, and settled-revision numbers to finite bounds. Malformed terminal states, identifiers, checkpoint fields, oversized progress signatures, and incompatible versions are rejected or restored paused as appropriate.

## Verification

Run deterministic package tests:

```bash
npm test
```

Run focused TypeScript checking:

```bash
tsc --noEmit --allowImportingTsExtensions --module nodenext --moduleResolution nodenext --target es2023 --skipLibCheck index.ts goal-runtime.ts
```

Integration validation should also import `index.ts` with the `jiti` loader bundled with the installed Pi runtime.

Inspect package contents without publishing:

```bash
npm pack --dry-run --json
```

The lifecycle harness covers real checklist extraction, premature final output, duplicate settlement, run identity rollover, stale checkpoints, same-batch terminal rejection, late-work invalidation, cancellation dominance, completed-goal isolation from later aborts, pending input, native retries and compaction recovery, waiting notifications, exact kickoff correlation, canceled kickoff filtering, queued-goal pause, dispatch failure, restore and tree navigation, malformed state, the 100,000-character acceptance/restore boundary, ordinary chat, and both continuation limits.

The native-startup test in `tests/follow-up-delivery.test.mjs` uses `createAgentSession`, an in-memory `SessionManager`, and the selected SDK's faux provider to check input/startup hooks for kickoff and continuation. It loads the actual extension, holds outgoing controller messages to control delivery, and delays a startup hook while `/goal-pause` requests native abort. It checks the policy at the provider boundary and verifies that the canceled continuation makes no provider request. The native checkpoint fixture asserts a third model request for the final reply, with one agent run and no duplicate continuation. Native `SessionManager` verifies immutable branch snapshots. Set `PI_GOAL_TEST_RUNTIME` to a Pi runtime module file URL to repeat these tests against a different installed version. The native-startup fixture is verified with matching `@earendil-works/pi-ai`, `pi-agent-core`, `pi-coding-agent`, and `pi-tui` modules at 1.6.0. Keep those modules aligned when selecting another runtime; the session owns prompt preparation and image normalization.

Agent-created goal regressions cover same-run activation without synthetic user messages, result identities and goal display, continuation and completion, identical-goal reuse, scope-replacement rejection, empty/malformed/oversized inputs, output preview bounds, sole-call enforcement, cancellation, queued user goal precedence, paused/blocked/waiting guards, reload/resume, fresh-request requirements, and label-only fallback.

Resume-tool regressions cover paused/blocked/waiting transitions within the current run, identity rotation and stale-checkpoint rejection, completion without duplicate dispatch, fresh-request requirements, notification and later-pause guards, running/completed rejection, sibling-call rejection, pending messages and queued goals, cancellation before and after resume, restoration, immutable snapshots, budget resets, progress exclusion, automatic continuation, and resume-intent guidance.

`tests/pi-087-compat.test.mjs` runs native sessions with a bounded fake provider from the selected SDK. It verifies that `goal_resume` resumes a restored goal, completes using the new identity, and produces no duplicate run or user message. It also checks that automatic continuation waits for all asynchronous settled handlers, and that pause cancels a deferred continuation. It also covers canonical session restoration, context-edit omission and replacement, tree navigation, expanded turn boundary fields, chained context previews, and `agent_before_settle`. These four tests skip on older SDKs without context-edit support; select Pi 0.87.0 through `PI_GOAL_TEST_RUNTIME` to run them.

The harness intentionally makes no live provider, network, TUI, or background-job calls.

Structured checklist regressions cover 12-item and length boundaries, all public statuses, replacement, completion, clearing, no-op suppression, malformed input, both cancellation signals, independent input/result/persistence objects, headless execution, the existing five-row widget, restore, final and interrupted endings, active/disabled/unavailable guideline routing, legacy Markdown fallback, durable goal ownership and stopped-goal invariants, and the no-progress bound. Native SDK sessions load the actual extension with the SDK's faux provider to verify completed tool-result details, schema failures, cloned `SessionManager` entries, and active tool selection without network calls.

## OMP adapter

The `pi` manifest continues to load `index.ts`; `omp` loads `omp.ts`. Both ship with `goal-runtime.ts` and all three guides. No state keys, checkpoint fields, public result details, parser rules or runtime bounds change. OMP registration uses `firstpick_goal` and `/firstpick-goal` because 19.2.1 declares its own native `goal` tool and handles `/goal` before extension dispatch. Other package names are unchanged. OMP tools declare native `concurrency: "exclusive"`.

The adapter passes an empty base string to the shared authored policy builder, then appends that policy as a separate OMP prompt block. Original system-prompt array elements remain byte-equal. Name substitutions apply only to extension-authored instructions, never to user goal text or persisted records.

OMP asynchronously fans out message and agent events. A native custom-message wake can therefore reach its awaited `context` hook before extension `message_start` listeners run. The adapter prepares the shared run and consumes unseen user/custom inputs at that awaited boundary, before injecting current identities. It ignores later native input notifications for the same messages. Active-branch entries seed the seen-input set on restoration, with ISO entry dates normalized to numeric context timestamps, so history cannot reactivate a goal.

Finalized assistant processing uses the awaited public `assistant_message` hook. It runs the shared assistant-start and assistant-end processing before tool dispatch, establishing exact batch size even if another extension delays `message_end`. Session-generation checks between awaited stages discard work from a cleared or switched session. It returns only the supported content replacement. Text block metadata, non-text blocks and unrelated text are preserved; OMP itself drops a changed text block's stale replay signature. Raw assistant notifications do not process the message again. The shared Pi `message_end` path is unchanged.

OMP 19.2.1 emits intermediate `agent_end` with `willContinue`, then a final extension `agent_end` after closing the run. Only the final event reaches the shared settlement handler, via one native managed timeout. The callback checks session generation, idle state and pending input. Repeated final events coalesce; the shared agent sequence also rejects duplicate settlement. Session transitions, new agent activity and shutdown clear the timer. Native switch/branch/clear events restore the active branch; Pi's before-fork event maps to OMP's before-branch event. A native transport retry remains one actual run and keeps its run identity.

The shared controller invalidates delayed dialog answers and asynchronous delivery failures across session generations. Abort listeners are removed between runs and sessions. Pi captures tool ownership at its execution-start event. OMP captures the session generation and goal/run identities, including an absent goal, at its awaited `tool_call` boundary before execution. Native execution-start notifications can arrive after the tool finishes and another goal starts; they retain final arguments only when the captured owner is still current. A tool end consumes that captured record once and must match all three identities before observing abort signals, invalidating a checkpoint or recording progress. Display-only/controller exclusions remain unchanged. OMP's promise-returning prompt API reports failed admission without waiting inside the command handler. Pi retains its void delivery contract.

Controller parsing requires the writer's outer envelope at byte zero with its newline separator. Embedded, quoted and indented markers remain user prose through input, context and canonical message handling. Input hooks that transform controller messages must preserve that outer prefix; the startup regression transforms its body while retaining the prefix.

At OMP's awaited context boundary, unseen user/custom inputs require original context provenance read through `getContextHistoryIndex` from the exported `@oh-my-pi/pi-ai/utils/block-symbols` subpath. Stock 19.2.1 stamps original history clones before extension hooks, including delivered notices that are not yet persisted in the branch. The helper returns a history position, not a persisted entry ID or authorization token. The adapter only reads it; it never creates provenance or classifies other extensions' message types. Inserted references stay available to the provider without reaching the shared delivered-input handler. ISO/numeric timestamp normalization and restoration seeding still prevent replay. The optional `@oh-my-pi/pi-ai ^19.2.1` peer documents this native host interface; an unavailable export fails extension loading visibly.

Activation ownership is reconstructed from valid existing goal-state snapshots on the selected branch. An unactivated kickoff without a matching pending request is filtered from context after restoration, even when transient cancellation memory is gone. Legitimate historical activations retain their readable text. This uses the shared controller parser and existing goal/run fields; no new persisted format or cancellation record is introduced. A standalone canceled kickoff aborts its owned run, while unrelated input prevents that abort.

## Native verification

The A1–A3 regressions cover quoted transport text, context-only references followed by genuine delivery, delayed results from no goal, a previous goal and a previous run, and same-owner progress/checkpoint invalidation. Native ordering regressions also delay both start and end notifications after pre-execution capture, and independently check the digest of final execution arguments and once-only credit. The actual-host two-read regression holds the first read's end notification until both old results are stored and a new goal is running; releasing it must leave the new goal's complete snapshot unchanged. The test source overrides below also support fail-before runs against the preserved package. Actual-host reviewer recipes separately check original user text, waiting state and delayed-result snapshots against scripted expected values.

`tests/omp-adapter.test.mjs` checks prompt block preservation, native names and exclusivity, final/intermediate settlement, generation invalidation, stale dialogs, rejected delivery and first-request wake identities. The stale-dialog test in `tests/follow-up-delivery.test.mjs` fails against the parent base before the generation fix. `PI_GOAL_TEST_SOURCE` selects that base source for the regression proof without changing the selected SDK.

The R1 callback regressions cover native clear, awaited assistant batch evidence, restored canceled kickoffs, ISO/numeric historical input identity and canonical checklist replacement. `PI_OMP_TEST_PACKAGE` selects a complete preserved adapter/controller baseline. Pi restoration regressions verify canceled text omission and preservation of multiple legitimate historical activations. `tests/omp-r1-runtime.py` replays the five parent-proven native boundaries with fixed loopback responses and independent corrected expectations. It also checks real multi-tool rejection and one run identity across a native 503 retry. Each probe has a small fixed request budget, an internal 80-second bound, an external timeout, raw PTY capture and cleanup of the owned host plus its detached private daemon. Run it through the same isolated launcher and namespace as the existing fixture runner.

Run actual-host fixtures only in disposable state through the host build launcher and a private user/network namespace, with loopback enabled inside that namespace. For example, after preparing an allowlisted private environment:

```bash
t3-build env -i HOME="$fixture_home" PATH="$fixture_path" TMPDIR="$fixture_tmp" PYTHONDONTWRITEBYTECODE=1 \
  timeout 160s unshare --user --map-root-user --net bash -c \
  'ip link set lo up; exec python3 "$@"' fixture \
  tests/omp-runtime.py --host omp --case complete --out "$fixture_output"
```

The runner requires Linux, Python 3, the installed selected host, and local `pi-utils` 0.3.3. It copies package/dependency bytes into a disposable workspace, disables implicit providers and updates, supplies only a scripted loopback SSE provider, and bounds each fixture to at most eight requests and 140 seconds. An external 160-second timeout and owned process-group cleanup contain failures. No credentials or host history are read.

Cases cover creation/continuation/completion, waiting and synthetic wake, pause/resume, stale IDs, automatic bounds, provider refusal, session branch/switch/tree restoration, disabled tools with Markdown fallback and a current-model change, and print mode. They independently inspect persisted snapshots, complete requests/results and the visible widget. This establishes instruction delivery and mechanical state behavior, not model compliance or native background-job truth. T3 Tasks remains a separate adapter integration.

Evidence includes every failed attempt, raw PTY, command/environment/cwd/exit records, fixed request budgets, source/archive/host hashes, saved state and genuine xterm.js 6.0.0 terminal captures. Source and extracted final archive runs are distinct. Registry installation, other platforms and live inference remain unverified.
