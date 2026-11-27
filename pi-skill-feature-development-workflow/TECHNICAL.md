# Technical reference: Feature Development Workflow

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

Portable Agent Skill package for new feature implementation work. It helps an agent classify a requested feature as lightweight or complex, preserve blocking decision and completion gates, and use a proportionate workflow without treating model-invoked guidance as runtime enforcement.

## Install or enable

This package is not installed or enabled automatically. When installation is explicitly authorized, install the published package with:

```bash
pi install npm:@firstpick/pi-skill-feature-development-workflow
```

Creation, review, and packaging alone do not change runtime configuration. The skill has no npm runtime dependencies.

## OMP compatibility and first use

Instruction delivery is verified with OMP 19.2.1 on Linux. This package supplies portable guidance and a bundled complex-feature reference. It does not add tools, enforce workflow gates, choose models, or configure delegation.

After authorizing local installation, link the package with an absolute path:

```bash
omp plugin link /absolute/path/to/pi-skill-feature-development-workflow
omp read skill://feature-development-workflow
```

OMP stores the link at user level, so it is available across projects. Keep the checkout at the linked path; moving or deleting it breaks access. Start a fresh OMP session in your target project after linking or updating the checkout. Ask for an authorized new capability and provide its success criteria, constraints, and existing behavior to preserve.

The read command lets you inspect the delivered instructions without contacting a model. It does not demonstrate that a model follows them. If discovery fails, check the linked path and retry from a fresh session. If you moved the checkout, link its new absolute path.

## Delegation compatibility

In Pi's terminal UI, complex feature work needs an active subagent integration. When Pi runs inside T3 Code, T3 Code's own delegated agents can satisfy that requirement. A missing native Pi subagent tool alone does not require a workflow waiver or another implementation approval when T3 delegation is available.

The agent must still verify that the selected providers and models can run the required work. Worker outcomes, independent reviews, authorization and completion evidence remain unchanged. If the current environment cannot provide a mandatory outcome, the agent must stop at that step and request a scoped waiver or an approved alternative.

In OMP, apply the portable workflow and complex-feature contract through OMP's native `task` capability when it can provide the required isolated implementation and independent review outcomes. The skill's Pi adapter describes Pi and T3 mechanics; those commands are not OMP delegation instructions. Check available capabilities and authorization before each mandatory phase. Missing outcomes require the same stop and scoped-waiver process. Linking and reading this package does not verify delegation or live-provider execution.

## Planning substantial work

Plans favor narrow, independently verifiable behaviors with explicit dependencies. Wide migrations can use compatible transition phases rather than forcing unsafe independent slices. Interface changes include relevant compatibility, failure, ownership, and data-recovery constraints. These refinements preserve the existing worker, review, and reporting requirements.
