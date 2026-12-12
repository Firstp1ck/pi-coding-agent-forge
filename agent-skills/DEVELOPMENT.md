# Development guide: Firstpick Agent Skills

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Build and verify

Use a Git checkout of this monorepo, Node.js 22.20+, npm and Python 3.10+. From this directory on Linux, run the following commands.

```sh
npm ci --ignore-scripts
npm test
npm pack
```

The last command produces the archive used in the README. Packing requires the prepack script. Consumer installs can disable lifecycle scripts. Never install the checkout globally. The CLI dependency is pinned for tests only.

## Source ownership

The original packages own Pi and OMP discovery, tools and instructions. The companion package has no host manifest. Its read-only catalog command lists the shipped skills. Vercel's skills CLI owns project links and its lockfile. The package has no install hook and does not discover or edit user configuration.

`catalog.json` maps each source package directory to its selected names. The prepack build reads tracked resources from the checkout, skips tests and avoids duplicate vendor trees. It rebuilds the marked, ignored dist directory. Never store work there. Stage new source files before packing and inspect the archive. Rebuild and version this bundle when shipping changes to any selected input. There is no runtime dependency on the source packages.

Use existing skill instructions whenever possible. For a workflow tied to host tools, put the portable description on the first line of `adapters/<name>.md`, then the body after a blank line. The builder adds explicit invocation metadata. Local documentation skills share a file-search workflow. Writer references, scanner documentation and helper scripts ship inside each selected folder so copying one skill preserves its resources. The nested authoring guide is a reference. Keep it out of skill discovery.

## Compatibility checks

The test installs the real archive offline in a temporary project with a private home. It exercises filtered sync, dry run, a pre-existing skill, removal, copy mode, invocation policies, local references, CLI inspection and representative Node and Python helpers. It checks that every top-level skill is selected or explicitly excluded. The excluded names cover retired skills, duplicate aliases and editors requiring native safety tools. Native provider integrations, session controls, UI extensions and the shared runtime library have no standalone skill entry.

When adding a package, verify the helper paths after installation and keep credentials and writable state outside the installed tree. Preserve package and upstream licenses. The frontend-design skill uses Apache-2.0. Review manual workflow differences against the source extension. Installation tests cannot establish model compliance or host-specific approval enforcement.
