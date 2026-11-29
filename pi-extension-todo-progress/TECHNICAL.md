# Technical reference: Todo Progress for Pi and OMP

Advanced user behavior, controls, limits, safety, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

## OMP compatibility

The native OMP entry supports OMP 19.2.1. Pi retains its existing commands, tools, session records and widget behavior. OMP uses these names:

| Purpose | Pi | OMP |
| --- | --- | --- |
| Start a package goal | `/goal` | `/firstpick-goal` |
| Agent-created package goal | `goal` | `firstpick_goal` |
| Inspect, pause, resume | `/goal-status`, `/goal-pause`, `/goal-resume` | Same |
| Checklist, checkpoint, resume tools | `todo_update`, `goal_checkpoint`, `goal_resume` | Same |

OMP's native `/goal` command and `goal` tool remain separate. Package commands do not operate on native goal-mode state. Use one goal controller for a task to avoid independent controllers scheduling work.

Link a prepared local package with `omp plugin link /absolute/path/to/pi-extension-todo-progress` and start a fresh OMP session. The link is user-wide across projects. Retain the linked directory and its dependencies. Local verification uses `@firstpick/pi-utils` 0.3.3; that version is unpublished, so dependency publication must precede a fresh registry installation of this update.

OMP renders the same five-row native checklist widget and uses its own input dialog for `/firstpick-goal` without arguments. Escape cancels the dialog. Shortcuts and the status/pause/resume commands work as listed below. OMP print/RPC sessions have no terminal widget; structured checklist results and session persistence still apply. Supply an explicit goal argument when a command transport is available, or use the goal tools. No new T3 Tasks adapter is included or verified for OMP.

Automatic package follow-ups wait for OMP's final settled run, after native continuations. Switching or branching sessions and navigating the tree restore the selected branch and pause unfinished runnable goals. Cancellation, shutdown and session changes discard deferred package work. Provider errors, refusals and truncation do not trigger another package follow-up after native recovery has finished.

OMP's `/clear` also pauses unfinished package goals and discards pending dialogs and follow-ups. Restoring a session does not revive a queued goal that was canceled before activation. Older legitimate goal requests remain readable in conversation history. Historical job notices do not count as new input; a new notice can still wake a goal that is currently waiting.

Reference notes that another extension adds only to OMP's model context remain available to the model but do not wake a waiting goal. Delivered custom notices keep their existing reassessment behavior. Quoted or embedded controller markers remain ordinary user text on both hosts. For example, asking "Explain the transcript marker [TODO GOAL CONTROL kickoff example-run example-id] in my log" makes one ordinary conversation turn and preserves your question.

The OMP entry requires the host-provided context provenance interface available in OMP 19.2.1. The stock compiled host supplies it without a separate installation. If your host cannot load that interface, extension loading reports an error. Pi uses its own entry and does not load this OMP interface.

OMP accepts a valid sole goal-control call even when another extension handles notifications asynchronously. Calls sharing a batch with other tools remain refused. Markdown checklist extraction removes checklist lines from finalized assistant history and later model requests, preserving the rest of the reply. Some frontends may still show text already streamed before the final rewrite.

## Checklist behavior

The extension asks Pi to call the `goal` tool with a concise outcome before beginning multi-step work, then use `todo_update` to keep the progress display current. Each update replaces the whole ordered checklist, including task text and status. An empty list clears it. Pi is instructed to update only when something changes and avoid repeating checklist text in chat.

Checklists support up to 12 tasks, with nonblank task text up to 1,000 characters each. An optional checklist label can contain up to 2,000 characters. Whitespace is trimmed and repeated whitespace becomes a single space. Invalid or cancelled submissions leave the checklist untouched. Checklist labels never start, resume, or replace durable execution, and an unfinished durable goal remains the canonical goal shown in the widget and model context.

When `todo_update` is disabled or unavailable, Pi can still publish short Markdown checklists with these markers:

- `- [ ]` — not started
- `- [-]` — in progress
- `- [x]` — complete

The widget shows up to five rows. It keeps the current list through tool-use, aborted, failed, and length-limited endings so work can be recovered. A normal final response or a newly delivered ordinary user request clears stale display state. After compaction, one complete checklist may replace the previous list.

