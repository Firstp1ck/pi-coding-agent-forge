# Technical reference: Pi Coding Agent Forge

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

## Installing packages

Install only the packages you need through Pi:

```bash
pi install npm:@firstpick/<package-name>
```

Each package README contains its exact install command and first-use instructions.

## Package types

- **Extensions** add commands, tools, interface elements, or automatic behavior.
- **Skills** give Pi a reusable workflow for a particular kind of task.
- **Packages** bundle larger features, prompts, themes, or related resources.

## Compatibility

Use a supported, patched Node.js runtime. The repository's `.node-version` selects Node.js 24.22.1. The root package accepts Node.js 22.23.4 or later in the 22.x line, 24.22.1 or later in the 24.x line, or 26.12.1 and later supported releases. Individual packages may require a newer major version.

These minimums include the fix for [CVE-2026-111497, also called Node2Shell](https://nodejs.org/en/blog/vulnerability/october-2026-security-releases), in Node.js's bundled Brotli decoder. Updating npm or JavaScript dependencies alone does not fix a vulnerable Node.js executable. Update the runtime wherever you run these packages, including containers and CI, then restart existing Node.js processes. An empty `npm audit` report does not establish that the runtime is patched. The version pin selects a runtime only in tools that read `.node-version`; the engine range normally produces an npm warning rather than preventing execution.

Package-specific runtime requirements, setup, configuration, security notes, and limitations are documented in each package's `TECHNICAL.md`.

## Pi Roam compatibility

[Pi Roam plugins](README.md#pi-roam-plugins) declare Pi Roam 1.x from 1.10.0 and are installed into a running Pi via `pi-roam plugin install`, not `pi install`. Some plugins depend on Coding or Transcript UI behavior that can change between Pi Roam versions. Read the package’s technical reference before upgrading if you rely on that behavior. Benchmark Guard also needs a separate Pi CLI profile on Linux.

## OMP compatibility

OMP support is added separately for each package. Read that package's README and technical reference before enabling it. The migration evidence targets Linux with OMP 19.2.1; it does not establish Windows, macOS or other host versions. A package loading successfully does not prove its tools, dialogs or saved sessions work.

Pi and OMP have separate package links and native configuration. Some packages deliberately keep shared Pi storage, such as notes, rule preferences or WebUI resource defaults. Check the package's storage section before changing those settings from either host. Use its dedicated path override when you need isolation. OMP 19.2.1 also interprets `PI_CODING_AGENT_DIR` as its full agent directory, so changing it can redirect OMP configuration, models and sessions as well as a package's shared files.

OMP reserves some command names used by Pi packages. Follow the package's OMP command list; several ports use a `firstpick-` prefix. The theme bundle also needs its [explicit OMP palette installation](pi-package-themes-bundle/TECHNICAL.md); linking the bundle does not install those palettes.

A port in this checkout can require a first-party dependency version that has not yet been published. Local checkout verification does not establish that the same version can be installed from npm. Package guides record dependency and host prerequisites, including behavior that still needs a host change. Do not treat private host-candidate results as support in an unchanged installed OMP.

## Releasing workspace packages

[Release npm for Pi](pi-extension-release-npm/TECHNICAL.md) documents package selection, exclusions, isolated preparation, terminal progress, JSON reports, and retries after partial failures. Pi asks before publication. The standalone `--publish` option authorizes uploads immediately.
