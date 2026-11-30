# Development guide: Upgrade Extensions

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Entries and ownership

The Pi manifest loads `index.ts`, preserving the original string-form `npm:` settings selection, explicit `all`, widget controls, Pi CLI preview and reload choice. The additive OMP manifest loads `omp.ts`. Required host peers are optional so either host can supply its own modules. The OMP selector imports `@firstpick/pi-utils/omp/tui-resource-selector`, first provided by utility 0.3.3.

`omp.ts` registers `/extensions-update` and uses native `ctx.ui.custom`, `ctx.ui.select` and `ctx.reload`. A single running-command guard prevents overlapping update commands. Native `session_switch`, `session_branch`, `session_tree`, `session_clear` and `session_shutdown` invalidate the active OMP operation. Interactive selection starts empty and requires Save, and noninteractive calls require explicit `all`.

`omp-update.mjs` owns subprocess bounds, result validation and read-only source filtering. It uses argument arrays without a shell. Each child has a 30-second default deadline, a shared 1 MiB output bound and POSIX process-group cleanup; upgrades allow 120 seconds. Raw bounded chunks are decoded after collection so split UTF-8 characters survive intact. A failure immediately destroys both pipes and refuses further buffering while bounded process cleanup settles. Windows direct-child termination is implemented but descendant cleanup there is unverified. stdout and stderr remain separate for JSON parsing. Errors name the operation and package where applicable. Killing an in-flight host installer cannot establish transactional rollback.

## OMP host contract

Verified against stock OMP 19.2.1 and matching upstream commit `b55cd1bb664d8ab46ddc77f2a34eb47555dbf1ac`:

- `omp plugin list --json` returns `{ npm: InstalledPlugin[], marketplace: [...] }`. npm rows include local links. Installed versions come from the enumerated package manifests.
- Host `getPluginsPackageJson()` from `@oh-my-pi/pi-utils` resolves the host-owned dependency metadata. The extension only reads it. A missing manifest means an empty dependency map, matching stock linked-only profiles; malformed or unreadable metadata still stops the check. Config-only entries, local protocols and bare archive filenames are excluded. Installed paths must be inspectable directories rather than symlinks, even when the dependency map retains an old registry range. Registry version ranges and dist-tags are accepted; git, URL and npm aliases are refused by name. Malformed list identities stop the check.
- `npm view <name> version --json` must return a version string. `Bun.semver.order(installed, latest)` excludes equal and newer installed versions. Partial lookup failures remain explicit.
- `omp plugin upgrade <name> --json` upgrades one npm package only when that name does not collide with an installed marketplace plugin. Stock OMP resolves marketplace names first, so collisions are excluded before lookup or selection. The result must name that package, return a valid `to` version and boolean `changed`. The host preserves enabled features and handles installation state. A bare `upgrade` updates marketplace plugins only and must never implement npm `all`.
- npm upgrade dry-run is unsupported by the native CLI. Never use it to infer versions or successful preview.

All selected candidates run sequentially by name. The reported installed result may differ from the previously queried latest version. Native CLI success is recorded as a completed operation even if the host reports `changed: false` because another process already updated it.

## Verification

Run checks through the host's `t3-build` launcher where installed, with a disposable HOME, XDG directories, agent directory, workspace, caches and NVMe TMPDIR. No real registry operations or installed-host writes are needed.

```bash
node --test tests/*.test.mjs
npm pack --dry-run --json
```

The tests use real child processes to assert exact argument bytes and cwd, missing executable diagnostics, malformed output, nonzero exits, timeout, cancellation and POSIX descendant termination. Host metadata fixtures assert accepted sources, named exclusions and unchanged bytes. These tests do not simulate the native selector.

`tests/verify-host.py` runs actual stock OMP or Pi in a private namespace and records PTY bytes, actions, environment, command status, fixture subprocess requests and before/after private package bytes. Its OMP list transport delegates to the real stock CLI against private plugin metadata. Its upgrade transport is synthetic and updates only private fixture manifests. This proves extension dispatch and selected arguments, not real registry installation. It requires the existing stock binaries and local dependency tree supplied as arguments, and can run against source or an extracted archive. Headless PNG rendering uses the repository's pinned xterm.js 6.0.0 renderer.

For archive verification, compare every packed member with source bytes, verify both manifest entries and all three guides, rerun source regressions against extracted code and exercise both hosts from that archive. Do not claim a fresh registry installation while local utility 0.3.3 is unpublished.

## Preserved Pi limitations

The baseline Pi entry interpolates settings-derived package strings into `bash -lc`, has no subprocess error listener or deadline, and assumes every `packages` value is a string. Its current/up-to-date detection trusts install preview text even when the preview exits nonzero. These are pre-existing weaknesses, not guarantees supplied by the OMP adapter. The OMP port leaves that behavior unchanged; tightening Pi parsing or execution requires a separate scoped change.
