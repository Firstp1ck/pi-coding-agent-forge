# Development guide: Workflows for Pi

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## OMP readiness exclusion

The isolated ACP/private-telemetry candidate has parent-verified corrections, but its native-start budget failed at 99/96 and native/Pi acceptance and integration remain incomplete. Both original review rounds are exhausted. The user explicitly excluded this unfinished adaptation from the OMP release scope on 30 November 2026. Preserve existing negative and partial evidence; do not treat the exclusion as a host-source impossibility claim, a passing review or authorization to retry a cancelled/rejected task. Pi stays in the final regression inventory.

## OMP descendant ownership on Linux

The native shell detaches external commands into their own sessions and groups. Signalling only the task group therefore misses ordinary tool descendants. The OMP runner samples numeric PID, parent and start-time fields from `/proc` every 250 ms while the task is active and refreshes its set at termination. It retains identities across reparenting and checks start ticks again before signalling each descendant. For descendants using the same executable, it checks the second argument against stock 19.2.1's shared-daemon selector and excludes that daemon and its descendants. Arguments and environment values are never retained or logged. Loss of the process table fails the task; other platforms retain their existing process handling and are not verified by the Linux checks.

The process `exit` event and stdio `close` are separate boundaries. A detached child can keep inherited pipes open after the task has died, so exit initiates bounded cleanup of observed surviving descendants without waiting for close. The normal five-second SIGTERM grace and SIGKILL fallback remain. This observes ownership rather than creating an OS sandbox; trusted allowed programs and concurrent forks still require the existing policy assumptions.

Stock OMP also retains deleted-session path pointers and empty session-owner lock files outside the private task session directory. These are host-owned metadata, not surviving transcripts. The package leaves them to host maintenance and never kills a shared daemon to remove them.

## Local live self-test

`/workflow-test` is intentionally **local-dev only** and is not published to npm. It lives in `dev/workflow-test-extension.ts`, which is excluded from the package `files` list.

For local TUI regression testing from this repository, load both the production extension and the dev self-test extension:

```bash
pi -e ./pi-extension-workflows/index.ts -e ./pi-extension-workflows/dev/workflow-test-extension.ts
```

Then run:

```text
/workflow-test                 # deterministic, no model-cost test runner
/workflow-test --keep          # keep the temp target for inspection
/workflow-test --real          # prompt, then use real Pi subprocess agents
/workflow-test --real --confirm-real
```

The command creates an isolated temporary target project, loads a project-local self-test workflow from that target, runs it through the same workflow runtime, and verifies the resulting summary markers. The default deterministic mode is intended for repeatable TUI regression checks while features evolve. Real mode is closer to a true agent fanout run, but may use model/tool budget.

NPM installs of this package expose `/workflow`, `/workflow-clear`, `workflow_run`, and `workflow_status`, but not `/workflow-test`.

Workflow Mode publishes human-readable native status plus a versioned RPC payload. It fails closed when another extension announces an active exclusive mode.
## Development

Run tests:

```bash
npm test
```

The tests use Node's TypeScript stripping support, QuickJS/WASM, fake task runners, and a deterministic local Node JSONL subprocess fixture. They do not launch Pi or make provider/network calls. The runtime suite is also validated with Bun when available.

## OMP host

`package.json` declares `omp.extensions: ["./omp.ts"]`. OMP reads `pkg.omp` before `pkg.pi`, so only `omp.ts` loads there. It is `index.ts` with `createSubprocessTaskRunner({ host: "omp" })`; everything above the task runner is shared.

Task processes (`src/omp-task-runner.ts`):

