# Technical reference: Plan Executor

Advanced user commands, storage, compatibility, and operational limits.

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Requirements and compatibility

The package retains its Pi entry and provides a separate OMP entry. Local fixture verification covers Linux, Pi 1.6.0, and stock OMP 19.2.1. Other platforms and real model compliance are unverified. Execution uses the current session's agent, model, tools, and permissions; it does not select research workers or depend on Plan Mode's model-scope accessor.

The local dependency is `@firstpick/pi-utils` 0.3.3 or later. Version 0.3.3 is currently unpublished, so a fresh registry installation of this package version is not yet verified. Local OMP use requires a prepared dependency graph containing the utility package; plugin linking does not install that dependency. Publication must wait for the utility dependency.

## Commands and plan resolution

| Command | Behavior |
| --- | --- |
| `/execute-plan` | Choose among the workspace `PLAN.md` and unmarked archived plans, most recently modified first. |
| `/execute-plan <path>` | Use an existing absolute, relative, or tilde-expanded file path. |
| `/execute-plan <topic>` | If no direct path exists, resolve the topic to an archived plan. |
| `/stop-plan` | Stop automatic continuation and remove the active status indicator. |
| `/plan-status` | Show active state, display and resolved paths, and idle turns against the limit. |

In the interactive picker, Up/Down or `k`/`j` moves the selection; `v` opens or closes a preview; Up/Down scrolls the preview; Enter starts the selected plan; Escape or Ctrl+C cancels. Commands keep the same names in Pi and OMP. OMP's built-in planning controls remain separate.

The `start_plan_executor` tool uses the default `PLAN.md` resolution when no path is supplied: workspace first, then the latest unmarked archived plan. Unlike the command, it does not open a picker. It requires explicit autonomous-execution intent. Its optional idle limit is 1–10 turns, default 3 for each new run. The `stop_plan_executor` and `plan_executor_status` tools provide the corresponding stop and state operations.

Missing files, directories, empty checklists, fully checked plans, and plans already carrying a completion marker are refused before any execution prompt is sent.

The default `PLAN.md` resolution skips a marked workspace directory and can select the latest unmarked archive instead. Use an absolute path when you need to address that exact file without this default fallback.

## Progress and stopping

The executor reads the saved checklist after each finished agent run. In OMP, if a newer turn finishes while an earlier checklist read is pending, the latest finished turn is checked after that read settles. A refused replacement path or cancelled picker leaves the original run active. A successfully started replacement checks its own progress without waiting for a pending read from the superseded plan. It sends at most the configured number of follow-ups without an increase in checked items. A new high-water count of checked items resets the idle count. Unrelated file writes and repeated changes between previously seen counts do not reset the budget. The initial execution prompt is additional to this limit. A model's internal tool turns remain controlled by the host, rather than this follow-up budget.

A completed checklist stops the loop and records completion. A successful model response alone does not complete a plan. If the checklist becomes empty, unreadable, or externally marked complete, the loop stops. OMP delivery rejections stop the affected run; Pi reports delivery errors through its own extension error channel.

Escape or Ctrl+C while execution is active stops the executor. These keys are consumed by the extension: use the host's own interruption controls separately if you also need to abort current inference or tools. Stopping does not roll back a plan edit, revoke an already submitted prompt, or cancel outside work.

New, switched, branched, or tree-navigated sessions stop execution. OMP `/clear` also stops it. Host shutdown and restart never resume execution automatically. A picker result or pending plan read from an earlier session cannot start or continue execution in the new session.

## Storage and privacy

Workspace plans remain where you created them. Archived plans remain under `~/.pi/agent/docs/<topic>/PLAN.md`, or `<PI_CODING_AGENT_DIR>/docs/<topic>/PLAN.md` when that override is set. The picker keeps the familiar Pi-style archive labels even when storage is overridden. OMP uses the same archive location intentionally; no plans are migrated into native OMP profiles.

Completion is recorded in `.plan-executor-complete` beside the plan. The directory-level marker excludes that plan directory from selection, including other plan files in the same directory. The executor does not move or rewrite completed plans. Removing a marker deliberately makes that directory eligible again, but a fully checked checklist still cannot start until it contains unfinished work.

Plan paths and execution instructions enter the current agent conversation and may reach its configured provider. The package introduces no credentials, remote service, or additional permissions.

## Troubleshooting

If a plan is missing from the picker, check its archive location and whether its directory has a completion marker. Use an explicit file path to avoid topic-name ambiguity. Run `/plan-status` after a session change; start explicitly if you intend to continue in that session.

If execution stops at the idle limit, inspect the saved checkboxes and blocked work before restarting. `/plan-status` reports runtime state rather than a live checklist count. If a read or completion-record write fails, fix access to the plan directory before retrying.
