# Technical reference: Architecture Review

Advanced user inputs, evidence, compatibility, and limitations.

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Install

```bash
pi install npm:@firstpick/pi-skill-architecture-review
```

## OMP local use

OMP 19.2.1 can link a local checkout with `omp plugin link /path/to/pi-skill-architecture-review`. The link is stored in your OMP user configuration and is available across projects. Keep the checkout at that path and start a fresh session to discover the skill. Use `omp read skill://architecture-review` to inspect the delivered instructions. The skill provides review guidance; delivery does not guarantee model compliance. Pi installation remains available as shown above.

## Review inputs and scope

Supply a design, implementation area, or concrete change that has become difficult. Relevant callers, tests, glossary entries, and existing decisions help establish the actual contract. Without a named area, the skill looks for recurring changes and files that change together, discounting mechanical churn. If history is unavailable or inconclusive, it follows a core user or data workflow and explains the chosen scope.

## How recommendations are assessed

An interface includes ordering, invariants, failure behavior, configuration, and side effects as well as types. Recommendations explain which knowledge moves, what callers can stop knowing, and which real change becomes easier. Retaining the current design is a valid alternative.

A small wrapper can be worthwhile when it owns validation, resources, or compatibility. A large file is not automatically a poor module. Dependency and line counts are evidence to interpret, not universal pass/fail thresholds.

Where domain meaning affects a design, the review checks a concrete scenario against an independent requirement, worked example, or established behavior. Conflicting terminology and missing expectations remain visible rather than being resolved by assuming the code is correct.

## Choosing patterns and abstractions

The skill also answers pattern and abstraction questions: which design pattern fits, how to shape traits, interfaces, or components, where to draw an abstraction boundary, and whether to use dependency injection or callbacks. It describes the problem first, presents two or three options with when to use or avoid each, recommends one, and states what change would make it worth revisiting. Its catalogue covers Rust (newtype, builder, typestate, trait objects versus generics, error handling), TypeScript/React (compound components, custom hooks, discriminated unions, state management), and Django/Python (service layer, custom managers, signals versus explicit calls), plus common anti-patterns.

Version 0.1.8 merged the retired Design Patterns skill (`@firstpick/pi-skill-design-patterns`) into this skill. Its old instruction to log pattern decisions to `MEMORY.md` and its "wait for three instances before extracting" rule were removed; extraction now follows whether callers share the same contract. Uninstall the old package after updating.

## Compatibility and verification limits

When relevant, the review covers supported consumers, mixed-version data access, migration recovery, cancellation, retries, concurrency, authorization and data isolation, and operational signals. Proposed checks are identified separately from checks actually executed. Substitutes are assessed against the real dependency's relevant behavior; a dependency listing alone cannot prove the source structure is acyclic.

The review scales to the question. It can run permitted checks that produce isolated build or test artifacts without changing tracked files, shared data, or external systems. Static skill validation and successful delivery do not establish that the guidance improves model behavior.

## Output and record ownership

The result leads with a recommended next action, which may be to keep the current design. Findings explain evidence, consequences, benefits, costs, and uncertainty. Defect consequences are distinguished from confidence in proposed improvements without requiring a fixed rating scale. A before/after sketch is included when it clarifies a proposal; detailed designs and diagrams are not required for every finding.

A review-only task leaves project files, glossaries, architecture decision records, and notes unchanged. Reports or decisions are saved only when the request or active authorized workflow calls for them, using your repository's record convention. No companion skill, fixed agent, or document layout is required.
