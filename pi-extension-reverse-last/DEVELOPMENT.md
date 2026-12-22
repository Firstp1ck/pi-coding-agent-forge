# Development guide: Reverse Last

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Entry points and capture

`index.ts` preserves Pi's key handling. `core.ts` owns the existing session stack, persistence, restoration, count handling, and Pi event capture. `omp.ts` adds native tool delegation and the OMP selector from `@firstpick/pi-utils/omp/tui-resource-selector`.

OMP's `tool_call` runs during argument preparation, before the batch is scheduled. `tool_execution_start` is an asynchronous notification and cannot guarantee a pre-mutation snapshot. Do not move capture into either event. A real two-write fixture with a delayed observer demonstrates both gaps.

The OMP entry re-registers write/edit metadata only for built-ins present in `pi.getAllTools()` at session start, checking `sourceInfo.source === "builtin"`. CLI tool exclusions and disabled edit mode must not create wrappers without native delegation. Inspection-only `WriteTool` and `EditTool` instances supply the metadata. Their live model callbacks and session settings select the native schema, grammar, approval targets, and edit mode. Never execute these inspection instances. The execution handler snapshots the native targets and delegates with same-tool `ctx.invokeTool`, which invokes the actual session-owned built-in and preserves its tool context and cancellation.

Native approval targets include rename destinations. Internal URL keys are resolved through `InternalUrlRouter` with the caller's session and artifact mapping. Only file-backed actions become file snapshots. Plain filesystem targets must be absolute approval keys; virtual keys must never be passed to filesystem readers.

Captured write/edit handlers and `reverse_last` use OMP's `concurrency: "exclusive"`. The shared mutation gate also excludes command-driven restoration. Capture occurs inside that gate immediately before delegation. Failed calls and byte-identical results do not enter the stack. Native result snapshots are not used as backups because aggregate `oldText` and `newText` can be pruned above 32,768 characters.

## Storage and lifecycle

The existing JSON format remains `{ stack: UndoOperation[] }`. Each operation has `id`, `toolName`, `timestamp`, and `files`. Each file has `absPath`, `previousExists`, and optional `previousContent`. Do not introduce another backup encoding without a separate migration decision.

Reload state on session start, switch, and branch. Discard pending capture on identity changes, and reject selection or queued restoration when its session changed. Native dialogs receive a session-lifetime abort signal; recheck it after the chooser settles and before mutation. Filesystem restoration is synchronous and checks tool cancellation before it starts.

The OMP adapter permits selection only when `ctx.mode === "tui"`. RPC can report `hasUI: true` while its custom terminal UI is unavailable, so the shared command uses its one-step default there. Pi keeps its existing terminal-input capability check.

Existing non-transactional restore and external-edit limitations remain. Pi's pre-execution event capture retains its existing scheduling limitations for operations touching the same file in a parallel batch.

## Verification

Use disposable homes, agent directories, workspaces, and history stores. Run host fixtures through the host's resource limiter and a loopback-only network namespace. A synthetic OpenAI-compatible loopback provider can return deterministic native tool calls without external inference. Keep the actual provider requests, native results, PTY bytes, and independent before/after bytes.

Check source and the final extracted npm archive against Pi 1.6.0 and OMP 19.2.1. Verify creation/deletion, BOM and CRLF restoration, native edit modes, multi-file moves/deletes, a batch above the native result-snapshot budget, failed/no-op exclusion, count validation, selection/save/cancel, restart, switch, branch, model changes, URL targets, and same-batch mutation/undo ordering. File bytes and stored stack contents must establish the expected result independently of reported step counts.

Render real PTY captures with pinned xterm.js 6.0.0 and headless Chromium. Inspect the native chooser and restored-result PNGs. A registration card is not functional evidence.

Pack with `npm pack --ignore-scripts --offline`, inspect the extracted manifest, and compare every shipped file against its source. Both entry points, shared runtime, and all guides must ship. Publish `@firstpick/pi-utils` 0.3.3 before publishing this dependency range.
