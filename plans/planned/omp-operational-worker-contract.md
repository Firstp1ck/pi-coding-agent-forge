# OMP operational package contracts

Assign one package below to one isolated implementation worker. Its ownership is that package only, plus its ignored `handoffs/omp/<package>.md` and `reports/omp-readiness/screenshots/<package>/`. No children, shared-plan edits or other-package writes. The parent integrates and owns Neon/Sol review. Read the current integration and compatibility contracts first.

Preserve the Pi entry and user behavior. Add narrow native OMP adapters where needed, patch-bump, ship the guide layers and required runtime resources, and use `pi-utils ^0.3.3` for touched consumers. OMP uses native rows/dialogs and its own package/session interfaces. `process.execPath` is the OMP executable, not Node.js; invoke required JavaScript helpers through a verified Node executable. Do not silently run Pi operations on OMP data.

## Reverse Last

Own `pi-extension-reverse-last/**`. Preserve the undo stack format, current-session ownership, successful-write/edit capture, count limits, selector cancellation and existing Pi behavior. Verify native OMP write/edit events and path fields before adapting them. A loader-only registration check does not prove capture or restoration.

The installed-host parent preflight under `reports/omp-readiness/baseline/native-edit-inspection-extended/` confirms the default native edit description is hashline and the compiled extension loader exposes `editInspect` from `@oh-my-pi/pi-natives`. Four non-mutating fixtures cover replace, hashline move/delete, patch rename and multi-file apply-patch. Its `paths` array omits move destinations; those are in `fileOps[].to` and need their own pre-edit snapshots. Do not reuse Pi's unconditional `event.input.path` assumption, implement another patch parser, or silently restrict OMP capture to path-shaped edit calls.

This preflight does not establish how an extension identifies the active session's edit variant, executes edits or orders capture against undo. Verify a supported current-mode or native target-inspection route in the installed host before implementation, including model-specific variants and magic mode. Source inspection shows result snapshots can be pruned, with a 32,768-character aggregate budget for multi-file results, so post-result `oldText` alone is not complete capture evidence. Exercise a batch exceeding that budget and preserve exact original bytes. If essential target capture cannot be established for a native variant, stop and report the exact gap rather than publishing partial undo support as full readiness.

Use a disposable workspace and state directory. Through actual OMP and Pi tools, independently verify new-file creation followed by deletion on undo, overwrite and edit followed by exact original-byte restoration, multiple captured operations, failed/no-op operations excluded, empty stack and invalid count. Exercise session restart/switch and branch behavior without applying another session's stack. Inspect stored state and file bytes independently of reported `steps`.

OMP undo mutations need appropriate exclusive scheduling and cancellation before writes. Verify a parallel write/edit plus undo turn cannot produce overlapping restoration or capture its own undo as a new operation. Preserve the existing undo contract; report pre-existing external-edit and partial-I/O limitations separately. Stop if safe native mutation ordering or essential capture cannot be established. Do not expand the port into a new backup format or unrelated recovery redesign.

Replace unsupported input handling with a native selector that retains explicit selection and cancel. Capture actual OMP selection and restored-result states from source and archive. Never restore or delete a real project file during verification.

## Upgrade Extensions

Own `pi-extension-upgrade-extensions/**`. Preserve Pi string-form `npm:` package selection and explicit `all` behavior. OMP must enumerate its own installed plugins and update them through a supported native interface or CLI; reading Pi settings and invoking `pi install` is not an OMP update. Stop and report if native package enumeration, installed-version comparison or selective update cannot be supported without rewriting host state.

Parent preflight on unchanged installed OMP19.2.1 is retained under `reports/omp-readiness/baseline/plugin-upgrade-interface-attempt2/` (seven commands, synthetic private metadata; no registry query or real upgrade). `omp plugin list --json` returns an object with separate `npm` and `marketplace` arrays, and its `npm` array also contains linked local packages. Do not classify every row as registry-upgradable. Use supported host-owned installation metadata to distinguish npm sources from local links, with named refusal for unsupported sources and no state rewrite.

