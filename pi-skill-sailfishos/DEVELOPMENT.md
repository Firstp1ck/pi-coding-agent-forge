# Development guide: Sailfish OS skill

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package structure

`package.json` declares `@firstpick/pi-skill-sailfishos` and `pi.skills: ["./skills"]`. The portable entry point is `skills/sailfishos/SKILL.md`; Pi-only interaction belongs in its final adapter section. Topic references and two POSIX helper scripts are explicitly allowlisted for publication. Tests remain repository-only.

The package has no runtime or development npm dependencies, npm executable entry, automatic lifecycle hooks, or bundled personal memory. Reading the skill cannot activate repositories or grant privileges. The user approves real device operations separately.

## Helpers

- `skills/sailfishos/scripts/inspect.sh`: help/argument validation precedes inspection. The OS guard rejects non-Sailfish targets. Optional service/package commands only query; repository URL userinfo, query, and fragment text are redacted. Session-variable reporting is an explicit presence-only whitelist.
- `skills/sailfishos/scripts/package-available.sh`: validates every package argument before queries, forces the C locale, uses the inverted PackageKit source filter `~source`, distinguishes empty successful results from actual Installed/Available rows, and preserves query failures separately from missing packages.

Invoke either helper through `/bin/sh`; executable mode is not required. Neither helper installs, refreshes, removes, elevates, launches applications, or restarts services. Existing PackageKit activation from a read query is a possible observed side effect.

## Validation

Use Python 3.10+ and POSIX sh. Python tests use only the standard library and create isolated temporary fixtures under the configured temporary directory. Package/service mutations are not performed.

From this package directory:

```sh
npm test
npm pack --dry-run --json
npm pack --ignore-scripts
```

The source-only test suite checks publication metadata, portable headings/resources, documentation links/layers, evidence IDs, absence of personal state, input validation, cached lookup statuses, and inventory redaction/read-only invocations. Tests are deliberately omitted from the archive, so `npm test` is a checkout check, not an installed-package check. The two full inventory tests run only on Sailfish; help and invalid-argument checks run on other POSIX hosts. Run `/bin/sh -n` on both helper scripts as an additional syntax check.

Inspect a real packed tarball before release. It must contain all runtime references/scripts, package metadata, README, TECHNICAL, DEVELOPMENT, and LICENSE, but no tests, research logs, snapshots, bytecode, caches, credentials, or local helper history. Extract under an empty scratch directory and verify every resource link resolves. Do not change global Pi settings to verify packaging.

The repository-wide readiness checker can be scoped to this package:

```sh
bash ../dev/scripts/check-publish-readiness.sh --target pi-skill-sailfishos --skip-auth
```

That checker requires genuine Bash, not a BusyBox executable named bash. If genuine Bash is absent, run the focused npm checks directly and report the omission. Do not replace the device shell for the check.

## OMP and Pi verification

Preserve the portable instructions, six references and both helpers byte for byte when changing host setup documentation. OMP 19.2.1 uses the existing `pi.skills` entry without an additional manifest. In disposable HOME/XDG directories and two separate project directories, link the source package once at user level and run `omp read skill://sailfishos` from each project in fresh processes. Assert the complete instruction body, then read all six references and both helpers through the OMP-reported paths and compare their complete contents with source. Repeat against an extracted final-version archive in a separate disposable home. Do not infer delivery from a successful link alone.

Invoke both helpers through the reported symlink paths with `/bin/sh`. Check help and invalid arguments, and verify that inventory refuses this non-Sailfish host before any package or service query. For cached package resolution, put a synthetic `pkcon` first on a private PATH. Independently specify Installed, Available, empty-success and query-failure outputs, then assert helper status, output and exact query arguments. Never substitute a Sailfish identity for the host, query host packages or services, refresh repositories, or operate on a real phone for this verification.

Use Pi 1.6.0 with disposable settings to install the local package and check `skill:sailfishos` in the real RPC `get_commands` result. Check final dry-run and actual archives, guide/resource inclusion, source/archive byte equality, Markdown links, balanced fences and whitespace. Keep the tests source-only. On hosts with `t3-build`, run all checks, packaging, helpers and headless terminal capture under that launcher with an allowlisted environment and disposable agent state. Disable implicit providers; no credentials or inference are needed.

Capture actual OMP delivery through a PTY. Retain raw terminal bytes, exact commands and environment, exit statuses, source/archive hashes and headless xterm replay PNGs. Inspect the PNGs. These checks demonstrate delivery and selected fixture behavior, not model compliance or Sailfish hardware support.

## Release

Version 0.1.1 adds documented OMP setup and local compatibility verification. The instruction metadata remains 0.1.0 because the skill policy is unchanged. The package is still awaiting its first publication. Verify registry availability, npm scope access/authentication, package contents, test results, and a clean scoped Git diff first. A dry run is not publication and does not prove credentials or registry acceptance.

With explicit release authorization, publish from this directory:

```sh
npm publish --access public
```

Then verify the exact registry version and packed contents, and update the README's first-release status. Creating/pushing this package does not authorize publishing it. There is no automatic publication on install or Git push.

## Maintenance and provenance

The package derives from the owner's local Sailfish skill. Retain reusable vendor/upstream operational guidance, but remove personal observations, account helper state, private paths, incident logs, and local research artifacts. Do not redistribute a device snapshot as defaults. Keep direct-command devel-su guidance, supported-release safeguards, and privacy boundaries intact.

Changes to helper behavior need a regression test before implementation. Tests for authentication or package transactions must use controlled mocks; never put real passwords, keys, user inventories, or production data in fixtures. Check current vendor/upstream documentation before updating version-sensitive commands. Passing static checks does not prove model behavior, privileged execution, firmware recovery, SDK builds, or every hardware adaptation works.
