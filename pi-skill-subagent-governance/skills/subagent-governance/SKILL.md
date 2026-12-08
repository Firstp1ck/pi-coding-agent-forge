---
name: subagent-governance
description: Delegation admissibility rules for a parent orchestrator that is about to launch, replace, or accept delegated child runs. Use when writing a worker task, running concurrent writers, relaunching after a failed or partial delegated run, integrating child results, or dispositioning reviewer findings. Not for ordinary turns the parent can handle directly, and not for launch syntax, which the harness documents.
license: MIT
compatibility: Portable Agent Skills-style skill for a parent orchestrator. Needs no harness-specific tool; runtime mechanics stay with the harness's delegation documentation.
---

# Subagent Governance

Use this skill in the **parent orchestrator session** when you are about to launch children, replace a child that did not deliver, or accept delegated results. It is guidance, not a runtime guard: loading it does not install a package, enable an integration, change settings, or block a tool call.

## Scope and Boundary

- **This skill controls admissibility:** who may write, what a worker is told and must return, when a replacement is legal, and how a reviewer finding is dispositioned.
- **The harness's delegation documentation controls runtime mechanics:** tool schemas, launch and wait syntax, context modes, agent authoring, and error handling. In Pi, the installed `pi-subagents` skill remains canonical for those mechanics; this skill does not restate, replace, or override it.
- **Parent-only.** Do not inject or follow this skill inside a spawned child. A child does not own delegation, fanout, integration, or completion decisions, unless the parent explicitly assigned it bounded fanout; it then stays inside that assignment.
- Admissibility and runtime success are independent. No runtime capability, convenience command, or saved workflow makes a noncompliant shape admissible. Any runtime guard the harness provides remains separate and authoritative.
- The feature or project workflow in use owns feature scope, review quorum size, and completion gates; this skill owns whether the delegation shape reaching them is admissible.
- Linked references carry branch detail and never lower a rule stated here.

## When Delegation Is Worthwhile

Direct parent work is the default for routine requests: answers, single edits, small fixes, and status questions. Delegate only when it materially helps, for example:

- independent workstreams that can proceed without waiting on each other;
- work that needs a separate context, such as broad exploration that would flood the parent or a fresh-context review;
- parallel research on distinct questions.

Each child needs a distinct, necessary outcome. A single child is admissible when one bounded outcome is useful; sequential launches are fine when dependencies or shared ownership require them. Do not add duplicate or filler children to manufacture fanout. Launch an implementation worker only from an approved plan or bounded workstream contract. Dynamic fanout needs its expansion source, ownership rule, concurrency bound, and integration path stated before expansion. Use reviewers only after an inspectable target exists.

If the delegation capability is unavailable, do the work directly or report the exact missing capability. Never simulate delegation through shells, detached processes, or hand-managed session files.

## Writers and Isolation

- One active writer per working tree. Writers sharing a tree run sequentially, each after the parent has inspected its predecessor's state.
- Concurrent writers require clean, isolated working trees and non-overlapping ownership.
- A dirty repository must not use automatic isolated-tree fanout. Clean it only with user approval, or run sequentially in the shared tree.
- The integration owner keeps the canonical plan, decisions, integration, and completion claims. Workers must not edit the canonical plan, merge one another's branches, or spawn children unless assigned bounded fanout.
- Replacements and resumes keep the original workstream identity and never broaden scope.

## Worker Task and Handoff

A worker task states: identity and prerequisites; approved context and non-goals; the write boundary and forbidden or shared paths; deliverables; validation; a unique output path; and stop/escalation rules for unapproved product, scope, architecture, interface, security, migration, dependency, or ownership decisions.

A handoff reports: workstream and run identity and status; base and resulting revision; changed files and a summary; validation results and omissions; deviations, assumptions, and residual risks; and integration notes with its artifact path.

Read [references/WORKER-AND-REVIEW-CONTRACTS.md](references/WORKER-AND-REVIEW-CONTRACTS.md) before writing the task or judging the handoff.

## Integration

A completion claim is not evidence. Count work complete only after the integration owner inspects the actual changes, write boundary, validation evidence, and unresolved items. Treat edits outside the write set, silent interface changes, missing tests, or invented decisions as blockers to revert, reassign, or correct, instead of normalizing scope drift. Integrate in recorded order and run cross-workstream checks before review. Reviewers assess the integrated result, not isolated branches.

## Retry Safety

- Count successful qualifying outputs, not launch attempts or occupied slots.
- Treat a call-level failure as potentially partial. Never include a queued, running, paused, detached, or otherwise live child identity in a replacement payload, even when the original call reported failure. Replace only failed or unstarted slots, within the attempt budget.
- Never automatically replace a stopped or interrupted child, and never automatically replace a writer; inspect its actual state and obtain parent approval first.

Read [references/RETRY-AND-RECOVERY.md](references/RETRY-AND-RECOVERY.md) for failure classes, attempt budgets, and quorum exhaustion.

## Reviewer Findings

Reviewer output is advisory. Check each finding against the repository, the plan, the acceptance criteria, and test evidence, then record one disposition: `accepted`, `rejected`, `deferred`, or `needs verification`, with brief evidence. Confidence, severity, and reviewer agreement are signals, not proof. Give a fix pass only accepted findings. Never let a fix worker decide disposition, and never apply reviewer feedback automatically.

The same contracts reference covers the reviewer request and disagreement handling.

## Pi Adapter

- Read [references/PI-EXECUTION-ADAPTER.md](references/PI-EXECUTION-ADAPTER.md) for Pi discovery, isolation, retry helpers, escalation, and local model defaults. Those model choices are not part of the portable policy.
- Do not install this package or modify Pi settings without explicit user confirmation. An approved local installation may use `pi install <absolute-path-to-package>`.
