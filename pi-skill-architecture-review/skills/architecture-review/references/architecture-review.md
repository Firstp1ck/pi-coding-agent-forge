# Review a design or implementation

## Scope and evidence

Identify the change, failure or verification problem the review should resolve. Inspect available callers, tests and decisions. State missing evidence when it limits the conclusion.

When reviewing an implementation without a named area, use recurring changes and files that change together to choose a bounded scope. Discount mechanical churn. If history is unavailable or inconclusive, follow a core user or data workflow. State the scope and why it matters. Look for the following problems.

- Understanding or changing one behavior requires following scattered logic across modules.
- Callers must repeat policy or know internal sequencing and error handling.
- An abstraction makes callers learn nearly as much as using its implementation directly.
- Tests cover individual pieces but miss how callers combine them.

Trace a concrete example before treating a pattern as a problem. Churn, file counts, and navigation difficulty alone do not justify a refactor.

For an unbuilt proposal, follow the specified workflows and example callers. Compare them with requirements and the simplest viable alternative. Mark gaps in the proposal and distinguish them from observed defects. Skip history, migration and implementation checks where there is no existing system.

## Review process

Scale the work to the question. Use the steps relevant to the decision and name omissions only when they limit the conclusion.

1. **Describe the interface callers rely on.** Include inputs, outputs, invariants, ordering, errors, side effects, configuration, and relevant performance constraints. Types alone are not the whole contract.
2. **Trace ownership and dependencies.** Locate state and decisions, caller knowledge, and dependency direction. Distinguish in-process computation, local infrastructure, owned remote systems, and third-party services. Explain what can be tested directly, what a substitute establishes, and what needs a real dependency or transport check. Classification alone does not justify merging modules or adding adapters.
3. **Evaluate what each abstraction hides.** A useful module hides complexity callers would otherwise need to understand or repeat. Imagine removing it. If complexity disappears, it may be forwarding without adding value. If policy or error handling spreads across callers, it is earning its place. Validation, resource ownership, or compatibility can justify a thin wrapper. Fewer methods alone do not establish a better design.
4. **Follow a representative change.** Name the modules it touches and what callers could stop knowing. For repeated changes, competing implementations or concerns about architectural drift, [check how the next change could bypass the rule](next-change.md). Where domain meaning affects the design, check a concrete scenario against an independent requirement, worked example, or established behavior. Code agreeing with its tests does not confirm domain correctness. Surface conflicting terms or missing expectations. Ask only questions that materially affect the recommendation. Keep related behavior and verification together without combining unrelated responsibilities.
5. **Check the test boundary.** Can callers and tests exercise important behavior through a stable contract? Look for tests tied to internal call sequences while orchestration remains unchecked. Keep useful internal algorithm and invariant tests. If recommending removal, explain which behavior each test protects and how that protection will remain. Compare substitutes with the real dependency's relevant semantics and name what remains unverified.
6. **Compare proportionate alternatives.** Include keeping the current design when one exists. For consequential decisions, compare a materially different design with caller examples, migration cost, and failure behavior. Useful contrasts include reducing caller knowledge, simplifying the common call, or moving ownership. Delegation is optional and follows the active environment's policy.

## Findings and verification

For each finding, name the affected interface, evidence, realistic change or failure scenario, consequence, and smallest justified remedy. Explain the benefit and cost concretely, such as one place to change retry policy. Separate defects, improvement proposals, and unverified risks. Keep defect consequence distinct from confidence in an improvement. Name evidence that could change the recommendation.

For proposals, use the relevant [architecture checks](architecture-validation.md). For an implemented design, inspect relevant tests and run permitted checks when useful. Package dependency listings do not describe source-module structure or prove the source has no cycles. Never claim a check ran from a suggested command alone.

Lead with the next action and its reason, including retaining the current design when appropriate. Include retained strengths and unresolved decisions with evidence-backed recommended answers. For an unscoped scan, rank candidates before detailed design. Develop a candidate when requested or needed to make the decision.

Use a structure map or before/after sketch when it clarifies a proposal. Label current structure and proposed changes, preserving relevant deployment, transaction, and authority boundaries. Diagrams supplement evidence and reasoning.
