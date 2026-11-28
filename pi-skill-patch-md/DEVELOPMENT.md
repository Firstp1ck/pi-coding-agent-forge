# Development guide: PATCH.md

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Safety enforcement

The approval extension invokes `patchctl apply` with an argument vector rather than shell interpolation. `patchctl` recomputes the plan immediately before transactional mutation so a stale reviewed hash cannot authorize changed work.

`index.ts` retains the Pi entry. `omp.ts` registers the same implementation with `node` as the script executable. In compiled OMP 19.2.1, `process.execPath` is OMP itself, which treats `--patch` as an unknown host flag instead of running patchctl. The OMP manifest lists both extensions and skills because it replaces the Pi manifest rather than merging its fields. No runtime OMP import is needed; host API imports are type-only.

The tool accepts `patchPath` and the exact lowercase SHA-256 `planHash`. It refuses a missing UI before launching a process. It recomputes the plan, rejects blocked or stale results, returns a no-op for satisfied plans, and accepts only boolean `true` from the native confirmation. Apply receives that exact hash and recomputes it again. Both subprocesses use argv, the current workspace, a 120,000 ms timeout, and the tool AbortSignal. An already aborted signal is checked before each subprocess launch.

Pi uses `executionMode: "sequential"`; the OMP entry also supplies `concurrency: "exclusive"` because OMP does not read Pi's scheduling field. This serializes planning, confirmation, and application across tool calls. The confirmation receives the tool AbortSignal, and the callback checks it again after the dialog settles so an abort cannot be reported as a user decline.

Cancellation before application leaves targets untouched. Cancellation during a handler is subject to that handler's transactional and recovery contract; the tool does not invent a rollback receipt or report an interrupted operation as successful. Receipt inspection and offline verification precede a retry.

## Lifecycle format and migration

Schema v2 adds a machine-readable `patch.manifest.json`, deterministic plan hashes, runtime/package discovery, semantic fingerprints, fail-closed version handling, transactional application, offline verification, and receipt-based rollback. The runner hashes the fresh structured plan and its relevant patch inputs before mutation. Keep the lifecycle handler and its dependencies package-relative.

Legacy prose-only documents may be read with `patch_md_extract.mjs --no-strict` for migration, but cannot authorize apply. [TOOL-CALL-SPEC.md](skills/patch-md/TOOL-CALL-SPEC.md) documents parser and handler contracts; [the manifest schema](skills/patch-md/patch-manifest-v2.schema.json) and [template](skills/patch-md/PATCH-TEMPLATE.md) travel with the skill.

## Storage guidance contract

`skills/patch-md/SKILL.md` owns the model-invoked app-config storage rule. App-specific reconstruction packages have a canonical config/home location; a repository can keep a development mirror. The handler must remain package-relative so the copied artifact does not depend on repository or temporary captures. The trusted runner's explicit state directory remains authoritative for receipts and backups; this guidance does not change approval or relocation behavior.

`tests/storage-guidance.test.mjs` checks the complete-package, verified-home, outside-userdata, copied-package verification, and no-silent-migration/application requirements. No runtime configuration or parser schema changes are needed for this guidance update.

## Test

```bash
npm test
npm run check
```

The lifecycle suite uses disposable local target files and tests plan-bound apply, idempotency, symlinked CLI execution, offline verification, receipt rollback, drift rejection, and sensitive-output rejection. Approval tests verify stale/blocked refusal, true-only confirmation, denial, and no-op behavior. They do not establish host UI compatibility.

OMP readiness evidence uses actual OMP 19.2.1 with a disposable HOME, XDG directories, workspace and patch state. A scripted loopback provider requests only the fixture approval tool, with no model inference or live credentials. Native TUI Yes, No and Escape, print-mode refusal, stale/blocked/no-op plans, and changes during the dialog are checked against fixture file contents. The same package is discovered in Pi and its approval flow is exercised there. A real npm archive must include both entries, all skill resources, and these three guide layers. Run all tests, packaging and terminal rendering through the host's `t3-build` launcher where installed.

The host regression fixture must also request two approval calls in one assistant turn. After approving the first, the second must reject its stale reviewed hash before opening another dialog. With a fresh fixture and a host deadline while confirmation is open, the dialog must dismiss and the tool must settle without keyboard input, leaving the target unchanged. These checks require real OMP scheduling and dialog behavior; the library unit suite alone does not verify them.