Checklist tracking alone does not enable automatic continuation. If the goal tools are unavailable or you request no automatic continuation, Pi uses a plain `Goal:` label instead. Writing that label never starts execution by itself.

### T3 Code and headless use

Checklist updates work in headless Pi sessions as well as the terminal. T3 Code's native Tasks panel requires a T3 Pi adapter that understands the extension's structured checklist updates. Both components must be updated; extension source edits alone do not change the running extension or T3 app. The native terminal widget remains available in Pi, and this integration does not add terminal widgets to T3.

With an older T3 adapter, checklist tracking and session persistence still work in Pi, but structured updates will not populate the native Tasks panel. Disabling `todo_update` restores Markdown guidance for Pi's terminal widget.

## Durable goals

You can start a durable goal with `/goal`, or Pi can set one through the `goal` tool while handling your multi-step request. Both keep the goal separate from the temporary checklist and require Pi to record a checkpoint before ending each goal run. Goal text is limited to 100,000 characters after whitespace normalization; larger submissions are rejected before starting.

An agent-created goal starts within the current run. There is no second kickoff that repeats your request. The goal text and automatic-continuation notice appear in the tool result; `/goal-status`, `/goal-pause`, and `/goal-resume` work for both entry points.

Pi is instructed to derive the goal from your request, preserve your constraints, and skip goal creation for simple conversational replies or requests without automatic continuation. These scope rules rely on the agent following its instructions; the extension cannot judge whether a goal accurately represents your request.

The `goal` tool cannot replace an unfinished goal, take precedence over a queued `/goal`, or resume a paused, blocked, or waiting goal. Repeating the same running goal preserves its progress and continuation limits. Use `/goal` yourself to replace an unfinished goal. After completion, another agent-created goal requires a new user request.

To resume, say "Resume the goal" or "Continue where you stopped." Pi is instructed to use `goal_resume`, the tool equivalent of `/goal-resume`, before continuing work. It resumes within your current conversation turn without sending a duplicate request. The goal stays the same, but its continuation limits reset. Running and completed goals cannot be resumed.

The resume tool requires a new user request delivered after the goal stopped. It refuses to resume while messages or a replacement `/goal` are pending. Cancellation, explicit pause, and session restoration clear any earlier opportunity to resume. Recognizing resume intent is the agent's responsibility, not a keyword filter. Status questions and clarifications alone are not permission to resume, and resuming does not prove a blocker is resolved or a waiting job succeeded. If the tool is unavailable, use `/goal-resume` yourself.

A checkpoint can report that work should continue, has completed, is blocked, or is waiting for a native background notification. After a completed, blocked, or waiting checkpoint, Pi still has one normal assistant reply to summarize the outcome, relevant checks, risks, and next steps. That reply does not restart the goal; further tool activity in the same run can invalidate a premature terminal checkpoint. Completed goals stop automatic follow-ups. Blocked, waiting, paused, cancelled, and terminally failed goals do not continue automatically.

A goal queued while Pi is busy does not affect the active turn. It becomes active only when its uniquely identified kickoff message is actually delivered. Pausing a queued goal cancels that kickoff and removes its instruction from model context without clearing or aborting unrelated Pi messages.

Each low-level Pi run receives a fresh run identity. `/goal-status` shows the goal, controller state, goal and run identities, retry counters, latest checkpoint summary, last stop reason, and available pause or blocker detail.

## Commands

- `/goal <goal>` — submit an explicit goal. If Pi is busy, queue it as a follow-up.
- `/goal` — open an interactive prompt for the goal. In headless modes, supply the goal as an argument.
- `/goal-status` — show current goal state, identities, counters, checkpoint, and failure or blocker details.
- `/goal-pause` — pause the active goal, request cancellation of its active work, and prevent queued goal requests from activating.
- `/goal-resume` — resume a paused, blocked, or waiting goal when Pi is idle and has no pending messages.
- `/todo-progress-status` — show whether the extension is loaded and whether a checklist or goal is present.

## Shortcuts

- `Ctrl+Alt+X` — hide the current checklist. This does not erase an active explicit goal.
- `Ctrl+Alt+J` / `Ctrl+Alt+K` — scroll the checklist down or up.

