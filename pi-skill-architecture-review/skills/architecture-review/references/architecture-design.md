# Design a new system

Work at the scale of the decision. A small utility may need only a workflow, a module boundary and a way to test it. For a substantial system, connect each consequential choice to a requirement, failure or likely change.

## Establish what drives the design

Start with the outcome, users, critical actions and what can wait. Reuse existing requirements and acceptance examples. Identify which constraints could rule out a design, such as offline use, platforms, deployment restrictions, data sensitivity, latency, concurrent writers, cost or who can operate the system.

Ask a specific question when the answer changes the design. For example, "Can two disconnected devices edit the same record?" changes the write and conflict model. If unanswered, explain which decisions depend on it and give conditional options. Continue with unaffected decisions. Do not require a full specification, guess a workload or treat a preference as a hard limit.

## Work through a concrete case

Choose a representative operation and a difficult case with an expected result from the brief or an independent example. If you supply the example, label it illustrative and identify what needs confirmation.

1. Trace the actor's request through authorization, business decisions, state changes and external effects to the visible result. Include only steps the operation needs.
2. Derive responsibilities from the rules that must hold. Give each decision an owner. Describe the contracts between owners with example inputs, results, errors and side effects. Show which dependencies are allowed and what callers can ignore.
3. Follow a credible interruption or conflicting action. Say what committed, what the user sees, who can recover and whether repeating the operation is safe. Include how an operator could diagnose a partial failure without exposing private data.
4. For persistent, shared or synchronized state, read [data architecture](data-architecture.md). For consequential structural or stack choices, use [architecture styles](architecture-styles.md) and [technology selection](technology-selection.md) as applicable. Revisit the boundaries if the chosen runtime cannot enforce them.

Keep domain responsibilities distinct from processes and deployment units. Show where the system runs, which resources it owns, and where data crosses a trust or network boundary. For an existing host, preserve its real contracts and identify any compatibility work.

## Decide what to build first

[Challenge the design](architecture-validation.md) against its hardest assumption and simplify it. State the recommended structure, what alternatives cost, and when to reconsider. Where it helps implementation, map responsibilities to modules and show a typical call or dependency rule.

For substantial projects propose a first vertical slice, a small user action that crosses the important boundaries and returns an observable result. Give it a success check and a failure check. Put any experiment that could overturn the design before expensive commitments. Order the remaining work by dependencies and risk. Stop at design unless implementation was requested.
