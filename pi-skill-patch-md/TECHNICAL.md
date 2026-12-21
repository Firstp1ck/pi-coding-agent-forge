# Technical reference: PATCH.md

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

A Pi and OMP skill with a local runner for versioned patch lifecycle packages.

## Requirements and compatibility

Verified on Linux with Pi 1.6.0 and OMP 19.2.1. Other host versions and platforms have not been verified for native approval.

The lifecycle commands need Node.js. OMP's extension specifically invokes `node` from its inherited PATH; installing the compiled OMP executable alone does not provide that command. Make the intended Node.js installation available before starting OMP. A missing or incompatible Node executable fails the operation before approval or application. Pi retains its own JavaScript executable for this tool.

The package supplies both its skill and approval tool to either host. OMP can expose less-used tools through its eval interface, so the tool may appear there rather than as a direct model tool. Ask for `patch_apply_with_approval` by name. The native confirmation is still required.

## Lifecycle

```bash
PATCHCTL=skills/patch-md/scripts/patchctl.mjs
node "$PATCHCTL" status   --patch /path/to/PATCH.md
node "$PATCHCTL" status-all --dir <app-config>/patches
node "$PATCHCTL" plan     --patch /path/to/PATCH.md
node "$PATCHCTL" apply    --patch /path/to/PATCH.md --plan-hash <reviewed-hash>
node "$PATCHCTL" verify   --patch /path/to/PATCH.md
node "$PATCHCTL" rollback --patch /path/to/PATCH.md --confirm
```

The current lifecycle supports:

- complete patch packages;
- exact plan hashes for approval;
- runtime/package discovery;
- semantic fingerprints and fail-closed version handling;
- idempotent, transactional application;
- offline verification and receipt-based rollback.

Legacy prose-only documents can be inspected for migration, but cannot authorize apply. See the [contributor guide](DEVELOPMENT.md) for migration tools and package format contracts.

The commands accept `--state-dir /path/to/secure-state` to select the receipt and backup directory. Otherwise `PI_PATCH_STATE_DIR` takes precedence, then `PI_AGENT_DIR/patch-state`, then `~/.pi/agent/patch-state`. These defaults also apply in OMP. The package does not silently migrate Pi state to an OMP directory. Use the same state directory for planning, application, verification and rollback.

## Where app patches are saved

App-specific patch packages are saved under the app's verified configuration/home directory, normally a `patches/<patch-id>/` child. This keeps the files needed to inspect, reconstruct and reapply the patch separate from the app installation that updates replace. A repository may keep a development copy, but it is not the only saved artifact.

For T3 Code, the default is `~/.t3/patches/<patch-id>/`; a configured T3 home takes precedence. Patch files stay outside live `userdata`. Saving them does not change app settings or apply the patch.

Keep the complete package together, including its scripts, supporting files and tests. Existing receipts and backups must remain in their original state directory unless you explicitly arrange a migration. Use `--state-dir /path/to/secure-state` consistently if you choose a config-local state directory; creation alone does not move existing state.

After each app update, `status-all` shows every stored patch at once. It runs each package's own handler, so use it only on packages you trust. Then inspect status and a fresh plan before approving another apply. An incompatible version or layout is a blocker, not permission to force the patch.

## Native approval dialog

The package also registers the `patch_apply_with_approval` tool. After an agent reviews a fresh `patchctl plan`, it can call this tool with the `PATCH.md` path and exact plan hash.

The tool:

1. recomputes the plan and rejects stale or blocked hashes;
2. displays a native host confirmation dialog with the patch, targets, writes, risks, and exact hash;
3. refuses to apply without interactive confirmation.

Contributor-level argument handling and plan-recomputation safeguards are documented in `DEVELOPMENT.md`.

Selecting **Yes** applies only that exact reviewed plan. Selecting **No**, **Cancel**, closing the dialog, or running without an interactive UI changes nothing. The tool does not install packages or run live-provider verification.

Pi supports TUI and WebUI RPC confirmation. OMP 19.2.1 was verified in its native TUI. OMP print mode has no interactive UI and refuses the tool. OMP RPC/WebUI approval has not been verified. An already satisfied plan needs no dialog. A stale or blocked plan stops before approval, and changes made while the dialog is open also prevent application.

Each tool subprocess has a two-minute timeout and receives the host cancellation signal. Cancellation stops further work; inspect status and receipts before retrying an operation interrupted during application. A patch's own handler determines which writes and rollback steps it can recover. Cancellation cannot promise to undo a write that already committed.

OMP runs approval calls one at a time, so each call recomputes its plan after the preceding call finishes. A host cancellation or deadline dismisses a pending confirmation without applying the patch.

## Troubleshooting

- If OMP reports that `node` cannot be found, fix the PATH used to start OMP, then retry with a fresh plan.
- If the tool reports a changed hash, inspect a new plan instead of reusing the old approval.
- If a plan is blocked, resolve the version, discovery or file-state mismatch before trying again.
- If another lifecycle operation holds the state lock, wait for it to finish. Inspect an interrupted operation before removing any lock manually.

## Install

```bash
pi install npm:@firstpick/pi-skill-patch-md
```

For OMP, use `omp plugin install @firstpick/pi-skill-patch-md`. Restart the host after installation or an update.
