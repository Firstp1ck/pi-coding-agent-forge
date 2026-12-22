# Development guide: Shoo Auth

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Tests and packaging

From this package directory, on Linux with the build launcher installed:

```bash
t3-build npm test
t3-build npm pack --dry-run --json --ignore-scripts
```

The Python contract tests read the skill and reference relative to the test file. Both inputs and the tests ship in the archive, so run `npm test` again in an extracted archive outside the checkout. Compare every archive entry with source bytes and verify that README, TECHNICAL, DEVELOPMENT, license, skill, reference, and test are present. Preserve the skill, reference, and test hashes when making host documentation changes. When refreshing the snapshot, compare the live docs and update the date and package versions in both files.

## Host verification

Use disposable HOME, XDG directories, agent directories, and two empty project directories under NVMe scratch. Run all checks through `t3-build` with an environment allowlist, no credentials, and OMP implicit providers disabled. Never use live host sessions or run operational sign-in for a delivery check.

For both source and the extracted final archive:

1. Confirm OMP 19.2.1, link the absolute package directory, then run `omp read skill://shoo-auth` and `omp read skill://shoo-auth/references/shoo-docs-summary.md` from each project directory.
2. Compare the complete delivered bodies with their files. Independently assert the prohibition on authorizing from browser identity or unverified claims.
3. Confirm Pi 1.6.0, install the local directory in an isolated agent home, then query RPC `get_commands` in a fresh process and assert `skill:shoo-auth` discovery.
4. Capture actual OMP PTY bytes and replay them with pinned xterm.js 6.0.0 in headless Chromium. Retain exact arguments, environment, cwd, statuses, failed attempts, source and archive hashes, raw bytes, and PNG hashes. Inspect the rendered instructions.

OMP 19.2.1 discovers this package through its existing `pi.skills` fallback; no separate `omp` manifest is needed. User-level link scope must be checked across both projects. Delivery and discovery do not establish model compliance or validate Shoo itself.

## Bundled workflow

- Adds the `shoo-auth` skill to Pi and OMP skill libraries after explicit installation or linking.
- Guides agents through deterministic fit checks for Shoo versus other auth systems.
- Covers React (`@shoojs/react`), vanilla/framework-agnostic (`@shoojs/auth`), hosted `shoo.js`, Next.js callback routing, Convex custom JWT integration, session/revocation checks, and server-side `id_token` verification.
- Bundles `skills/shoo-auth/SKILL.md` and `skills/shoo-auth/references/shoo-docs-summary.md`.
