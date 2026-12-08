# Development guide: Architecture Review

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Additional implementation details

- Adds the `architecture-review` skill to Pi's skill library.
- The review explains which knowledge callers must carry and which real changes the design makes easier.
- Bundles `skills/architecture-review/SKILL.md` plus any supporting references, scripts, tests, fixtures, or assets used by the skill.

## Portable guidance contract

The skill uses canonical project inputs and actual roles rather than fixed workspace paths or host agent names. Preserve read-only review boundaries, task authorization, current evidence, and existing user changes. Relative documentation links must resolve in the published archive. Static structure checks do not establish model compliance; evaluate realistic tasks when changing decision rules.

The 0.1.7 guidance was reviewed for wording and content by GPT Astra 6, Gemini 4 Neon and Claude Opus 5.5 in two council rounds. All supported the same proposed text. This is instruction review evidence, not a behavioral comparison. Preserve the distinction between defect consequence and proposal confidence, conditional dependency/test advice, useful internal tests, and justified single-implementation interfaces.

Before claiming improved behavior, compare old and new guidance on realistic scoped and unscoped reviews, a justified thin wrapper, useful internal algorithm tests, a substitute that differs from the real dependency, and conflicting domain expectations. Retaining a healthy design must remain a valid result. Do not replace these evaluations with tests that merely match instruction wording.

## Merged design-patterns catalogue (0.1.8)

`skills/architecture-review/references/design-patterns.md` holds the catalogue from `pi-skill-design-patterns` (kept in the repository as deprecated): the Rust, TypeScript/React, and Django/Python patterns, the anti-pattern table, and the selection guide including "when to revisit". `SKILL.md` links it from the "Choosing patterns and abstractions" section. Dropped on purpose: the `MEMORY.md` logging, the cross-references to the retired refactoring-advisor, the footer, and the "wait for 3 instances before extracting" fix in the anti-pattern table, which now defers to a shared contract and reason to change. That matches this skill's rule that a second implementation is not a universal prerequisite.

## Package verification

Check skill frontmatter with the active environment's skill validator, resolve local Markdown links, and run `git diff --check` and `npm pack --dry-run --json`. The package description must match the skill's discovery description. Verify that the packed file list includes the skill and all linked package documents. This package has no runtime dependencies.

## OMP delivery verification

Link the final package in an isolated OMP home and workspace, then run `omp read skill://architecture-review`. Check the delivered text for the read-only boundary and the requirement to trace ownership and dependencies. This checks delivery, not model compliance. Run `npm pack --dry-run` for the final package version and check Markdown links before release.
