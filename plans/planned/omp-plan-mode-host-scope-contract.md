# Disposable OMP model-scope prerequisite

Plan Mode remains applicable and blocked on stock OMP 19.2.1. Its original package worker stopped before edits because the public model facade exposes registry availability rather than the native session selection scope. The parent owns this prerequisite, with no installed-host replacement authorized.

## Candidate API and ownership

Prepare a fresh disposable checkout of pinned OMP `b55cd1bb664d8ab46ddc77f2a34eb47555dbf1ac`. Preserve the reviewed CD build and original source checkout unchanged. This separate candidate contains only the model-scope change, with a readable patch and exact source/binary hashes.

Add a read-only `ctx.models.selectable(): Model[]` query. Preserve existing `list`, `current`, `resolve` and `family` behavior. The new query returns authenticated chat models admitted by the current session scope. An explicit scope matching no available models stays empty. It never broadens a configured scope after models disappear or providers become disabled. Return a fresh list so callers cannot mutate the session's stored scope.

The native model controller owns the selection. Expose its result through the session and the extension runner's context action. Bind the action to the live session in TUI, shared runtime initialization and ACP. Do not reconstruct policy in the extension or parse launch arguments. An unbound host action must report that the query is unavailable, without falling back to the full registry. Package adoption remains a separate step after this candidate passes verification and both requested reviewers.

Keep the change within model controls, the session facade, extension query/types/runner, the three context bindings and focused tests. No provider changes, credential lookup, persistence migration, picker redesign, dependency upgrade, installed executable change or global configuration edit.

## Verification

Use the existing stock blocker as the before case. Focused source checks must exercise unrestricted, selected settings, unmatched settings, explicit CLI/session scope, disabled providers, catalog removal and live scope/session rebinding. Check legacy query behavior and mutation isolation. Use real registry/settings/controller boundaries where policy is involved rather than repeating the selection calculation in mocks.

Build and typecheck the coding agent in private NVMe scratch. Native Rust need not rebuild when exact published 19.2.1 addons are reused and hashed. Run actual candidate extension queries and native model UI with two fixture models for settings and CLI scope. Preserve empty unmatched results and compare requests with independent expected model IDs. No inference or credential resolution is needed. Capture and inspect actual PTY screenshots and retain exact commands, environment, status, raw bytes, source/patch/binary/artifact hashes and failed attempts.

All build, install, tests, host and headless rendering run through `t3-build`, with allowlisted disposable HOME/XDG/agent/workspaces and canonical NVMe TMPDIR. Never modify the installed OMP executable or the already-reviewed CD candidate. Stop if implementing the accessor needs a model-policy change, broader ownership or an unsupported session boundary. Sol and Neon review this prerequisite as a separate unit, at most two rounds.

## Accepted scope-origin fix

The Sol round-one finding is fixed in a separate disposable copy under `/mnt/SSD_NVME_4TB/Build/tmp/model-scope-fix-kA7zTF/omp-src`; the original source candidate and binary remain frozen. The existing `scopedModelsFromSettings` option already carries CLI scope origin through startup and SDK. Forwarding that raw option to model controls preserves an explicitly empty scope while leaving the omitted SDK default unrestricted. Two new tests fail against the first candidate; all16 focused tests, formatting, typecheck, compilation, seven actual RPC cases and two terminal cases pass with the fix. Evidence and the readable full/delta patches are under `reports/omp-readiness/findings/plan-mode-host-scope-r1-fix/`. Both new PNGs were inspected.

The first post-fix test run hit a setup timeout; the unchanged suite passed on retry. The first terminal capture reached the correct query but failed while closing an unrelated native picker; its raw frames and failure record remain diagnostic. The exact candidate process was absent before a new capture omitted that picker, and both final cases exited zero. Native picker policy itself is unchanged. Sol round-two passed after independent before/after,16 focused tests,one rebinding test,seven compiled RPC cases and114 frozen hash checks. Neither the fix nor its screenshots establishes installed-host or package readiness.

## Neon round-one finding disposition

The manually recovered Antigravity Neon round-one report is complete. The parent accepts `NEON-R1-BUG-001`: a populated settings-origin startup scope remains stale after settings or provider catalog changes. Two new tests fail at the real AgentSession/settings/registry boundary, and three actual compiled RPC cases independently reproduce the missing dynamic provider while the native query returns it. Evidence is `reports/omp-readiness/findings/plan-mode-host-scope-neon-r1-fix/`. A fresh disposable copy preserves both earlier frozen candidates. The bounded fix retains the raw tri-state origin: settings scopes query live availability, explicit scopes remain authoritative even when empty, and omitted SDK origin retains its existing scope behavior. No model policy, picker, provider or persistence redesign is authorized.

The related criterion3 coverage note is accepted as part of this same regression fix. The runner-less custom-command binding observation is deferred: it is outside the declared command interface, unreachable through the supported createAgentSession boundary and fails visibly without widening access. It is a known limitation, with no extra fix or review round. Neon round two must verify only the accepted live-origin fix and its regressions; the existing Sol round-two slot is complete. No package adoption or installed-host replacement is authorized while the remaining gate is incomplete.

The new private fix is frozen at `/mnt/SSD_NVME_4TB/Build/tmp/model-scope-live-origin-l396mzir/omp-src`, binary SHA256 `c2e7456382c5131a6614037f5263598e939094e71d0065a273b3ea56dfa35957`. Only model controls and the real-boundary test change from the previous fixed candidate. Both before-tests fail for stale results;18final tests, formatting, typecheck, build, three dynamic-provider RPC cases, seven explicit/settings controls and two native TUI cases pass. Both PNGs were inspected. All114 prior artifacts, previous source/binary, installed executable and CD candidate remain unchanged. Exact patch/source/binary/artifact hashes, failed command/format attempts and limits are in the new verification record. The round-two contract is `omp-host-scope-and-portable10-fix-review-contract.md`.
