# Technical reference: Test Plan Generator

Advanced user inputs, evidence, compatibility, and limitations.

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Install

```bash
pi install npm:@firstpick/pi-skill-test-plan-generator
```

For OMP, use a retained local checkout or extract the published package archive into a stable directory, then link that directory:

```bash
omp plugin link /absolute/path/to/pi-skill-test-plan-generator
omp read skill://test-plan-generator
```

The first command creates a user-level link available from other projects. Keep the linked directory available. Start a fresh OMP session after linking or updating it. The second command displays the instructions without asking a model to generate or execute a test plan.

## Compatibility and privacy

Complete instruction delivery is verified on Linux with OMP 19.2.1. Pi 1.6.0 discovery is also verified. Other versions and platforms are unverified. This package supplies instructions, with no executable helpers, runtime dependencies, or package-specific configuration. It does not change either host's permissions or model settings.

Delivery checks do not establish model compliance, the quality of a generated plan, execution of tests, or measured coverage. The host decides which skills are enabled and how the model uses them. Only share code, logs, and test data that your chosen host and model provider are allowed to receive. A plan request does not authorize test edits, tool installation, test execution, or external tracker changes.

## Accepted input shapes

Use the requirements, issue, diff, bug report, or plan you already have. Architecture and test evidence are useful when available. The skill does not require a combined plan, a completion report, or a particular directory structure, and it preserves existing requirement identifiers.

## Priority and boundaries

Priority follows consequence, likelihood, exposure, and the cost of late detection. Concurrency, accessibility, security, and recovery are not inherently optional. Each proposed test names the observable outcome, an independent expected value, its boundary, and what that boundary misses.

Algorithm tests, dependency contract checks, and end-to-end tests serve different purposes. A scenario should appear at multiple layers only when each catches a distinct failure. Test doubles can provide controlled faults or timing, with relevant real-dependency behavior checked where substitutes could drift.

## Reading the plan's evidence

Planned cases do not establish implementation or execution. Existing cases can be unrun, inadequate, passed, failed, or blocked. Several gaps can coexist: a test that only checks a cancellation callback can be both inadequate for file cleanup and unrun on the target revision.

Requirement mapping, executed behavior checks, and measured code coverage are reported separately. A percentage needs its actual denominator; a test count is not a coverage calculation. The skill uses coverage targets only when you or the project established them.

## Optional test-writing guidance

When code-quality is available, its discovered testing reference offers additional examples. The planner remains usable without that package and does not assume a sibling source checkout. Planning alone does not authorize test edits, package installation, or external tracker writes.

## Troubleshooting

If OMP cannot find the skill, check that the linked directory still exists and start a fresh session. Run `omp read skill://test-plan-generator` from another project to check cross-project access. If you moved the directory, link its new absolute path. Check host skill enable controls if discovery is disabled.

If code-quality is unavailable, use this skill's built-in test design guidance. Its optional reference belongs to the separately discovered code-quality skill and is not bundled here. Treat missing execution evidence as a gap, even when a requirement has a proposed test mapped to it.