- Command: `<process.execPath> --mode acp --trusted-extension <abs src/omp-task-extension.ts> --session-dir <private tmp dir> [--model M] --tools a,b`. ACP ignores `--no-session` and always persists its session, so each task gets a `pi-workflow-omp-session-*` directory under the OS temp dir, removed after the process group exits, or by a synchronous `exit` hook when the host exits before a cancelled task has finished. `--trusted-extension` disables extension discovery and allowlists exactly that file; ACP sessions run with MCP disabled. An authored `task.model` is passed unchanged.
- Environment: `PI_EDIT_VARIANT=replace`, `PI_AUTO_QA=0`, `PI_WORKFLOW_OMP_TASK_CHANNEL=v1:<32 hex nonce>:<output cap>`, and `PI_WORKFLOW_AGENT_POLICY` with the allowlist mapped to OMP names (removed when the call has no policy).
- `mapToolsForOmp`: `find`→`glob`, `ls` folded into `read`, unsupported names return an error.
- ACP handshake within 30 s; the extension's `hello` frame within 5 s must report the same session, the requested model (bare id matches `provider/id`) and exactly the requested tools.
- ACP client requests: `session/request_permission` comes from OMP's ACP gate for `bash` and `edit` (and `delete`/`move`, which a task can never hold). OMP emits `tool_call` before that gate, so the policy guard has already admitted the call. Stock 19.2.1 `session-tools.ts` sets `kind: "execute"` only for `bash` and omits `kind` for the other gated tools; the mapping below relies on that version-specific behavior. The runner answers `allow_once` only for its own session while the task is live, when `allow_once` is offered and the gated tool (`bash` for `kind: "execute"`, otherwise `edit`) is in the task's tool set; otherwise `cancelled`. It never answers `allow_always`. Each answer is recorded in `raw` as `workflow_omp_permission`. Other client methods (file system, terminal) get `-32601`.
- Spawned with stdio `pipe` ×5 in its own process group; SIGTERM to the group, SIGKILL after the grace period.

Private channel (`src/omp-task-protocol.ts`, `src/omp-task-extension.ts`): fd 3 carries newline JSON frames `{v, nonce, pid, seq, kind, ...}` child→parent; fd 4 carries one `{seq, nonce, stop}` ack per frame. Kinds: `hello`, `agent_start`, `assistant` (from the awaited `assistant_message` hook, or from `message_end` for aborted messages), `assistant_end`, `event`, `agent_end`, `fault`. Each frame waits ≤3 s for its ack; frames are capped by `frameLimitBytes` and 8 MiB total. The frame bound allows six encoded JSON bytes per retained text byte, plus worst-case escaped error text and metadata; it does not raise the decoded output cap. The parent buffers bytes through each newline before decoding UTF-8, and refuses a trailing incomplete frame. A late, malformed, foreign or missing ack breaks the channel: the child aborts and blocks every later tool call, and the parent fails the task with `Workflow task telemetry failed: …`. Usage fields are null when absent, never zero. The parent's `completeUsage` accepts an `assistant` record only when `input`, `output`, `cacheRead`, `cacheWrite`, `totalTokens` and `cost` are all finite, non-negative numbers (stock OMP 19.2.1 sends explicit zeros for aborted and error messages); otherwise the task fails with `assistant record has incomplete usage`. The shared `addUsage` formula still treats absent fields as zero for Pi JSON events and is unchanged. Budget checks (`src/agent-usage.ts`) are shared with the Pi runner: tokens use strict `>`, turns use `>=` unless the reply ended with `stop` or `error`.

Tool guard (`src/omp-tool-guard.ts`), loaded after the shared `subprocess-policy-guard.ts`. It expands every target OMP could derive from an argument: brace- and escape-aware `;`/`,`/whitespace lists, quoted entries, `:` and `@` prefixes, trailing selectors (`:1-20`, `:raw`, `:conflicts`, `:img`), unicode spaces, `file://`, `\\?\`, backslashes, `~`, and a glob's static base resolved against each `glob.path` entry. Every resulting path must pass `inside()` (lexical and realpath). It refuses `://` targets, opaque `scheme:rest` targets classified as OMP 19.2.1 `extractUriScheme` does (a URI unless the scheme has one letter or a dot, or `rest` is a read selector chain), drive paths (`C:/`, `C:\`, `C:`; OMP maps them on Windows and WSL), `www.` reads and missing effective `www.` grep targets. For fuzzy grep URLs, an existing full literal path wins over delimiter recovery; only a missing literal is split in stock semicolon/comma/whitespace order, including an empty trailing list component. A dangling literal link still reaches the stock URL fallback and is refused. Containment continues to check every conservative spelling independently. It also refuses `..` after a glob segment (a Pi `find` pattern never climbs, and a wildcard can match a symlinked directory), bash `async`/`name`/`ready`, and edit inputs with keys other than `path`, `old_string`, `new_string`, `replace_all`. `~user` stays a containment check because OMP's `expandTilde` resolves it to `$HOME/user`. An edit's `path` must resolve, in every spelling the guard derives, to an existing regular file (`editSourceProblem`); the root's nearest-ancestor containment check is not an existence check, and OMP's native edit can recover a missing source by editing another file. Relative edit paths resolve against the root, or the process cwd when no policy is set. This is a pre-call check; it does not bind the native apply to the checked inode, so a concurrent delete or rename between check and apply is not covered. The `@` prefix is stripped only before absolute, home or drive forms, matching stock native normalization. A literal `@name` source does not require an unrelated `name` file. Without a policy root only the non-path refusals and the edit-source check apply.

