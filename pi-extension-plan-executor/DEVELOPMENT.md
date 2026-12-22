# Development guide: Plan Executor

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Runtime contracts

`index.ts` retains Pi's public entry and key decoder. `omp.ts` supplies native OMP key decoding, exclusive tool scheduling, cancellable custom views, and final-run settlement. `core.ts` owns the shared plan resolver, row-rendered picker, state, messages, idle budget, and marker writes. OMP 19.2.1 explicitly supports row renderers through `ExtensionRows`; no removed Pi component class is used.

The public tools remain `start_plan_executor`, `stop_plan_executor`, and `plan_executor_status`. Start parameters retain `planPath`, `maxIdleTurns`, and `confirmAutonomousExecution`. Tool results retain text content plus `details` with `active`, `planPath`, `resolvedPlanPath`, `maxIdleTurns`, and `idleTurns`. The tool's explicit-intent assertion remains mandatory. A tool start queues its kickoff as `followUp` because it runs inside the current model turn; command starts submit directly. The native OMP send promise is observed for rejection. Pi's public extension API returns void and reports failed delivery through the host error channel instead.

The marker format is unchanged UTF-8 text, with a trailing newline:

```text
completedAt=<ISO timestamp>\n
plan=<absolute resolved plan path>\n
```

The plan and archive format remain unchanged. Only an observed nonempty checklist with zero remaining items can create a marker. The shared checklist parser remains the authority. Start refuses invalid or completed plans before sending a prompt.

A runtime generation invalidates asynchronous reads and failed sends after stop, replacement, or session transition. A separate selection generation invalidates delayed picker choices without disrupting an existing run when a picker is cancelled. Checklist progress uses the maximum observed checked-item count, so unrelated writes and count oscillation cannot replenish the idle budget. A new run resets the default budget to three, or its explicit clamped limit.

Pi uses `agent_end` directly and its session-start/switch/fork/tree/shutdown boundaries. OMP skips `agent_end.willContinue`, coalesces final events, and runs settlement through a managed zero-delay timer after final event dispatch. It rechecks idle/pending input and cancels timers on agent start or invalidation. The adapter supplies an optional settlement predicate to the shared handler; after the checklist read it must still match the native generation, idle state and empty input queue before consuming the idle budget or sending anything. A newer agent start invalidates an in-flight settlement even if that newer run finishes before the old read. Both successful reads and read failures recheck this predicate; an obsolete failure yields without stopping the current run. The native adapter retains only the newest eligible final event while an older read is pending, then rechecks admission before reading again. Duplicate final events in the same native generation do not spend extra budget. Stop, successful replacement and session boundaries discard queued settlement. Each executor run owns a separate settlement object, so a validated replacement can read immediately while an old read remains pending. The old handler's finalizer can release and drain only its own object, never the replacement's active read or queue. Picker cancellation has its own abort lifetime; a refused path or dismissed picker does not invalidate active settlement. The shared start hook invalidates native work only after replacement validation succeeds. Pi omits these native hooks and keeps its existing behavior. OMP supports `session_clear`, `session_tree`, `session_switch`, and `session_branch`; those actual events reset the core. Before-transition events invalidate immediately, even if another extension later vetoes the transition. OMP custom views use an abort signal, and stale results are rejected again in the core. The adapter never modifies `before_agent_start` or system-prompt blocks.

## Verification

There were no pre-existing package suites. The new Node tests check real disposable plan files, exact marker bytes, finite follow-ups, intent and cancellation refusal, stale selection/read/delivery races, overlapping final events, abandoned replacements, genuine held filesystem errors, and native event ordering. Native host fixtures separately verify the host's real events, command dispatch, dialogs, messages, and provider requests.

Run commands through the host's resource limiter before an allowlisted private environment, with HOME, XDG directories, agent directory, workspace, and TMPDIR on NVMe. Prepare a disposable dependency graph containing local `pi-utils` 0.3.3, `typebox`, and Pi's runtime dependencies. The OMP adapter unit suite also needs the matching OMP `pi-tui` key-decoder module. Do not write through installed namespace links.

```bash
npm test
```

Run that command in the prepared copy, not against live agent state. `tests/native-runtime.py` drives installed Pi/OMP in a private `unshare -Urn` namespace with loopback up, an SSE provider with fixed request limits, a disposable plan, and bounded process cleanup. Its arguments select host, package copy, scenario, and evidence directory. The fixture keeps raw PTY bytes, full provider bodies, lifecycle events, exact plan/marker bytes, commands/environment/status, and native frames. No real plan work or model service is used.

Package with `npm pack --offline --ignore-scripts` into a directory outside the checkout. Check every archive member byte-for-byte against source, then rerun the native flows using the extracted archive. Render retained PTY bytes with `dev/omp/render-terminal.mjs`, pinned xterm.js 6.0.0, and headless Chromium. Inspect the actual PNGs. Preserve failed attempts and source/archive/artifact hashes separately from passed evidence.

The native full compiler depends on upstream host dependencies; local runtime tests do not establish a complete upstream typecheck, fresh npm installation, other-platform support, or live model compliance. Parent-owned integration and independent reviews determine acceptance.
