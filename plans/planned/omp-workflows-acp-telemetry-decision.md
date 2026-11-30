# Workflows ACP extension telemetry diagnostic

## Problem and proposed result

Stock OMP 19.2.1 ACP suppresses ambient MCP while preserving authored models, but its client messages omit the per-assistant usage and structured error status required by Workflows. The completed ACP prerequisite therefore cannot support a production adapter by itself. Keep exact token and turn accounting, structured errors and the current bounded process-tree cleanup.

The proposed diagnostic adds a private pipe from the explicitly trusted policy extension to its owning parent process. ACP still carries session creation, prompts, output and cancellation. The pipe carries only structured assistant accounting and settlement metadata from public extension events. It must never carry credentials, provider payloads or full model context, and it must not modify the assistant message or tools. No host source or binary changes are allowed.

## Source basis and uncertainty

The public extension API exposes `message_end` with the complete detached assistant message and `ctx.abort()`. Unlike an awaited control hook, `message_end` is notification-only. The public `assistant_message` hook runs before ordinary finalized-message dispatch and exposes the same structured metadata, but aborted or alternate recovery paths may not pass through it. These are complementary candidates to inspect, not permission to assume identical delivery or count an assistant twice.

Stock source is pinned to v19.2.1 at `b55cd1bb664d8ab46ddc77f2a34eb47555dbf1ac`, binary SHA-256 `e8b937f9bf023baa147bdd300ad5421af0a6ef8b1f350c47a9a93d5fca94feca`. Workflows remains unchanged at tree `a5d49f929fd98057631c91e09f90380d8443fe5f`. Source locations are the public extension types and runner, SDK assistant-message bridge, agent loop and session event delivery. The parent audit pins those files. Runtime ordering, inherited-pipe behavior, exact error/abort delivery and budget stops remain unverified.

## Decision

Status: approved bounded diagnostic on 30 November 2026. The user selected "Test the private telemetry channel (Recommended)" in response to the explicit six-launch proposal. This authorizes extension-to-parent telemetry and the separate test budget below. It does not authorize production adoption or a package implementation.

## Approved diagnostic contract

One Claude Opus 5.5 medium worker owns scratch files only. Parent remains the only canonical writer. Read the completed ACP handoff and parent audit, the current task runner's accounting and cleanup rules, and this proposal. Use the same unchanged stock host, an exact copy of the unchanged policy guard, private HOME/XDG/agent/project state, loopback synthetic provider and private PID/mount/network namespaces. No children, external inference, user configuration changes, package/tracked edits, dependency changes, host patches, publication or CI actions.

Use a dedicated inherited pipe with finite frame and total-byte bounds. Telemetry must be separate from ACP stdout, stderr and model messages. Every frame must bind to the owned child, session and sequence. Fail closed on missing, malformed, truncated, duplicate or inconsistent accounting. Do not silently infer zero usage or parse error text. Compare the old JSON accounting formula at assistant-message boundaries with an independent scripted oracle. Do not introduce a per-token guarantee that the existing runner never made.

Required checks:

- Exact input, output, cache and cost accumulation, exact assistant turn counts and no duplicate accounting on multi-turn and parallel-tool responses.
- Token and turn thresholds stop the ongoing task at the existing boundary. No subsequent provider request or mutating tool may run after the stop is latched.
- A provider error remains a structured failed task even when ACP returns `end_turn`; cancellation and partial usage remain distinct from success and missing evidence.
- The authored model, exact tool set, trusted guard and MCP suppression remain intact. Reuse synthetic foreign opt-ins and a colliding model-provider name.
- Malformed, missing and cut-off telemetry produce bounded failure. A lost reader must not strand a child or block it indefinitely.
- Early cancellation, ordinary exit and forced cleanup settle under the existing five-second termination grace followed by the owned process-tree kill fallback. Preserve any slower host exit as a failed observation.

Write expected values before launching. At most six native launches, 60 synthetic requests, eight minutes of executed probes, fifteen minutes of preparation and a 30-second per-host deadline. Permit one harness-only correction within those totals and keep the original attempt. Stop at a product contradiction or an unsupported interface; no alternative transport, relaxed accounting, private host imports or automatic extra launch. All verifiers and fixture commands use `t3-build`.

Return a unique retained evidence directory with exact commands, environment, frames, requests, process identities, timings, hashes, pass/fail/unrun rows and disclosed deviations. This is a diagnostic, not an independent implementation review. Parent must inspect the raw evidence before approving a separate adapter contract. Existing containment, Pi regression, source/archive/installed, screenshot, review and supported-inventory gates remain open.