Tests: `tests/omp-tool-guard.test.mjs` (includes cases the shared guard alone admits) and `tests/omp-task-runner.test.mjs`, which drives the real runner and extension through `tests/fixtures/fake-omp-acp.mjs`, a scripted ACP host. Neither launches OMP. `npm test` needs `@firstpick/pi-utils` as a symlink to the repository package (Node will not strip types under `node_modules`) and `typebox` resolvable; `npm ci --legacy-peer-deps` installs the rest.

## Preserved implementation and format details

Minimal modular workflow runtime extension for Pi.

This package implements a modular workflow foundation:

```text
Workflow Source → Validation/Policy → Run State → Phases → Agent Fanout → Final Result
```

It supports both the legacy JSON Workflow IR and capability-only JavaScript workflows. JavaScript runs inside a bounded QuickJS/WASM context and can orchestrate Pi subprocess agents without receiving Node.js, filesystem, shell, environment, or network globals.

## Commands

```text
/workflow list
/workflow status [run-id]
/workflow mode [once|on|off|toggle|status]
/workflow-setup
/workflow run <workflow-name> [json-args]
/workflow <workflow-name> [json-args]
/workflow pause|resume|abort <run-id>
/workflow retry <run-id> <call-id>
/workflow worktrees|apply|cleanup <run-id>
/workflow save <run-id> --project|--user
/workflow format <trusted-workflow-path>
/workflow import-claude <path>
/workflow bundle export|import ...
/workflow schedule list|add|remove|run-due
/workflows
/workflow-clear
```

Example:

```text
/workflow run deep-research-minimal {"topic":"Pi workflow extensions"}
```

## Tools

- `workflow_run` — asynchronously launch a workflow from `scriptPath`, inline `script`, or saved `name` (in that precedence order). Successful launches return `async_launched` and `terminate: true`.
- `workflow_status` — inspect a run by ID or the latest active/historical run.

Generated JavaScript requires an approval dialog even when `confirmRun` is true. The dialog supports Run once, remembered approval for the exact project/script/policy hashes, raw source inspection, and Cancel.

## Workflow files

Bundled workflows live in:

```text
workflows/*.js
```

The bundled `deep-research-minimal` workflow is JavaScript. Its former JSON definition is retained under `workflows/legacy/` for migration reference but is not discovered or executed.

User and trusted-project JavaScript workflows are discovered from:

```text
~/.pi/agent/workflows/*.js
.pi/workflows/*.js
```

`PI_CODING_AGENT_DIR` overrides `~/.pi/agent`. Project-local workflows are loaded only when `ctx.isProjectTrusted()` reports that the project is trusted. A saved filename must match `meta.name`.

Minimal JavaScript workflow:

```js
export const meta = {
  name: "audit-routes",
  description: "Audit route handlers",
  phases: ["discover", "verify"],
  pi: { maxConcurrency: 2, maxAgents: 20, maxNestingDepth: 16 }
}

const files = await phase("discover", () =>
  agent("Find route files", {
    label: "discover",
    tools: ["find", "read"],
    schema: {
      type: "object",
      required: ["files"],
      properties: { files: { type: "array", items: { type: "string" } } }
    }
  })
)

return phase("verify", () =>
  pipeline(files.files, file => agent(`Audit ${file}`, {
    label: `audit:${file}`,
    tools: ["read", "grep"]
  }), { concurrency: 2 })
)
```

Runtime globals are `args`, `agent()`, `phase()`, `parallel()`, and `pipeline()`. Editor declarations are shipped in `workflow-runtime.d.ts`; deterministic whitespace formatting is available through `/workflow format`. Tested starter scripts live under `workflows/templates/` for audit, research, migration planning, and bounded verify loops.

Policies can declare concurrency, total agents, nesting depth, run/phase token/cost/time budgets, per-agent token/turn limits, and bounded transient retry:

```js
pi: {
  maxConcurrency: 2,
  budgets: {
    run: { maxTokens: 100000, maxCostUsd: 2, maxTimeMs: 900000, maxAgents: 20 },
    phase: { maxTokens: 30000, maxCostUsd: 0.75, maxTimeMs: 300000, maxAgents: 8 },
    agent: { maxTokens: 12000, maxTurns: 6 }
  },
  retry: { maxAttempts: 3, baseDelayMs: 500, maxDelayMs: 5000, jitter: 0.2 }
}
```

An individual call can tighten, but cannot increase, its effective limits:

```js
await agent("Summarize the audit", {
  label: "summary",
  maxTokens: 6000,
  maxTurns: 3
})
```

`maxTokens` counts reported input, output, cache-read, and cache-write tokens. `maxTurns` counts assistant messages, including assistant messages without usage metadata; this also makes recorded `usage.turns` reflect every assistant turn for unbudgeted calls. Both policy and call values must be positive integers, and call values participate in replay fingerprints. A token-bounded call without an explicit `maxTurns` receives a default cap of 8 assistant turns.

When a run or phase token budget is configured, each non-replay attempt reserves capacity synchronously before worktree setup or scheduler dispatch. For each applicable scope, the deterministic quantum is:

```text
max(1, floor(scope.maxTokens / max(2, effective maxConcurrency)))
```

The dispatched allowance is the minimum positive run/phase remaining capacity, applicable scope quanta, `budgets.agent.maxTokens`, and the call's `maxTokens`. Active reservations reduce remaining capacity, preventing concurrent calls from oversubscribing a scope; unused reservation is released when an attempt settles.

Enforcement occurs when the subprocess reports an assistant `message_end`. Token enforcement therefore can stop only after one response has exceeded its allowance; that response's partial text and complete reported usage are retained, but no later turn is allowed. Each bounded attempt receives an internal instruction to use tools selectively and return its concise best answer before the final allowed turn. A model-authored final response at the turn limit completes normally; if the model instead continues, turn enforcement hard-stops the subprocess at that boundary. The hint improves useful-result behavior but is not a provider-level output guarantee.

Every settled retry attempt is charged once to the task's cumulative usage, including transient failures. Agent budget stops are `budget_exhausted`, retain partial evidence, and are not retried. Write actions are never retried automatically. Replay hits neither reserve nor spawn a subprocess, but their cached usage is charged once to the current run and can exhaust its run or phase budget.

## Workflow Mode

Enable persistent Workflow Mode for the current Pi session:

```text
/workflow mode on
```

While enabled, the extension augments the main agent's system prompt so substantive requests are planned as reusable JavaScript workflows and sent through `workflow_run`. Disable it with `/workflow mode off`. Use `/workflow mode once` to arm only the next agent turn.

Generated workflows declare needed `write` or `shell` values in `meta.pi.permissions` as workflow-wide upper bounds. The effective user/project `workflow-policy.json` ceiling may narrow or deny them. A global permission does not give every call that authority: each mutation-capable `agent()` call must explicitly request `bash`, `write`, `edit`, or `apply_patch` in its own `tools` array, while planning and review calls remain read-only. Authority is never inferred from phase names.

```js
export const meta = {
  name: "implement-and-review",
  description: "Make an approved change, then review it read-only",
  phases: ["implementation", "review"],
  pi: { permissions: { write: true, shell: true } }
}

const implementation = await phase("implementation", () =>
  agent("Implement and test the approved change", {
    label: "implement",
    tools: ["read", "edit", "bash"]
  })
)

return phase("review", () => agent(`Review this result: ${implementation}`, {
  label: "review",
  tools: ["read", "grep"]
}))
```

Workflow Mode does not create, edit, or relax user or project `workflow-policy.json` files. Missing ceilings remain deny-by-default; configure them separately and deliberately when broader authority is intended.

The WebUI exposes the same extension-owned mode through its **Workflow** toggle. The browser sends canonical `/workflow mode on|off` commands and reflects the extension's `workflow-mode` status; it does not rewrite ordinary prompts itself.

## Current safety model

