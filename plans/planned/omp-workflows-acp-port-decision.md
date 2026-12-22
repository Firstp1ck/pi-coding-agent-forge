# Workflows ACP port decision

## Approved package change

Workflows needs separate task processes with its policy guard loaded and ambient MCP disabled. The completed diagnostics show that stock OMP 19.2.1 ACP provides that launch mode and keeps the authored model. Public extension events can supply the structured usage and error data ACP itself omits.

The OMP port uses ACP for prompts and cancellation, plus a private child channel for exact assistant accounting and settlement. Pi keeps its JSON transport and existing behavior. This changes the OMP child-transport contract. The user authorized isolated implementation and verification, with publication, acceptance and a merge into `main` still subject to their existing gates.

Status: approved for conditional isolated implementation on 30 November 2026. The user selected **“Implement the isolated port (Recommended)”** after the completed telemetry diagnostic. Its incomplete checks and failures remain in the ledger. This decision does not reopen provider-rejected or cancelled tasks for other packages.

## Implementation boundary

One implementation worker owns only `pi-extension-workflows/**` in a T3-managed isolated checkout based on the canonical readiness branch. Parent owns shared plans and integration into `feat/omp-package-readiness`. Use stock OMP 19.2.1 and Pi 1.6.0, existing sandbox and state formats, public APIs, separate owned child processes and current dependency rules. No host patches, private host imports, new engine, parent-process SDK sessions, copied credentials or changed authored model. Preserve the already approved Pi-equivalent restrictions on OMP-only recovery/virtual targets and read/grep URL targets.

The implementation worker is Claude Opus 5.5 at medium effort under the current shared policy. The earlier Sol implementation brief remains a behavior reference; its stopped diagnostic is not resumed. Original Sol and Astra replacement review slots and the two-round limit remain intact. Preserve explicitly authored `task.model`; the prior parent disposition does not add a new reconstruction of the parent's model scope from an unrestricted registry.

The worker's unique handoff is `handoffs/omp/workflows-acp-port-opus-v1.md` within its own checkout. Keep all new evidence under a unique the review directory directory. Do not overwrite historical Workflows handoffs or the canonical readiness evidence. Parent alone updates shared plans, ledger, integration and acceptance.

Before product changes, establish that the production parent runtimes can create the private channel through public process APIs. The diagnostic used Python to pass a FIFO; that does not prove Node/Bun extra-stdio behavior. Bound writes and reads without assuming a default pipe capacity or using private runtime handles. A blocked or lost reader must end in bounded failure and owned cleanup. Correlate the two public message events without assuming timestamps are unique; reject missing or inconsistent evidence rather than inventing zero usage.

Keep the existing per-assistant accounting formula, token and turn comparisons, structured task failure and five-second termination grace followed by the owned process-tree kill fallback. Distinguish explicit cancellation from a provider error without hiding either. A zero-usage abort remains visible under the old formula. Do not replace these rules with end-of-prompt budgets, approximate turns or message-text error parsing.

Use the public per-child Auto-QA control to suppress implicit `report_issue`, then verify the exact tool list offered to the provider. Preserve Pi tool meanings when mapping tools for OMP. Do not silently map filename search to semantic search or ignore an unsupported authored tool. Complete the root, shell and network policy checks under the approved Pi-equivalent scope, including lists, aliases, search patterns, missing paths and native edit modes. MCP suppression alone is not containment proof. No permission may broaden to make the port pass.

## Sequence and gates

1. Inspect current callers and original worker contract. Prototype the actual Node/Bun child boundary in scratch. Before running, record the launch/request/time budget and independent expected values. Use at most eight host launches, 80 attributed synthetic requests, eight minutes of executed prerequisites and one harness-only correction. Stop if a required public interface cannot preserve the contract; no automatic architecture pivot or extra probe unit.
2. If those prerequisites pass, implement the OMP adapter and policy adaptation in the isolated package. Add fail-before regressions for changed behavior, preserve existing assertions, bump the patch version and update the three documentation layers. Preserve Pi commands, worktrees, snapshots, receipts, replay, schedules, pause/resume and persisted results.
3. Complete source, exact archive and clean installation checks, genuine stock-host end-to-end flows and meaningful native captures. Verify real stored run state, approved writes and refusals, exact budgets, cancellation before and during a reply, channel faults, forced cleanup, tool offerings and absence of owned survivors. Retain original failed evidence. Missing provider bodies or cleanup records do not count as passes.
4. Parent inspects and integrates only the verified package change. Preserve the original independent review slots and round limits; no historical rejected task becomes a pass or restarts automatically. Acceptance still requires the established reviews, Pi regression and final supported-inventory gates. Publication and the full `main` merge remain outside this unit.

All build, test, packaging, dependency and fixture commands use the host's resource limiter; private HOME/XDG/agent/workspaces and loopback-only synthetic providers stay beneath the scratch directory. No user sessions, real inference, foreground GUI, global install, push, publication or CI. A necessary host source change, unsupported interface, new dependency or behavior restriction beyond the approved Pi-equivalent scope stops implementation with evidence for parent disposition.