## Continuation and recovery rules

In Pi, automatic continuation waits for the settled boundary, after native retries, recovery compaction, and queued follow-ups have had their turn. Pending user messages suppress an extra goal follow-up.

The controller pauses automatically after either limit is reached:

- 3 consecutive runs with no new observable checklist or successful tool progress;
- 20 automatic continuations in one explicit start or resume cycle.

Repeated identical tool results do not repeatedly count as progress. Explicit `/goal-resume`, or `goal_resume` in response to your request, starts a fresh bounded continuation cycle while preserving the durable goal.

A delayed tool result counts only for the goal and run that started the tool. Work started before a goal existed, or during an earlier goal or run, cannot change the current goal's progress or checkpoint. This also holds in OMP when execution notifications arrive after a new goal starts.

Reloading a session, restoring a branch, or navigating the session tree pauses goals that were running or waiting. Completed and blocked goals keep their terminal state. After inspecting unfinished work, ask Pi to resume or run `/goal-resume`. During an uninterrupted session, a native custom notification can wake a waiting goal for reassessment; the controller does not poll.

## Safety and limitations

- Both manual and agent-created goals enable automatic follow-ups that can consume additional tokens and incur costs. Ask for no automatic continuation to keep a task checklist-only, or disable the `goal` tool to prevent agent-created goals.
- Pi's normal cancellation and `/goal-pause` take precedence over late assistant, tool, or notification events.
- Provider errors and response truncation are allowed to use Pi’s native retry or compaction recovery first. A final failed or truncated settled outcome pauses the goal.
- Goal completion, plan coverage, verification evidence, blocker truth, and job identity are agent attestations. The extension checks required fields and exact goal/run identities but does not prove the underlying claims.
- A waiting checkpoint records a job or receipt reference, but generic custom notifications are not independently verified against a background-job registry. Treat the resulting wake as a request to reassess, not proof that the named job succeeded.
- Successful tool activity is a conservative progress signal, not proof that the goal advanced semantically.
- The extension does not poll, sleep, create a scheduler, restrict tools, or bypass normal approvals.

## Persistence and privacy

Checklist and explicit goal state are stored in the current Pi session. Goal text, status summaries, evidence, blocker details, and job references can therefore remain in session history. Do not put secrets in a goal or checkpoint.

State follows the active session branch. Old checklist-only sessions remain readable and do not become explicit goals automatically.

## Troubleshooting

- **Pi only writes a goal label:** Confirm that both `goal` and `goal_checkpoint` are enabled. A label alone does not start the controller; you can still use `/goal` to start manually.
- **Pi cannot create a new goal:** Check `/goal-status`. Ask Pi to resume an unfinished goal, run `/goal-resume`, or replace it with your `/goal` command.
- **A restored goal does not restart:** This is expected. Check `/goal-status`, then ask Pi to resume, or run `/goal-resume` when Pi is idle and pending messages are clear.
- **Resume says to wait:** Let the active run and queued messages settle before trying again.
- **A goal paused after repeated turns:** Check whether the no-progress or 20-continuation limit was reached. Inspect the remaining work before resuming.
- **A waiting goal did not wake:** Confirm that the native job mechanism emitted a Pi notification, or use `/goal-resume` to reassess manually. The extension does not poll external work.
- **A queued goal was paused before delivery:** Its canceled kickoff is removed from model context and does not activate the controller. Unrelated queued messages remain untouched.
- **The checklist remains visible after interruption:** This preserves recovery context. Hide it with `Ctrl+Alt+X` or continue with a new request.
- **T3's Tasks panel does not show the checklist:** Confirm that the extension is loaded, `todo_update` is enabled, and the running T3 Pi adapter supports structured checklist updates. The terminal widget and native Tasks panel require different host support.
- **Pi startup failed but the goal still says running:** Pi's asynchronous prompt API cannot report every startup failure back to the controller. Resolve the reported provider or startup error, then use `/goal-pause` and `/goal-resume`.

In OMP, a rejected asynchronous kickoff or continuation pauses only its matching goal. Inspect `/goal-status`, resolve the host's reported failure, then explicitly resume. If `/goal` opens OMP's native controller, use `/firstpick-goal` for this package instead.
