---
name: patch-md
description: Create, migrate, inspect, apply, verify or roll back a stored PATCH.md package that changes an installed app or library, with a manifest, plan hash, drift detection and receipts. Also to check stored patches after an app update. Not for ordinary source changes in a repository.
license: MIT
compatibility: Requires Node.js 18+ for `scripts/patch_md_extract.mjs` and `scripts/patchctl.mjs`. File permission bits (0600/0700) apply on POSIX; verify directory ACLs separately on Windows.
---

# Patch MD Skill

A local change to an installed app disappears or breaks with the next update. A patch package records what was changed and why, checks that the target is still the one it was written for, and can undo itself.

First ask whether the patch is needed. An upstream fix, a setting or a public extension API is better than editing installed `dist/` files, because nothing has to be reapplied.

## Package

```text
PATCH.md                 purpose, scope, changes, verification, rollback
patch.manifest.json      source of truth for targets, versions and risk
scripts/<handler>.mjs    status, plan, apply, verify, rollback
```

Start from `PATCH-TEMPLATE.md`. Read `TOOL-CALL-SPEC.md` before writing a manifest or handler: it has the required headings, a small manifest and the handler contract. The full schema is `patch-manifest-v2.schema.json`.

## App-specific package location

For an app-specific patch, the app's verified configuration/home directory is the canonical package location, normally `<app-config>/patches/<patch-id>/`.

- Resolve that directory from documented runtime settings, launch options, or verified environment overrides before using a default. Ask when the location cannot be established safely.
- Save the complete reconstructable package there: `PATCH.md`, manifest, lifecycle handlers, transformation profiles/assets, documentation, and the tests/fixtures it needs. A note that depends on a checkout or a temporary folder cannot be applied later.
- A repository may retain a development mirror. Keep runtime assets package-relative and verify the copied package independently.
- For example, for T3 Code, use its resolved home (`T3CODE_HOME`, otherwise the verified `~/.t3`), such as `~/.t3/patches/<patch-id>/`, outside live `userdata`. Storing a patch never authorizes editing app settings or runtime state.
- By default `patchctl.mjs` stores receipts, locks, and backups in `PATCH_MD_STATE_DIR` (or `PI_PATCH_STATE_DIR` / `$PI_AGENT_DIR/patch-state` if set; otherwise the OS user state directory `$XDG_STATE_HOME/patch-md` / `~/Library/Application Support/patch-md` / `%LOCALAPPDATA%\patch-md`, automatically preserving `~/.pi/agent/patch-state` if it already exists). Do not silently move existing patches, receipts, or backups. Preserve their explicit state directory for rollback, using `--state-dir`.
- Patch storage is not patch application. After an app update, run fresh read-only status/plan and get approval for that plan; never silently reapply.

## Lifecycle Commands

Paths are relative to this skill's directory:

```bash
node ./scripts/patch_md_extract.mjs --patch /path/to/PATCH.md --strict
node ./scripts/patchctl.mjs status-all --dir <app-config>/patches
node ./scripts/patchctl.mjs status --patch /path/to/PATCH.md
node ./scripts/patchctl.mjs plan --patch /path/to/PATCH.md
node ./scripts/patchctl.mjs apply --patch /path/to/PATCH.md --plan-hash <reviewed-hash>
node ./scripts/patchctl.mjs verify --patch /path/to/PATCH.md
node ./scripts/patchctl.mjs rollback --patch /path/to/PATCH.md --confirm
```

They print JSON and exit 1 when the result is not ok. All of them run the package's handler, `status` included, so read the handler of a package you did not write before the first command.

## Create or migrate

1. Find the files the app really loads, starting from its executable. Several copies of a package can be installed; patching every match changes the wrong ones.
2. Describe targets by logical name, supported version range and a fingerprint of the surrounding code, not by an absolute path or line number.
3. Classify each target as applicable, already applied (or fixed upstream), or unsupported. An unknown layout is unsupported, never a guess.
4. Make the change repeatable: a second apply writes nothing.
5. Test on a copy of the target: apply, second apply, rollback, and one unsupported version that must be refused.

Read a legacy document with `--no-strict` only to collect facts for the migration. Never apply from it.

## Apply

1. Run strict extraction, `status` and `plan`. Stop if a required target is unsupported or changed.
2. Show the user the targets, versions, change, risk and plan hash. A request to create, check or plan a patch is not approval to apply it.
3. Apply only with the exact fresh plan hash. If the hash changed, show the new plan. If your host exposes a dedicated approval-apply tool (such as `patch_apply_with_approval` in Pi or OMP), use it to ask the user and apply in one step.
4. Run `verify`, then a new `plan`, which should report no writes. Say whether the app must be restarted, and leave the restart to the user.

Checks that use the network, credentials or billing need their own approval.

## Roll back

`rollback --confirm` uses the receipt and refuses when a file no longer matches what was applied. That usually means the app was updated since. Do not force it: the backup belongs to the old version. Report the difference and make a new plan.

## Report

State the patch ID and version, the package location, the reviewed plan hash, what was only planned and what was applied, the changed files with their hashes before and after, the path of the receipt or, after a rollback, of its archive, the check results, and what is unsupported or untested. Never print credentials or user content from the patched app.
