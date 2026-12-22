---
name: architecture-review
description: Design a new system or subsystem, review a proposed or existing design, or choose a pattern, interface or module boundary. Use when changes keep spreading across modules, code is hard to test, or a stack, data ownership or abstraction decision is open.
---

# Architecture design and review

Answer the decision the user has to make. Open with the recommendation and the one or two reasons that carry it. "Keep the current design" is a full answer when a change would cost more than it returns.

## Choose the task

| Task | Read first |
| --- | --- |
| Design a new system or subsystem, even in an empty directory | [Architecture design](references/architecture-design.md) |
| Review a proposal or codebase, investigate coupling, plan a structural refactor | [Architecture review](references/architecture-review.md) |
| Choose a pattern, trait, interface, component shape or kind of injection | Stay here; open [design patterns](references/design-patterns.md) for Rust, React or Django |

The first two link to further references. Open one of those only when its decision is open. For a small question, answer at that size and skip the references.

## Base it on evidence

- Read the code, requirements and decision records before you recommend. For a subsystem, trace the real contracts it has to fit.
- Say which statements you observed, which the user told you and which you assume. Never present a load figure, a future change, a caller or a proposed test as a fact. If you need an example, call it illustrative.
- Ask only what would change the design, such as "can two disconnected devices edit the same record?". Without an answer, say which part depends on it and continue with the rest.
- Follow an accepted decision record. If new evidence speaks against it, name both and propose reopening it.

## Test the recommendation

Walk one real operation through the design, then these where they apply:

- **It stops halfway.** What was saved, what does the user see, is a retry safe?
- **Two at once.** Which component or database constraint keeps the rule true?
- **The next change.** Which files change? Could someone add a second path that skips the rule? [How the next change could bypass it](references/next-change.md) shows how to check.
- **Old data and old callers.** Can both versions run during the rollout? From which point can you no longer go back?
- **Who may see or do this,** and where is that enforced?

Then try to simplify. Remove each new layer, queue, service or interface in your head. If no guarantee breaks and callers learn nothing new, leave it out.

## Patterns and abstractions

Start from the problem, not the pattern. A function, struct or module is the default, and anything more has to save a real caller something.

- One implementation can justify an interface when it isolates something volatile or enforces ownership. "We may need a second one" does not.
- Similar code belongs together only if it must always change together.
- Size, file count and nesting depth are not findings. A thin wrapper may hold validation, cleanup or compatibility; check before you remove it.
- Defaults for a new project: `thiserror` in Rust libraries, `anyhow` in Rust applications, Zustand or Jotai instead of Redux for global React state.
- For a dependency, prefer a plain argument. Use a callback when one behavior varies, an interface when several related operations vary together, and a container only if the framework already brings one.

## Write the answer

Give the recommendation, why it fits, what it costs, the strongest alternative and when that one would win, how to check the riskiest assumption, and the first step. Use a survey of options only when the user asked for one or when the constraints do not decide it.

Example for a focused question:

> **Pass a `now` function into `RetryPolicy`; do not add a `Clock` trait.**
> Only `RetryPolicy` reads the time, and its tests sleep for 3 seconds because of it (`retry.rs:52`, `retry_test.rs:18`). A function argument removes the sleep and touches one constructor and two callers.
> A `Clock` trait would win if several types had to share one controlled time, for example a scheduler that also sleeps. I found none.
> Check: the backoff tests pass with a fixed time and without `sleep`. I have not run anything.

Use a diagram, layout or decision record when it answers a question faster than text; see [architecture documentation](references/architecture-documentation.md). Mark what exists and what you propose.

Design and review leave project files unchanged. Save a decision record or start to implement only when the user asks.
