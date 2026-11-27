# Development guide: Acceptance Tester

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Additional implementation details

- Adds the `acceptance-tester` skill to Pi's skill library.
- Unavailable required evidence produces an incomplete, no-go assessment instead of a guessed pass.
- Bundles `skills/acceptance-tester/SKILL.md` plus any supporting references, scripts, tests, fixtures, or assets used by the skill.

## Portable guidance contract

The skill uses canonical project inputs and actual roles rather than fixed workspace paths or host agent names. Preserve read-only review boundaries, task authorization, current evidence, and existing user changes. Relative documentation links must resolve in the published archive. Static structure checks do not establish model compliance; evaluate realistic tasks when changing decision rules.

## OMP delivery verification

In an isolated home and workspace, link the package and inspect the actual delivered instructions:

```bash
omp plugin link /path/to/pi-skill-acceptance-tester
omp read skill://acceptance-tester
npm pack --dry-run /path/to/pi-skill-acceptance-tester
```

Check for the gate-setting section and incomplete/no-go guidance. This verifies delivery, not model compliance.
