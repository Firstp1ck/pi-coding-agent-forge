---
name: architecture-review
description: Review module boundaries, interface contracts, dependencies, and design trade-offs before implementation, during an architectural refactor, or when a codebase's structure makes changes or testing difficult. Also choose design patterns, traits/interfaces/components, abstraction boundaries, or dependency injection in Rust, TypeScript/React or Django. Ground recommendations in actual callers, change patterns, failure modes, and verification needs.
---

# Architecture review

Evaluate whether the design makes the project's real changes easier and safer. During a review-only task, leave project files, glossaries, ADRs, and notes unchanged. Permitted checks may produce isolated build or test artifacts, without changing tracked files, shared data, or external systems. Recommendations do not authorize implementation.

## Scope and evidence

Read project instructions, the relevant design or plan, existing decisions, domain terms, callers, and tests. Use repository terminology and documentation conventions. Identify the change, failure, or verification problem the review should resolve.

Without a named area, use recurring changes and files that change together to choose a bounded scope. Discount mechanical churn. If history is unavailable or inconclusive, follow a core user or data workflow. State the scope and why it matters. Investigate whether:

- Understanding or changing one behavior requires following scattered logic across modules.
- Callers must repeat policy or know internal sequencing and error handling.
- An abstraction makes callers learn nearly as much as using its implementation directly.
- Tests cover individual pieces but miss how callers combine them.

Trace a concrete example before treating a pattern as a problem. Churn, file counts, and navigation difficulty alone do not justify a refactor.

Distinguish observations, proposals, and assumptions. Respect an existing architecture decision record, or ADR, unless new evidence justifies revisiting it. Name any conflict and that evidence. State missing sources; do not invent requirements.

## Review process

Scale the work to the question. Use the steps relevant to the decision and name omissions only when they limit the conclusion.

1. **Describe the interface callers rely on.** Include inputs, outputs, invariants, ordering, errors, side effects, configuration, and relevant performance constraints. Types alone are not the whole contract.
2. **Trace ownership and dependencies.** Locate state and decisions, caller knowledge, and dependency direction. Distinguish in-process computation, local infrastructure, owned remote systems, and third-party services. Explain what can be tested directly, what a substitute establishes, and what needs a real dependency or transport check. Classification alone does not justify merging modules or adding adapters.
3. **Evaluate what each abstraction hides.** A useful module hides complexity callers would otherwise need to understand or repeat. Imagine removing it: if complexity disappears, it may be forwarding without adding value; if policy or error handling spreads across callers, it is earning its place. Validation, resource ownership, or compatibility can justify a thin wrapper. Fewer methods alone do not establish a better design.
4. **Follow a representative change.** Name the modules it touches and what callers could stop knowing. Where domain meaning affects the design, check a concrete scenario against an independent requirement, worked example, or established behavior. Code agreeing with its tests does not confirm domain correctness. Surface conflicting terms or missing expectations; ask only questions that materially affect the recommendation. Keep related behavior and verification together without combining unrelated responsibilities.
5. **Check the test boundary.** Can callers and tests exercise important behavior through a stable contract? Look for tests tied to internal call sequences while orchestration remains unchecked. Keep useful internal algorithm and invariant tests. If recommending removal, explain which behavior each test protects and how that protection will remain. Compare substitutes with the real dependency's relevant semantics and name what remains unverified.
6. **Compare proportionate alternatives.** Include keeping the current design. For consequential decisions, compare a materially different design with caller examples, migration cost, and failure behavior. Useful contrasts include reducing caller knowledge, simplifying the common call, or moving ownership. Delegation is optional and follows the active environment's policy.

## Long-term contract checks

Apply only the concerns the change actually touches:

- Compatibility with existing callers, external consumers, and supported data formats.
- Persisted-state migration, mixed-version operation, and rollback or forward-recovery limits.
- Ownership of resources, cancellation, timeouts, bounded retries, and partial failures.
- Concurrency, idempotency, and invariants during interrupted or repeated operations.
- Identity propagation, authorization, and tenant or data isolation across boundaries being moved.
- Operational signals that distinguish success, failure, and degraded operation.

Do not invent line-count, dependency-count, or inheritance quotas. Splitting, abstraction, messaging, and dependency injection each need a concrete benefit. One production implementation can justify an interface when it enforces ownership or isolates a volatile dependency; a second implementation is not a universal prerequisite.

## Choosing patterns and abstractions

For a request to choose a design pattern, design traits, interfaces, or components, set an abstraction boundary, or decide between dependency injection, callbacks, and direct calls:

1. Describe the problem, not the pattern you expect to fit.
2. Identify constraints such as performance, extensibility, team familiarity, and timeline.
3. Present two or three options with when to use each, when to avoid it, and the trade-offs. A plain function, struct, or module is a valid option.
4. Recommend one for this context with a clear justification.
5. Note when to revisit: "If X changes, reconsider Y."

Read [design patterns](references/design-patterns.md) for the Rust, TypeScript/React, and Django/Python catalogue, the anti-pattern table, and the selection guide. The review process above still applies: a pattern needs a concrete benefit for real callers and changes.

## Findings and verification

For each finding, name the affected interface, evidence, realistic change or failure scenario, consequence, and smallest justified remedy. Explain the benefit and cost concretely, such as one place to change retry policy. Separate defects, improvement proposals, and unverified risks. Keep defect consequence distinct from confidence in an improvement; name evidence that could change the recommendation.

For proposals, name the checks needed to validate them. For an implemented design, inspect relevant tests and run permitted checks when useful. Package dependency listings do not describe source-module structure or prove the source has no cycles. Never claim a check ran from a suggested command alone.

Lead with the next action and its reason, including retaining the current design when appropriate. Include retained strengths and unresolved decisions with evidence-backed recommended answers. For an unscoped scan, rank candidates before detailed design. Develop a candidate when requested or needed to make the decision.

Use a structure map or before/after sketch when it clarifies a proposal. Label current structure and proposed changes, preserving relevant deployment, transaction, and authority boundaries. Diagrams supplement evidence and reasoning.

Suggest an ADR for decisions that are hard to reverse, surprising without context, and reflect a real trade-off. Save reports or decisions only when requested or required by an authorized workflow, using repository conventions. Keep project architecture out of global agent memory. Require no additional skills, fixed agents, or document layout.