- JavaScript metadata is parsed statically before execution.
- Imports, Node host identifiers, `eval`, `Function`, and WebAssembly are rejected or removed.
- Script execution uses a QuickJS/WASM heap with memory, stack, time, concurrency, and agent-count limits.
- The script receives JSON-compatible values and orchestration capabilities only.
- Read-only tools (`read`, `grep`, `find`, and `ls`) remain the default.
- Write, shell, and network permissions default to deny. Explicit user/project ceilings are loaded from `workflow-policy.json`; project ceilings can only narrow user authority.
- Every write agent receives a separate git worktree. Binary patches, base commit, branch, dirty state, and changed files are persisted; the target checkout changes only after `/workflow apply` confirmation and configured verification.
- A subprocess policy-guard extension blocks tools outside each call's frozen allowlist and lexical or symlink filesystem escapes. `bash` additionally requires the call's shell permission and accepts only one simple command whose executable is in the effective shell allowlist; shell operators, substitutions, unquoted expansions/comments, redirections, newlines, ambiguous quoting, and executable-path bypasses are rejected.
- A shell allowlist is not an OS sandbox: an admitted executable retains its full behavior, including subcommands, file arguments, child processes, and possible access outside the worktree. The network allowlist governs Web/network tools only; it cannot constrain network access performed by an allowlisted shell executable. Allowlist script-running or network-capable programs only for repositories you trust.
- The LLM-callable `workflow_run` tool requires explicit `confirmRun: true` and separate launch approval when no exact remembered consent exists.
- Every accepted run persists immutable source and policy snapshots plus versioned run, event, call, usage, and result artifacts under `~/.pi/agent/workflow-runs/<session-id>/<run-id>/`.
- Runs execute asynchronously through a global scheduler; cancellation terminates subprocess process groups.
- Replay resume caches unchanged completed calls; changed, failed, running, and explicitly retried calls run again. Pause lets active calls finish but starts no new work.
- Run/phase admission and per-agent token/turn stops produce `budget_exhausted`; transient read-only failures use bounded exponential backoff with jitter.
- Token/turn limits do not grant new tools or authority. Shell, write, filesystem, and network authority still require the exact call tool request and applicable permission ceiling.
- Large agent/token policies are shown before launch and while running.

## Saving and JSON migration

Save a successful generated JavaScript run explicitly:

```text
/workflow save <run-id> --user
/workflow save <run-id> --project
```

Existing files are never overwritten without confirmation. Project saves require a trusted project. Saved scripts are revalidated and their filename must match `meta.name`.

Legacy JSON discovery/execution remains temporarily available for user and project workflows and emits a deprecation warning. Migrate JSON manually by expressing its phases and tasks with `phase()`, `parallel()`, `pipeline()`, and `agent()`, then save the resulting `.js` file in one of the directories above. JSON execution will be removed only after no bundled workflow uses it, a released version has emitted warnings, migration documentation exists, and TUI/WebUI JavaScript lifecycle tests pass.

### Permission ceilings

User ceiling: `~/.pi/agent/workflow-policy.json` (or `$PI_CODING_AGENT_DIR/workflow-policy.json`). Optional trusted-project ceiling: `.pi/workflow-policy.json`. Both use:

```json
{
  "schemaVersion": 1,
  "permissions": { "write": true, "shell": false, "network": false },
  "shellAllowlist": [],
  "networkAllowlist": [],
  "verificationCommands": [["npm", "test"]]
}
```

If both files exist, permissions and allowlists are intersected. If the user file is missing, broader permissions default to deny; a project file can only narrow user authority. These files are never automatically created or relaxed.

Use `/workflow-setup` in Pi's native TUI to explicitly review and save the **global user** ceiling. It starts from the current policy (or all-deny when missing), accepts newline-delimited shell and network allowlists plus one JSON argv verification command per line, and shows the normalized JSON and target path before Save. Cancel or a declined review never creates a file. The setup flow is never invoked automatically by generated workflows or model tool calls. An empty verification command list is supported, but applying worktrees then requires an explicit waiver.

A workflow's `meta.pi.permissions` request is also only an upper bound, and each `agent()` call receives only the tools explicitly listed on that call. Shell commands are limited to one simple allowlisted command without shell operators, substitutions, unquoted expansions/comments, redirections, newlines, ambiguous quoting, or executable-path bypasses. Allowlisting a command grants that executable's full argv-level capability and is not OS-level containment. Network tools require explicit URLs whose hosts match the effective allowlist; shell executables are outside that host filter. Unmerged mutation-capable worktrees are preserved during cleanup or recovery.

### Bundles, compatibility, and schedules

`/workflow bundle export` writes a versioned bundle containing exact source bytes/hash, metadata, effective policy requirements, and test vectors. Import requires project trust where applicable and explicit conflict review. `/workflow import-claude` performs conservative best-effort inspection: code fences may be removed, but unsupported imports, default exports, host globals, or syntax are reported rather than rewritten.

Schedules are versioned metadata stored outside workflow scripts in `workflow-schedules.json`. `/workflow schedule run-due` requires interactive confirmation and ordinary workflow approval, preserving deterministic script semantics.

Direct `/<workflow-name>` aliases are intentionally not registered in v1 because they can collide with Pi and extension commands. `/workflow run <name>` and `/workflow <name>` remain canonical and completion-aware.

See:

- `docs/planned/workflows/Workflow_js-runtime-implementation-plan.md`
- `docs/workflows/Workflow_js-runtime-threat-model.md`
- `docs/workflows/Workflow_js-runtime-architecture-decisions.md`
