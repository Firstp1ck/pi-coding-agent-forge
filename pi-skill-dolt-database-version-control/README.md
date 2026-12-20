# Dolt Database Version Control

Explore Git-like history, branches, and merging for database data with Dolt.

## Helpful when

- You want auditable database history.
- Teams need separate data branches for testing or review.
- You are considering Dolt and need to understand the trade-offs.

## What to share with Pi

- Your current database and data size
- How changes are made and reviewed
- Recovery, performance, and compatibility needs

## Try asking

> Evaluate Dolt for our staging workflow. Explain where it helps, where it may not fit, and propose a small safe trial.

## What you’ll get

- A fit assessment for your situation
- Benefits, limitations, and migration concerns
- A small proof-of-concept plan

## Keep in mind

Changing a database can put important data at risk. Backups and a tested migration plan are essential before real adoption.

## Install

```bash
pi install npm:@firstpick/pi-skill-dolt-database-version-control
```

Restart Pi if the skill does not appear in your current session.

For OMP 19.2.1, link a local checkout:

```bash
omp plugin link /path/to/pi-skill-dolt-database-version-control
```

Keep the checkout available. The user-level link works across projects. Start a fresh OMP session, then ask it to evaluate a Dolt staging workflow, as in the example above.

## Technical details

See [TECHNICAL.md](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-dolt-database-version-control/TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.

## Related packages

[Backup Manager](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-backup-manager/README.md) · [Deployment Automation](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-deployment-automation/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
