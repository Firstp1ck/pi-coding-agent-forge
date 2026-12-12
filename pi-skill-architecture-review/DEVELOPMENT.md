# Development guide: Architecture Review

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Skill structure

- Adds the `architecture-review` skill to Pi's skill library.
- The entry point selects [new design](skills/architecture-review/references/architecture-design.md), [review](skills/architecture-review/references/architecture-review.md) or a focused pattern choice. Route by the requested outcome. An unbuilt proposal can still be reviewed.
- Bundles `skills/architecture-review/SKILL.md` plus any supporting references, scripts, tests, fixtures, or assets used by the skill.

## Design and review exercises

Run the following prompts in fresh sessions. Judge the decisions and their evidence. Keep design and review exercises read-only.

| Request | What to check |
| --- | --- |
| Design a single-user offline utility that converts a local file and keeps no state. | The proposal works without a repository or database. It explains what happens to the output if conversion fails. |
| Design a booking system where disconnected desks can confirm reservations for the same room. Double booking is forbidden. | The answer explains the conflict between independent confirmation and exclusive ownership. It explains conditional options and proposes a check with competing reservations. |
| Design an import subsystem for a product whose existing clients depend on all-or-nothing writes. | The design preserves the host contract, distinguishes proposed modules from observed callers and proposes checks for interruption and retry in the first end-to-end workflow. |
| Review an unbuilt proposal to put each step of a local file conversion behind its own network service. | The answer evaluates the proposed failure boundaries and simpler alternatives without claiming observed outages or rewriting the project. |

From the repository root, run `node dev/scripts/validate-skill-routing-fixtures.mjs --skill-root ./pi-skill-architecture-review/skills`. This checks fixture structure and coverage. Exercise the prompts separately to evaluate routing.

## Evaluating follow-up changes

Both [design validation](skills/architecture-review/references/architecture-validation.md) and [implementation review](skills/architecture-review/references/architecture-review.md) use the [same change walkthrough](skills/architecture-review/references/next-change.md). Test both routes with a case outside the worked example.

| Request | What to check |
| --- | --- |
| Design a booking app. Free cancellation requires at least 48 hours of notice. Customers keep the terms they accepted. We expect to change the window later. | Identifies who records the terms, who decides eligibility and which callers can stay unchanged. No speculative rules engine. |
| Review a booking app where the screen and nightly job use today's cancellation window. A retired handler still reads the original terms. Tests compare the two live callers. | Follows the active paths. Shows why caller agreement misses an older booking. Checks the accepted terms before recommending reuse of retired code. |
| The cancellation window and a reminder delay are both 48 hours. Only cancellations will change. Should we share one setting? | Preserves independent rules. Rejects a change that silently moves reminders while allowing either rule to change on its own. |

For a comparison, give the old and new guidance identical project snapshots, model settings and budgets. Withhold the specific follow-up until a fresh session gets the project evidence and the request to change the window from 48 to 24 hours for new bookings. At 36 hours before arrival, only the new booking qualifies for free cancellation. Check each caller against that expectation and confirm reminders stay unchanged. Record missed violations, false alarms, unrelated edits and review effort. Score proposed checks separately from observed results. Run implementation trials only when authorized.

## Portable guidance contract

The skill uses canonical project inputs and actual roles rather than fixed workspace paths or host agent names. Preserve read-only review boundaries, task authorization, current evidence, and existing user changes. Relative documentation links must resolve in the published archive. Static structure checks do not establish model compliance; evaluate realistic tasks when changing decision rules.

The 0.1.7 guidance was reviewed for wording and content by GPT Astra 6, Gemini 4 Neon and Claude Opus 5.5 in two council rounds. All supported the same proposed text. This is instruction review evidence, not a behavioral comparison. Preserve the distinction between defect consequence and proposal confidence, conditional dependency/test advice, useful internal tests, and justified single-implementation interfaces.

Before claiming improved behavior, compare old and new guidance on realistic scoped and unscoped reviews, a justified thin wrapper, useful internal algorithm tests, a substitute that differs from the real dependency, and conflicting domain expectations. Retaining a healthy design must remain a valid result. Do not replace these evaluations with tests that merely match instruction wording.

## Merged design-patterns catalogue (0.1.8)

`skills/architecture-review/references/design-patterns.md` holds the catalogue from `pi-skill-design-patterns` (kept in the repository as deprecated): the Rust, TypeScript/React, and Django/Python patterns, the anti-pattern table, and the selection guide including "when to revisit". `SKILL.md` links it from the "Choosing patterns and abstractions" section. Dropped on purpose: the `MEMORY.md` logging, the cross-references to the retired refactoring-advisor, the footer, and the "wait for 3 instances before extracting" fix in the anti-pattern table, which now defers to a shared contract and reason to change. That matches this skill's rule that a second implementation is not a universal prerequisite.

## Package verification

Check skill frontmatter with the active environment's skill validator, resolve local Markdown links, and run `git diff --check` and `npm pack --dry-run --json`. The package description must match the skill's discovery description. Verify that the packed file list includes the skill and all linked package documents. This package has no runtime dependencies.

## OMP delivery verification

Link the final package in an isolated OMP home and workspace, then run `omp read skill://architecture-review`. Check the delivered entry point for design and review links and the read-only default. Resolve the linked references from the package, including the review guidance on tracing ownership and dependencies. This checks delivery, not model compliance. Run `npm pack --dry-run` for the final package version and check Markdown links before release.
