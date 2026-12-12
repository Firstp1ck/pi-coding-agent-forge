# Technical reference: Feature Development Workflow

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

Portable Agent Skill package for new feature implementation work. It helps an agent plan substantial work and choose verification and review according to risk. Routine features use the normal project workflow.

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

Delegation is optional unless your request or repository requires it. Use the active host's supported tools, preserve isolated ownership, and state unavailable checks or reviews. The skill imposes no worker quota, provider-diversity requirement, capability waiver, or HTML report.

## Planning substantial work

Plans favor narrow, independently verifiable behaviors with explicit dependencies. Wide migrations can use compatible transition phases rather than forcing unsafe independent slices. Interface changes include relevant compatibility, failure, ownership, and data-recovery constraints. Planning detail follows the work's dependencies and risks.

## Verifying an existing rule

If your design identifies which component owns a rule and how a new caller could bypass it, share that decision. For example, a bulk edit might copy the permission logic for single edits. Both paths could pass today's tests and disagree after the policy changes. The agent checks where the new path gets its decision, reruns the relevant behavior checks and reports which guarantees rely on inspection alone.
