# Development guide: Test Plan Generator

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package resources

The `pi.skills` manifest entry discovers `skills/test-plan-generator/SKILL.md`. OMP 19.2.1 falls back to the Pi manifest when no `omp` object exists. Keep this entry unchanged; a separate OMP manifest is unnecessary for this instruction-only package.

The archive contains `package.json`, `LICENSE`, all three guides, and the skill file. There are no bundled references, executable helpers, fixtures, tests, or dependencies. The optional `testing.md` reference is owned by a separately discovered code-quality skill, not by this package.

## Portable guidance contract

The skill uses canonical project inputs and actual roles rather than fixed workspace paths or host agent names. Preserve read-only review boundaries, task authorization, current evidence, and existing user changes. Relative documentation links must resolve in the published archive. Static structure checks do not establish model compliance; evaluate realistic tasks when changing decision rules.

Preserve the distinction between planning, implementation, execution, adequacy, and measured coverage. Requirement mapping must not be presented as behavioral verification. This OMP documentation change preserves the complete skill and license bytes.

## Isolated compatibility verification

Run checks through the host's resource limiter before an allowlisted disposable environment. Use private HOME, XDG, agent directories and two project directories on NVMe scratch, with implicit providers disabled and no inherited credentials. Do not use live configuration, history, memory, inference, or real-project test execution.

For both source and the final extracted archive, link the package with the installed OMP 19.2.1 executable using `omp plugin link /absolute/package`. Verify that the link lives in user state and points to the retained package. From two distinct projects, use fresh `omp read skill://test-plan-generator` processes and compare the complete delivered body against the original skill bytes, including frontmatter. Independently assert the planning-versus-execution warning, independent expected outcomes, evidence states, and traceability guidance.

Use Pi 1.6.0 in separate disposable state to install each local package and check RPC `get_commands` discovery of `skill:test-plan-generator`. No model prompt is needed. No package test suite exists; do not describe discovery checks as an execution suite.

Run `npm pack --dry-run --json --ignore-scripts` and an actual `npm pack --json --ignore-scripts` against the final version outside the checkout. Check the six expected members, compare every member byte for byte with source, and verify Markdown whitespace, fences, and local links in both trees. Retain baseline instruction hashes, source/archive/artifact hashes, exact commands, environments, exit codes, and failures.

Capture genuine OMP PTY output and render it using pinned xterm.js 6.0.0 and headless Chromium. Inspect the screenshots while retaining full raw output. These checks establish instruction delivery only; they do not establish model compliance, generated plan quality, executed tests, or independent review.
