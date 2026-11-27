# Development guide: Deployment Automation

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Additional implementation details

- Adds the `deployment-automation` skill to Pi's skill library.
- Guides agents to invoke the skill for Docker Compose deployments, container updates, stack health checks, rollbacks, compose-file changes, image upgrades, failed deploys, or service restart planning. Provides safe deployment and rollback workflows.
- Bundles `skills/deployment-automation/SKILL.md` plus any supporting references, scripts, tests, fixtures, or assets used by the skill.

## OMP delivery verification

In an isolated HOME and XDG configuration, link the checkout with `omp plugin link /path/to/pi-skill-deployment-automation`, then run `omp read skill://deployment-automation`. Check that deployment and rollback instructions appear in the output. This checks delivery, not agent compliance.
