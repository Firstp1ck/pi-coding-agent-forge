# Development guide: Design Patterns

> Deprecated: the pattern catalogue moved to `pi-skill-architecture-review/skills/architecture-review/references/design-patterns.md`. The files stay in the repository for existing installs; do not add features here.

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Additional implementation details

- Adds the `design-patterns` skill to Pi's skill library.
- Guides agents to invoke the skill when choosing patterns, designing traits/interfaces/components, deciding abstraction boundaries, evaluating dependency injection/callbacks, or comparing implementation approaches in Rust, TypeScript/React, or Django/Python.
- Bundles `skills/design-patterns/SKILL.md` plus any supporting references, scripts, tests, fixtures, or assets used by the skill.

## Verify OMP delivery

In an isolated home and working directory, link the checkout with `omp plugin link /path/to/pi-skill-design-patterns`, then run `omp read skill://design-patterns`. Check that the output contains the skill instructions. This checks delivery, not model compliance.
