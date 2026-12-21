# Development guide: Backup Manager

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Additional implementation details

- Adds the `backup-manager` skill to Pi's skill library.
- Bundles `skills/backup-manager/SKILL.md` plus any supporting references, scripts, tests, fixtures, or assets used by the skill.

## OMP verification

In an isolated home and working directory, link this package with `omp plugin link /absolute/path/to/pi-skill-backup-manager`, then run `omp read skill://backup-manager`. Check that the delivered instructions include the levels of evidence and the restore test. This checks instruction delivery, not model compliance. Do not run the backup or restore examples as part of this check.