For npm plugins the native operation is `omp plugin upgrade <package-name>`; an unqualified `omp plugin upgrade` updates marketplace plugins only. Explicit `all` must iterate the actual selected npm candidate names, not delegate to that bare command. `omp plugin update` is not a valid action. Native npm `upgrade --dry-run` refuses without mutation, so it cannot establish current/latest version equality or serve as a successful update preview. Compare the installed version from enumeration against the fixture-backed registry lookup and retain explicit selection before invoking the actual upgrade. The worker must prove selective update through the real extension command; this CLI preflight is not package acceptance.

Use private host directories and fixture npm/host executables that record exact argv/cwd and emit independently specified installed/latest versions and failure cases. No real registry mutation, live package change or global install is authorized. Run at least one actual OMP command flow against private fixture packages, distinguishing the fixture transport from a real registry-install claim. Avoid interpolating package strings into a shell command in a new OMP adapter.

Verify no candidates, current packages, scoped/versioned npm specs, excluded local links, unsupported entries, partial lookup failure, selective update, zero selections, Escape, explicit `all`, update failure and reload choice. Cancellation must not execute updates. New subprocess work must have bounded completion and cleanup; missing executable and malformed output must name the failed package and operation. Preserve Pi behavior and record baseline weaknesses separately.

Capture native OMP update selection and success/failure summary. Retain byte snapshots showing that no real host settings or packages were modified. Registry installation remains unverified unless separately authorized and actually exercised.

## Release npm

Own `pi-extension-release-npm/**`. Preserve release planning, exact selection and approval, dependency ordering, package-check aggregation, structured run records, resumable publication verification and abort behavior. No real upload, registry login, browser authentication, push, tag, hosted CI or user-repository mutation is authorized. Native OMP UI must retain the check/publish pickers and running output controls rather than suppressing them.

Use synthetic packages and private PATH npm/git/browser fixtures with independently specified pack/check/upload/verification responses. Real packaging of this extension stays outside the checkout. Generated package lifecycle scripts must be harmless fixture scripts in disposable copies. Verify selected packages only, check failures preventing upload, cancellation before publish, abort during an in-flight fixture subprocess, duplicate/resume handling and partial success. Inspect recorded argv and manifest/log bytes, not only formatted summaries.

Exercise the actual host command from source and extracted archive in OMP and Pi. A fixture upload may record intent but cannot be described as publication. The existing standalone CLI must keep its explicit authorization behavior. Do not open a foreground browser to test authentication; use a denial fixture and document that live browser approval is unverified. Stop before changing the release policy, public record format or shared dependency ownership.

## Release AUR

Own `pi-extension-release-aur/**`. Preserve setup, plan-before-publish, explicit release confirmation, target selection and clean-build/reproducibility options. Do not run actual package-manager, chroot, privileged build, AUR authentication or publication commands. Use private fixture executables and a disposable synthetic PKGBUILD repository.

Verify setup refusal/cancel, plan success/failure, publish approval/decline, exact selected target/options, bounded subprocess cancellation and saved log behavior through real OMP and Pi command dispatch. Inspect fixture argv/cwd and target/repository bytes. OMP uses native dialog and output controls with cancellation; stale confirmations must not execute an earlier plan. Keep existing Pi paths and safety checks. Stop for an unsupported essential host API or broader release-policy decision.

## Checks, evidence and handoff

Run existing package suites and meaningful regressions for changed behavior, source/archive Pi and OMP flows, dry-run and actual archive byte checks, complete resources and Markdown layer/link/fence/whitespace checks. Every build/test/install/pack/fixture-host/headless-render command goes through `~/.local/bin/t3-build` before an allowlisted private HOME/XDG/agent/workspace on NVMe. Set `PYTHONDONTWRITEBYTECODE=1`, disable implicit providers and keep the agent itself outside the build slice.

No live configuration, credentials, history, sessions, external inference, privileged commands, network side effects, foreground windows, global changes, push, publishing or CI. Preserve raw PTY, exact commands/environment/cwd/status, fixture requests/results, stored-byte assertions, source/tree/archive/artifact hashes and every failure. Retain a verified local archive copy. Capture meaningful actual OMP states, render pinned xterm.js 6.0.0 headlessly, inspect PNGs and show them. Return base/result, exact files, commands/statuses, omissions, limits and integration notes. Commit package paths only. Stop for required unsupported APIs, new storage/protocol formats, weakened approvals, new runtime dependencies or cross-package changes.
