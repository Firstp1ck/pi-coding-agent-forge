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
