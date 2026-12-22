# Technical reference: Deployment Automation

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

A Pi skill for Docker Compose deployments, container updates, stack health checks, rollbacks, compose-file changes, image upgrades, failed deploys, or service restart planning. Provides safe deployment and rollback workflows.

## Install

```bash
pi install npm:@firstpick/pi-skill-deployment-automation
```

## OMP compatibility

OMP 19.2.1 can load the skill from a local checkout with `omp plugin link /path/to/pi-skill-deployment-automation`. The link is user-level and works across projects; keep the checkout available. Use `omp read skill://deployment-automation` to inspect the delivered instructions. Delivery does not guarantee that an agent follows them.

## Prepare a rollback yourself

Before an update, run this from the installed skill directory on the machine that runs Docker:

```bash
python3 scripts/compose_snapshot.py --project-directory /srv/app
python3 scripts/compose_snapshot.py -p project-name
```

It adds a local tag to the image of each service and prints the rollback command for this project. It does not change containers. The tags start with `compose-snapshot/`, and `docker image prune -a` can delete them, so do not run it before the update is confirmed. The override files are in `~/.local/state/compose-snapshots`, or in the folder you give with `--state-dir`.

Exit code 0 means that every service is covered, 1 means that the output contains warnings, and 2 means that there is nothing to save. Remove old snapshots with `docker rmi` and delete their override files when you no longer need them. Volumes, databases, Compose files and environment files are not part of a snapshot.

## Requirements and operational safety

The workflow needs Docker Engine with the Compose plugin, and Python 3 for the snapshot.

Planning and status checks can be read-only. Starting/stopping containers, changing Compose files, removing volumes, pruning images/system data, and applying a rollback are mutating actions that require approval. Capture the previous image tag/digest or retained Compose version before deployment; without that state, an executable rollback is not guaranteed.

## Example view

```text
User: Plan this Compose deployment and rollback. Check prerequisites and health probes, but do not restart services, pull images, or prune data.
Agent: Produces a read-only deployment plan with explicit approval gates and rollback prerequisites.
```
