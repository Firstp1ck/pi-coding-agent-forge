# OMP feature-routing prompt contract

Port only `pi-extension-feature-system-prompt` as one isolated package worker under the canonical readiness plan. The parent owns shared plans, integration and reviews. No children or other-package edits.

## Current boundary and permitted adaptation

The Pi implementation creates a tool-free, in-memory classifier session using `ModelRuntime.create`, `createAgentSession`, `SessionManager.inMemory` and `SettingsManager.inMemory`. The installed OMP 19.2.1 probe in `reports/omp-readiness/baseline/pending-controlplane-exports/sdk.json` reports `ModelRuntime` as undefined through both SDK import names. It reports other exports, not their behavioral compatibility. The first combined probe failed and is retained; separate successful SDK and AI probes are authoritative. Do not infer package readiness or the absence of other APIs from that first failure.

Implement a narrow host-specific classifier backend if required. It may use a supported native session or completion API, but it must preserve the current classifier's information boundary and outcomes. No new runtime dependency, global API shim, new tool, taxonomy change, fallback model or policy redesign. Preserve the Pi entry and exported helpers for existing consumers/tests. Patch-bump and update the utility minimum to the integrated 0.3.3 when touching its imports. Ship both entries, guides and required resources.

## Required behavior

- Classify synthetic feature requests as lightweight or complex through a real loopback model call using the current selected model. Verify the actual request and response path, rather than injecting a classification function into the package and calling that a host test.
- The classifier receives only bounded current request text and the existing conservative continuation context. It has no tools, skills, repository context, memory, recursive extensions or persistent session. Do not send hidden user context or read other live authentication/configuration sources to construct it.
- Preserve all taxonomy values, strict JSON/allowed-kind/reason limits, feature-only routing, obvious non-feature fast paths and trusted Pi child bypass. Malformed output, unavailable model, timeout and cancellation retain the existing fail-closed guidance and clear stale state. Do not interpolate untrusted reason text into a privileged system prompt.
- Preserve OMP prompt arrays byte-for-byte and append separate policy blocks. Pi keeps its string contract. Feature skill availability must reflect the effective enabled catalog, including native exclusions and the active shared selector policy when that selector is enabled in TUI. Verify both extension orders with setup-skills, as well as no-selector and inactive-mode behavior; loaded metadata alone is not proof of effective availability.
- Preserve continuation reuse and structured status updates. Native session switch/branch/rewind must not carry classification from another branch. Inspect actual OMP lifecycle events instead of assuming Pi's `session_tree` event covers them. Custom-message starts must not classify missing user text or erase the prior valid user decision.

## Verification and handoff

Run existing tests/check/smoke, meaningful actual Pi regression, and real OMP source/archive classifier requests. Include known feature/non-feature inputs, continuation, invalid output, timeout/cancellation, missing/disabled workflow skill and multi-block prompt preservation. Verify side effects and classification context against independent expected requests/results. Check the declared minimum utility exports, final archive bytes/resources and Markdown layers/links/fences/whitespace. Capture and inspect genuine OMP PTY screenshots showing actual routing/status behavior. Scripted classification proves protocol behavior, not model judgment or compliance.

Own package files plus ignored `handoffs/omp/pi-extension-feature-system-prompt.md` and `reports/omp-readiness/screenshots/pi-extension-feature-system-prompt/`. Use allowlisted disposable HOME/XDG/agent/workspaces, synthetic requests, NVMe scratch and `PYTHONDONTWRITEBYTECODE=1`. Every test/build/install/pack/fixture-host/render command runs below the host's resource limiter; the delegated worker session itself stays outside it. Disable implicit providers and retain scratch instead of unnecessary deletion traps. No live credentials/configuration/sessions/memory, external inference, foreground windows, CI, push or publishing.

Retain exact commands/cwd/environments/statuses, raw PTY output, classifier and main-provider requests, statuses, original policy hashes, source/tree/archive/artifact digests and failed attempts. Commit package paths only and return task/base/result, changed files, every check/outcome, omissions, limits and integration steps. Stop if preserving the behavior requires broader ownership, a new dependency, changed policy or an unsupported required host capability.
