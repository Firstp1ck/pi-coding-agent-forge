# Development guide: Specification vs implementation checker

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package contents

- Adds the `spec-vs-impl-checker` skill through the manifest's `pi.skills` entry, which OMP 19.2.1 also discovers.
- The result separates what code inspection shows from what relevant checks actually verified.
- Ships `skills/spec-vs-impl-checker/SKILL.md`, all three guides, the manifest, and the license. There are no supporting scripts, references, fixtures, or package test suite.

## Portable guidance contract

The skill uses canonical project inputs and actual roles rather than fixed workspace paths or host agent names. Preserve read-only review boundaries, task authorization, current evidence, and existing user changes. Relative documentation links must resolve in the published archive. Static structure checks do not establish model compliance; evaluate realistic tasks when changing decision rules.

## Contributor verification

Run host, install, packaging, and headless capture commands through `~/.local/bin/t3-build` on hosts where it is installed. Use an allowlisted environment with disposable HOME, XDG directories, agent directories, and project workspaces on NVMe scratch. Disable implicit OMP providers in the private agent configuration. Do not copy live credentials, configuration, history, or sessions, and do not run inference for delivery checks.

From the repository root, use the final package version for both checks:

```bash
t3-build npm pack --dry-run --json --ignore-scripts ./pi-skill-spec-vs-impl-checker
t3-build npm pack --json --ignore-scripts --pack-destination /path/to/scratch ./pi-skill-spec-vs-impl-checker
git diff --check -- '*.md' ':(exclude)**/node_modules/**' ':(exclude)**/vendor/**'
```

In the isolated environment, link the source package with `omp plugin link /absolute/path/to/pi-skill-spec-vs-impl-checker`. Read `skill://spec-vs-impl-checker` from two separate project directories using fresh OMP processes and the same private user configuration. Compare the full returned skill body byte-for-byte with source. Independently assert the read-only opening, both evidence-state rows, the limits on calling a requirement verified, and the authorized report-storage boundary.

Extract the real archive into scratch. Confirm every member matches source bytes and that all six required files ship. Repeat both OMP reads with the extracted package in a new private HOME. Install source and archive separately with `pi install /absolute/package/path` under disposable Pi configurations. In each case, check Pi 1.6.0 RPC `get_commands` discovers `skill:spec-vs-impl-checker` without sending a prompt.

Check relative Markdown links, balanced fences, and whitespace in source and archive. Preserve baseline hashes for the skill and license. Capture meaningful actual OMP output through a PTY, retain raw bytes and exact command/environment/status records, then render and inspect PNGs with pinned xterm.js 6.0.0 and headless Chromium. Keep archive, source, tree, and artifact hashes with the evidence. These checks establish delivery and packaging, not requirements compliance or model behavior; no implementation or tracker change belongs in this verification.
