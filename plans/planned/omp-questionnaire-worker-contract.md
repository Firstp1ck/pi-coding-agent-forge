# OMP questionnaire package contract

Port `pi-package-questionnaire` as one isolated implementation unit under the repository OMP readiness plan. The parent owns integration, review and dependent-package sequencing. The worker may not delegate.

## Scope and dependencies

Own only `pi-package-questionnaire/**`, ignored `handoffs/omp/pi-package-questionnaire.md`, and ignored `reports/omp-readiness/screenshots/pi-package-questionnaire/`. Do not edit Grill Me, shared helpers, root plans, lockfiles or live agent state. Preserve the public `questionnaire` tool, exported runtime, stable result format, skill policy, Pi entry and existing consumers. Add a narrow OMP entry or registration adaptation only where real host behavior requires it. Bump the package patch version and ship both host entries, guides and referenced resources. No new runtime dependency or storage migration.

Grill Me bundles version 0.1.1 and dynamically imports this package's `index.ts`. Its separate worker must update that dependency after this result is integrated. This worker must not modify the consumer. The existing runtime uses native `select` and `input`, not legacy custom widgets. Do not replace it with a private UI protocol.

## Behavior to preserve and verify

- Through the real installed OMP 19.2.1 tool, complete ordered single and multiple choices with stable option IDs, original option order, selection bounds and an Other answer. Independently compare the returned answers with the keys actually entered. A default highlight is not an answer until submitted.
- Pause for clarification after a previous answer and a partial multi-choice draft. Return the exact questionnaire ID and revision, persist the actual tool result on the active session branch, then resume from it without replacing the questions, prior answers or toggles. Exercise repeated clarification and stale revision refusal. An ID absent from the active branch must fail rather than rediscovering another branch or restarting.
- Native Escape and host deadline cancellation must settle the dialog, preserve the correct cancelled status and avoid fabricated answers. Noninteractive mode must return unavailable promptly. Concurrent tool calls must not interleave human dialogs or corrupt resume state; verify the host's scheduling metadata rather than assuming Pi's sequential field controls OMP.
- Keep the existing privacy boundary: answers are ordinary model-visible session results, never secret input. Do not redesign the skill's explain-then-resume policy or use real personal answers.
- Preserve actual Pi TUI and RPC behavior. Run a meaningful native Pi answer/clarification/resume case, in addition to existing deterministic tests. Test OMP's browser path through the integrated WebUI using native select/input dialogs and a synthetic loopback provider; this package advertises terminal and browser questionnaires. If a required host capability is absent, stop and report the exact boundary instead of claiming UI delivery from mocked callbacks.

## Evidence and checks

Use only synthetic choices and disposable allowlisted HOME/XDG/workspaces/agent directories. Keep all test, install, build, packaging, fixture host and headless rendering processes below `~/.local/bin/t3-build`. The delegated worker session itself stays outside the build slice. Use NVMe scratch, `PYTHONDONTWRITEBYTECODE=1`, and short `/mnt/SSD_NVME_4TB/t` scratch for WebUI sockets. Disable implicit local provider discovery. No credentials, live configuration/sessions/documents, external inference, foreground windows, CI, push or publication. Retain scratch when cleanup is unnecessary.

Run the existing tests and checks, adding focused regressions only for changed behavior. Inspect a real final-version archive outside the checkout with explicit declared dependencies. Verify the linked skill and all resources, complete body delivery and meaningful actual OMP operation from that archive. Preserve Pi discovery, guide links/fences/whitespace and dependency minimums. If tests are shipped, include their required fixtures; distinguish any deliberate source-only suite.

Capture and inspect genuine OMP PTY screenshots of selection, Other input, clarification/resume and cancellation, plus the actual browser interaction. Retain raw bytes, exact commands/cwd/environment/status, provider requests, tool results and persisted branch records, source/tree/archive/artifact hashes and failed attempts. A fabricated result card or model-compliance claim does not establish readiness.

Commit only package files. The ignored handoff must identify the task, base/result commits, changed files, every check and its outcome, failed attempts, omissions, evidence paths, dependency sequencing and integration steps. Stop if preserving the contract requires a new dependency, cross-package change, public interface redesign or weakened policy.
