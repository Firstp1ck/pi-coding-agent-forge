# Development guide: Release AUR for Pi and OMP

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Arch guidance encoded

This workflow follows these ArchWiki rules/guidance:

- AUR write access requires an SSH key pair; the public key must be added to the AUR account profile and the private key configured for `aur.archlinux.org`.
- A dedicated AUR SSH key is preferred over reusing an existing key so it can be revoked independently.
- AUR uploads should be reviewed carefully before submission.
- New AUR package repositories are initialized by cloning `ssh://aur@aur.archlinux.org/<pkgbase>.git`.
- `.SRCINFO` must be regenerated when `PKGBUILD` metadata changes.
- When upstream `pkgver` is bumped, `pkgrel` resets to `1` and checksum arrays must match the new sources.
- At least `PKGBUILD` and `.SRCINFO` must be committed and pushed.
- AUR accepts pushes to `master`.
- Package testing should include `makepkg`, package content inspection, dependency review, and `namcap` sanity checks.
- Reproducibility can be checked with `makerepropkg`/`repro` when feasible.

## Preserved package internals

`/release-aur` streams workflow output through Pi extension widgets using Web UI-compatible text payloads. In Pi Web UI, the companion renderer shows a scrollable AUR release card with phase, compact/expanded line counts, elapsed time, and `Toggle output`/`Abort` actions.

`index.ts` keeps the Pi entry; `core.ts` owns the unchanged release, setup, configuration and log contracts. `omp.ts` adapts only command contexts and UI to OMP. `omp-ui.ts` implements its focused native picker. `native-lifetime.mjs` binds deferred answers to the operation and session that opened them. All native session boundaries abort that generation before cleanup. Native dialog factories and their answers both check the captured signal. Expired contexts cannot redraw widgets or emit status/notifications into a newer command. An AbortError from an aborted native generation records cancelled publish/create status, or silently stops SSH setup; unrelated exceptions keep their diagnostic crash records.

The native view owns its keyboard and paste input. Native pickers handle scrolling; no global terminal listener intercepts the editor. Closing output does not grant release authority or abort the subprocess. Only running output owns the reopen callback; saved log subscriptions cannot replace it. Each subscription owns its close callback, so stale unsubscriptions cannot close a newer view. Publication remains plan-first and uses the existing explicit Yes choice. Both phases install output controls. SSH setup, skill policy, shell workflow, template bytes, command names, options and saved formats are shared with Pi.

Native commands schedule their shared handler after dispatch releases the terminal input transaction. The scheduled callback checks its captured generation before executing. This permits redraws and the next confirmation during an explicit-target workflow. Native dialog presentation also checks ownership after the output view unmounts. Pi retains its existing detached command workflow.

Native subprocesses inherit the session PATH through `bash -c`; Pi retains `bash -lc`. Subprocess cancellation signals the detached process group with SIGINT, then SIGTERM at 1.5 seconds and SIGKILL at 3 seconds. Completion clears escalation timers and cancellation listeners. Spawn errors produce a failed result instead of an unhandled process error. Native shutdown separately tracks owned children even after lifecycle invalidation clears the active UI. Its awaited handler sends SIGTERM immediately, escalates to SIGKILL after 600 ms and requires child closure within 1,400 ms, inside OMP’s 2,000 ms handler cap. Pi retains the ordinary cancellation path.

## Local setup and verification

For Pi development, `pi install ./pi-extension-release-aur` installs a local checkout. OMP uses `omp plugin link /path/to/pi-extension-release-aur`. Keep the local `@firstpick/pi-utils` 0.3.3 graph private during verification; do not mutate an installed graph or claim a fresh registry install before that version is published.

`aur-release-workflow.sh`, `skills/release-aur/SKILL.md`, and all three `templates/pkgbuild/` resources are shipped unchanged alongside both entries and all three guides.

Run focused cancellation regressions with `node --experimental-strip-types --test tests/*.test.mjs`. The actual-host harness `tests/host-runtime.py` exercises setup, selection, plan failure/success, explicit publication refusal/fixture approval, bounded abort, output controls and saved logs. It copies the package and utilities into a disposable graph and creates synthetic PKGBUILD repositories. Its local workflow and operational executables are denial doubles: fixture publication records intent only. Never run these scenarios against a real AUR repository, credentials, package manager or release command.

Run the harness through the host build launcher, an allowlisted private environment and `unshare -Urn` with loopback enabled. Supply `--package`, `--utils`, `--host omp|pi` and a new `--out` directory. `--linked` verifies native plugin linking; `--baseline` runs the old Pi entry in OMP to demonstrate input leakage before the native port. Exact argv/cwd, full raw PTY, failures, independent repository bytes, saved logs, requests, cleanup and capture provenance remain in that output directory. Focused native cases use `--scenario reopen|shutdown-child|shutdown-idle|shutdown-dialog|cancel-ssh|cancel-create`. The shutdown child case checks the resistant child PID immediately after host exit, before harness cleanup. The full fixture rejects lifecycle crash logs; unit tests exercise the lifetime’s throwing dialog path for all five lifecycle boundaries and preserve unexpected-error diagnostics. Render its frames using the repository's pinned xterm.js 6.0.0 headless renderer.

Full native compilation depends on the upstream source dependency graph. Record the actual compiler output separately from runtime evidence. Linux fixture verification does not establish real Arch builds, AUR connectivity, credentials, publication, Windows behavior or model compliance.
