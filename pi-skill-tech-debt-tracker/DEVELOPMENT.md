# Development guide: Tech Debt Tracker

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Additional implementation details

- Adds the `tech-debt-tracker` skill to Pi's skill library and OMP's linked skill catalog.
- Accepted trade-offs stay visible with reasons and revisit triggers, rather than becoming automatic cleanup work.
- Ships `skills/tech-debt-tracker/SKILL.md`, the three guides, the manifest, and the license. There are no bundled helpers, references, dependencies, or package test suite.

## Portable guidance contract

The skill uses canonical project inputs and actual roles rather than fixed workspace paths or host agent names. Preserve read-only review boundaries, task authorization, current evidence, and existing user changes. Relative documentation links must resolve in the published archive. Static structure checks do not establish model compliance; evaluate realistic tasks when changing decision rules.

OMP 19.2.1 falls back to the existing `pi.skills` manifest entry. No separate OMP entry or policy rewrite is needed. Preserve the complete skill and license bytes when changing host documentation.

## Contributor verification

Use the host build launcher with a private allowlisted environment for packaging and host checks. Isolate HOME, XDG directories, agent directories, and two project directories on disposable scratch storage. Disable implicit local providers and exclude inherited authentication variables. Do not use live agent state or make model requests.

1. Record the installed OMP and Pi versions, source revision, and initial skill/license hashes.
2. Link the source with `omp plugin link /absolute/path/to/pi-skill-tech-debt-tracker`. From both project directories, run fresh `omp read skill://tech-debt-tracker` processes. Compare the complete delivered skill bytes, including frontmatter, against source. Independently assert the report-only boundary, evidence requirement, observed-cost distinction, and effort uncertainty guidance.
3. Install the local source into isolated Pi 1.6.0 state. Confirm discovery of `skill:tech-debt-tracker` through RPC `get_commands` without sending a prompt.
4. Run `npm pack --dry-run --json --ignore-scripts` and `npm pack --json --ignore-scripts` from scratch outside the checkout. Inspect the final archive for all six shipped files and compare every member byte-for-byte with source. Repeat OMP delivery and Pi discovery against the unpacked archive with fresh private agent state.
5. Check relative Markdown links, balanced fences, whitespace, and protected hashes. Run the repository Markdown `git diff --check`. Capture real archived-package OMP PTY output, retain the full raw bytes and exact commands/environments/status, and inspect PNGs rendered with pinned xterm.js 6.0.0 and headless Chromium.

No baseline suite exists. These checks establish instruction delivery, discovery, packaging, and policy preservation. They do not establish model compliance, prioritization quality, or tracker integration. Do not edit a tracker or execute the operational debt review to verify this documentation port.
