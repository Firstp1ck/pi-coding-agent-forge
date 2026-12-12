---
name: architecture-review
description: Design a new project's architecture from requirements or review a proposed design or existing codebase. Choose the structure, technology stack, data ownership and contracts for a system. Review module boundaries and dependencies when changes or testing are difficult. Check whether a design can survive repeated changes by coding agents. Choose design patterns, traits, interfaces, components or dependency injection in Rust, TypeScript/React or Django.
---

# Architecture design and review

Start with the decision the user needs. Use the project instructions, requirements, domain terms, plans and existing decisions available to you. Respect an architecture decision record (ADR) unless new evidence justifies revisiting it. Name the conflict and the evidence.

## Choose the task

- **Design a new system or subsystem.** When asked to create an architecture, read [architecture design](references/architecture-design.md). Work from the brief even in an empty directory. Derive a proposal from representative workflows, then challenge it before recommending what to build first.
- **Review a proposal or implementation.** When asked to assess a design, investigate coupling or plan an architectural refactor, read [architecture review](references/architecture-review.md). A design can be reviewed before any code exists. Keep a sound design when changing it would bring little benefit.
- **Choose a pattern or interface.** For a focused question use the pattern guidance below. Keep the answer at the requested level.

For a new subsystem in an existing product, trace the actual integration contracts first. Design the missing part around those constraints. Distinguish what exists from what you propose. When asked to review a plan, recommend changes within its scope.

Use existing requirements work when available. Keep standalone product comparisons and requirements interviews separate from architecture decisions. Ask only about gaps that materially affect the decision. Separate confirmed constraints, observations, assumptions, open questions and recommendations. Never present hypothetical callers, future changes, load estimates or proposed tests as observed evidence.

## Long-term contract checks

Check what matters to the proposed system or change.

- Compatibility with existing callers, external consumers, and supported data formats.
- Persisted-state migration, mixed-version operation, and rollback or forward-recovery limits.
- Ownership of resources, cancellation, timeouts, bounded retries, and partial failures.
- Concurrency, idempotency, and invariants during interrupted or repeated operations.
- Identity propagation, authorization, and tenant or data isolation across trust boundaries.
- Operational signals that distinguish success, failure, and degraded operation.

Do not invent line-count, dependency-count, or inheritance quotas. Splitting, abstraction, messaging, and dependency injection each need a concrete benefit. One production implementation can justify an interface when it enforces ownership or isolates a volatile dependency. A second implementation is not a universal prerequisite.

## Choosing patterns and abstractions

For focused choices such as dependency injection versus callbacks or direct calls, compare the options in context.

1. Describe the problem before choosing a pattern.
2. Identify constraints such as performance, extensibility, team familiarity, and timeline.
3. Present two or three options with when to use each, when to avoid it, and the trade-offs. A plain function, struct, or module is a valid option.
4. Recommend one for this context with a clear justification.
5. Name the change that would justify revisiting the choice.

Read [design patterns](references/design-patterns.md) for the Rust, TypeScript/React, and Django/Python catalogue, the anti-pattern table, and the selection guide. Show a concrete benefit for an actual caller or a worked example grounded in the requirements.

## Delivery and permissions

Lead with the recommendation and why it fits. Explain trade-offs, what could change the decision and how to verify it. Use [architecture documentation](references/architecture-documentation.md) when a diagram, project layout or decision record would clarify the result.

Design and review are read-only by default. Leave project files, glossaries, ADRs and notes unchanged. Save only the artifacts requested by the user or an authorized workflow. Implementation requires its own authorization. Follow project conventions and keep project architecture out of global agent memory. Permitted checks may produce isolated build or test artifacts without changing tracked files, shared data or external systems. Distinguish checks run from checks proposed.

No companion skill, fixed agents or document layout are required.
