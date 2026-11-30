# Workflows ACP child diagnostic decision

## Proposed change and reason

Workflows currently launches each task as a separate OMP process using JSON print mode. Stock OMP 19.2.1 has no MCP-off control in that mode that also permits its policy extension and preserves every authored model. The tested discovery overlays either disable a valid model provider or leave ambient MCP active.

Stock's public ACP mode creates each session with MCP disabled and can load an explicitly trusted extension. ACP (Agent Client Protocol) is a JSON-RPC protocol over standard input and output. A proposed child would use `omp --mode acp --trusted-extension <guard> --model <authored-model>` instead of JSON print mode. Each task remains a separate process; the package would need new event, usage and cancellation mappings.

This changes the existing child-transport contract. The parent requests approval for a bounded diagnostic of that design, not adoption or implementation. No ACP launch is authorized by this proposal alone. Keeping the current JSON transport leaves the host MCP-off prerequisite unresolved; it does not make the package ready.

## Scope after approval

Use unchanged stock OMP 19.2.1 and the public ACP protocol. Retain explicit policy-extension loading, the authored model and model restrictions, allowed tools, root/shell/network ceilings, separate process ownership, finite token/turn/time budgets, abort and complete cleanup. No private imports, provider substitution, SDK session in the parent process, copied credentials, user configuration changes or host patches.

Run only scratch diagnostics with a loopback synthetic provider, synthetic user/project MCP startup markers, representative foreign opt-ins including `CLAUDE_CONFIG_DIR`, private HOME/XDG/agent/project state and PID/mount/network namespaces. Compare the same authored custom model with and without a colliding discovery provider name. Actual tool execution must prove a harmless permitted read, a refused outside-root call and refused shell/network work; registration is insufficient. Verify the declared tool set rather than assuming the CLI flag is honored.

Capture exact ACP initialization, session creation, prompt/update/cancel messages and provider requests. Compare text, tool results and token usage with independent fixture values. Missing usage or unsupported cancellation is a failed prerequisite, not a zero or successful no-op. Check protocol defaults and effective settings, ambient MCP markers and daemon/process ownership before and after cleanup. An unexplained survivor or permission expansion blocks implementation.

One Opus 5.5 medium scratch-only worker may run after approval. At most eight native launches, 60 synthetic provider requests, eight minutes of executed probes, fifteen minutes of active preparation and a 30-second deadline per host. Allow one harness-only correction inside the same budget, preserving its failed attempt. Stop at a product contradiction; do not add new protocols or relax assertions. Use `t3-build` for all verifiers and fixture commands. No package/tracked/host/Git edits, children, external inference, publication, PR or CI actions. Parent alone writes canonical state.

## Decision and later gates

Status: **approved for the bounded diagnostic on 30 November 2026**. After the parent explained why ACP could suppress MCP without changing OMP source, the user answered “ok”. This authorizes the proposed diagnostic, not a production transport change or package acceptance.

A successful diagnostic would support a separate isolated implementation contract. Workflows would still need its original behavior checks, Pi regressions, source/archive/installed verification, screenshots, independent bounded reviews and final supported-inventory integration. No supported-package count changes at this decision.
