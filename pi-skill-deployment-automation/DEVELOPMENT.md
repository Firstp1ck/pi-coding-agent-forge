# Development guide: Deployment Automation

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Additional implementation details

- Adds the `deployment-automation` skill to Pi's skill library.
- Bundles `skills/deployment-automation/SKILL.md` plus any supporting references, scripts, tests, fixtures, or assets used by the skill.

## Snapshot script

`skills/deployment-automation/scripts/compose_snapshot.py` reads the labels that Compose sets on containers to find the project directory, Compose files and env files. The override is JSON, which Compose reads as YAML, with `pull_policy: never`. The rollback command names only services that were running, because `docker compose up --wait` exits with 1 when a named one-shot service finishes, even with code 0. This was observed with Compose 5.8.1.

The tests replace `docker` with a stub:

```bash
t3-build python3 -m unittest discover -s pi-skill-deployment-automation/tests -p '*_test.py'
```

## OMP delivery verification

In an isolated HOME and XDG configuration, link the checkout with `omp plugin link /path/to/pi-skill-deployment-automation`, then run `omp read skill://deployment-automation`. Check that deployment and rollback instructions appear in the output. This checks delivery, not agent compliance.
