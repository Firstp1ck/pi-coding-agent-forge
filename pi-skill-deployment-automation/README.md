# Deployment Automation

Plan safer application updates with clear checks, failure handling, and a way back.

## Helpful when

- You are updating services or containers.
- A previous deployment failed or caused downtime.
- You want a repeatable release and rollback process.

## What to share with Pi

- The deployment files or current setup
- What is changing
- Health checks, downtime limits, and rollback needs

## Try asking

> Review this deployment update. Give me a safe step-by-step plan with health checks, stop conditions, and rollback instructions.

## What you’ll get

- A deployment plan in the right order
- Checks before and after each risky step
- A rollback command that uses the images you run now, prepared before the update

## Keep in mind

Deployments can affect real users and data. Pi should ask before making external or destructive changes. A rollback restores images, not data. Back up databases before an update that can change them.

## Install

```bash
pi install npm:@firstpick/pi-skill-deployment-automation
```

Restart Pi if the skill does not appear in your current session.

For OMP 19.2.1, link a local checkout:

```bash
omp plugin link /path/to/pi-skill-deployment-automation
```

Keep the checkout available. The user-level link works across projects. Ask OMP to review a Compose deployment and propose health checks and a rollback plan before making changes.

## Technical details

See [TECHNICAL.md](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-deployment-automation/TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.

## Related packages

[Backup Manager](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-backup-manager/README.md) · [Linux server audit](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-server-audit/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
