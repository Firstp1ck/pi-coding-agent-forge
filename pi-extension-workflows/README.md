# Workflows for Pi

Run saved, repeatable Pi workflows without putting all workflow logic in one large prompt.

> Workflows is excluded from this stock OMP 19.2.1 readiness release at the user's request. The experimental OMP entry point remains in the source, but is not accepted for normal use. The Pi entry point and JSON child transport remain available.

## What you can do

- Runs reusable workflows stored as files.
- Shows progress, pauses, resumes, and retries.
- Supports safe worktree-based changes when a workflow needs them.
- Lets successful runs be saved as reusable workflows.

## Install

Install it through Pi:

```bash
pi install npm:@firstpick/pi-extension-workflows
```

Restart Pi if the package does not appear in your current session.

## How to use it

List the workflows available to you:

```text
/workflow list
```

Run one by name:

```text
/workflow run my-workflow
```

Control a run with:

- `/workflow status <run-id>` — check progress.
- `/workflow pause <run-id>` — pause it.
- `/workflow resume <run-id>` — continue it.
- `/workflow abort <run-id>` — stop it.
- `/workflow-setup` — review workflow settings.

Saving runs, retrying individual steps, importing workflows, and worktree handling are described in the technical reference.

## Before you start

- Workflow steps can read your project. Writing files, running shell commands and using the network stay off until you allow them in a workflow policy.
- Project workflows in `.pi/workflows/` run only in projects you trust. OMP treats every project as trusted, so in OMP only open projects whose `.pi/workflows/` and `.pi/workflow-policy.json` you trust.

## Technical details

See [TECHNICAL.md](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-workflows/TECHNICAL.md) for complete commands, configuration, compatibility, security, and troubleshooting information.

## Related packages

[Plan Executor](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-plan-executor/README.md) · [Code workflow skills](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-package-prompts-code-workflows/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
