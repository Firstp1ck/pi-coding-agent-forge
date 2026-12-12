# Technical reference: Architecture Review

Advanced user inputs, evidence, compatibility, and limitations.

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Install

```bash
pi install npm:@firstpick/pi-skill-architecture-review
```

## OMP local use

OMP 19.2.1 can link a local checkout with `omp plugin link /path/to/pi-skill-architecture-review`. The link is stored in your OMP user configuration and is available across projects. Keep the checkout at that path and start a fresh session to discover the skill. Use `omp read skill://architecture-review` to inspect the delivered instructions. The skill provides design and review guidance. Check the result against your requirements. Pi installation remains available as shown above.

## Designing a new system

Ask for an architecture when you have a goal and need to decide how to build it. A brief, acceptance examples or existing requirements are enough to start. No repository history or separate requirements skill is necessary. If you already have a proposal and want an assessment, ask for a review.

Include constraints that could rule out an option. If two people edit the same record offline, whose change wins when they reconnect? If that rule is undecided, the design can explain the alternatives and continue with decisions that don't depend on it.

The design follows an operation through the proposed components, including the result a user sees after a failure. It distinguishes where code runs from who owns a business rule or can write a record. For a new subsystem, share the surrounding product's contracts so the proposal can account for existing consumers.

You can ask for a comparison of architectures and the technologies they require. State which choices are fixed and which are preferences. For a substantial project, expect a first end-to-end feature with success and failure checks. Proposed workloads and checks still need validation on the target system.

## Review inputs and scope

Supply a design, implementation area, or concrete change that has become difficult. Relevant callers, tests, glossary entries, and existing decisions help establish the actual contract. For an existing codebase without a named area, the skill looks for recurring changes and files that change together, discounting mechanical churn. If history is unavailable or inconclusive, it follows a core user or data workflow and explains the chosen scope.

## Checking a design against the next change

Share a likely change and one outcome that must stay the same. For example, if a new shipping threshold applies only to new orders, give the charge a customer should still see on an older order. A hypothetical follow-up can help explore the design without committing you to a feature.

For a new app, the skill traces where that decision belongs and which callers can ignore the change. For existing code, it compares active paths and checks whether similar behavior has the same meaning. A shipping estimate and a settled invoice may need different rules.

Expect an example of a shortcut that could pass the obvious test, a way to catch it and a starting point for the next maintainer. Where a dependency restriction helps, the review explains which changes it should block, which it should allow and what it cannot detect. A proposed failure case still needs to be checked against your system. Routine local edits need no extra walkthrough.

## How recommendations are assessed

An interface includes ordering, invariants, failure behavior, configuration, and side effects as well as types. Recommendations explain which knowledge moves, what callers can stop knowing, and which real change becomes easier. Retaining the current design is a valid alternative.

A small wrapper can be worthwhile when it owns validation, resources, or compatibility. A large file is not automatically a poor module. Dependency and line counts are evidence to interpret, not universal pass/fail thresholds.

Where domain meaning affects a design, the review checks a concrete scenario against an independent requirement, worked example, or established behavior. Conflicting terminology and missing expectations remain visible rather than being resolved by assuming the code is correct.

## Choosing patterns and abstractions

You can ask which design pattern fits, how to shape traits, interfaces or components, where to draw an abstraction boundary or whether to use dependency injection or callbacks. It describes the problem first, presents two or three options with when to use or avoid each, recommends one, and states what change would make it worth revisiting. Its catalogue covers Rust (newtype, builder, typestate, trait objects versus generics, error handling), TypeScript/React (compound components, custom hooks, discriminated unions, state management), and Django/Python (service layer, custom managers, signals versus explicit calls), plus common anti-patterns.

Version 0.1.8 merged the retired Design Patterns skill (`@firstpick/pi-skill-design-patterns`) into this skill. Its old instruction to log pattern decisions to `MEMORY.md` and its "wait for three instances before extracting" rule were removed. Consider extraction when callers share the same contract and reason to change. Uninstall the old package after updating.

## Compatibility and verification limits

When relevant, the review covers supported consumers, mixed-version data access, migration recovery, cancellation, retries, concurrency, authorization and data isolation, and operational signals. Proposed checks are identified separately from checks actually executed. Substitutes are assessed against the real dependency's relevant behavior. A dependency listing alone cannot prove the source structure is acyclic.

The review scales to the question. It can run permitted checks that produce isolated build or test artifacts without changing tracked files, shared data, or external systems. Static skill validation and successful delivery do not establish that the guidance improves model behavior.

## Output and record ownership

The result leads with a recommendation. Ask for a component map, data model, sequence diagram, project layout or decision record when you need one. Findings explain evidence, consequences, benefits, costs, and uncertainty. Defect consequences are distinguished from confidence in proposed improvements without requiring a fixed rating scale. A before/after sketch is included when it clarifies a proposal. Detailed designs and diagrams are not required for every finding.

Design and review leave project files, glossaries, architecture decision records and notes unchanged by default. To save a result, specify the artifact you want. Saving a proposal does not approve it or authorize implementation. No companion skill, fixed agent, or document layout is required.
