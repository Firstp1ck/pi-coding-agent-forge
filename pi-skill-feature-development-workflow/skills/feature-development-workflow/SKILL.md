---
name: feature-development-workflow
description: Plan and deliver substantial new capabilities that need coordination, compatibility decisions, migration planning, or risk-based review. Routine features and bug fixes use the normal project workflow.
license: MIT
---

# Feature development workflow

Use for substantial new capabilities. Implementation requires repository access and the tools needed for the requested changes and checks. Bug fixes, refactors, documentation, research, and routine features follow the normal project workflow unless the user requests this skill.

## Scope and decisions

Establish the intended behavior, acceptance checks, existing callers, and relevant project constraints. Resolve material product, security, compatibility, data, and deployment decisions before dependent implementation. Use existing decisions instead of asking again.

For work with significant dependencies, migrations, or recovery risks, read [the substantial-feature guidance](references/COMPLEX-FEATURE-CONTRACT.md). Keep the plan proportional to the work and follow the repository's planning convention.

## Implementation and verification

- Use one implementation agent by default. Delegate only when useful independent workstreams or an explicit workflow justify it, and the active runtime permits it.
- Preserve one writer per shared tree. Concurrent implementation uses isolated worktrees with explicit ownership and dependencies.
- Add independent review for consequential authorization, persisted-data, migration, or recovery changes. Follow explicit user and repository review requirements.
- Verify the integrated result with relevant project checks. Independently confirm review findings before applying fixes, then recheck the affected behavior.
- When the design assigns a rule to a component and identifies a shortcut that would bypass it, trace the changed callers to that component. Check for the shortcut, rerun the behavior that must stay unchanged and say which guarantees you verified only by inspection.
- Report the delivered behavior, actual verification, and remaining limitations. Save a separate report only when requested or required by the repository.

This skill imposes no minimum worker count, reviewer count, provider diversity, report format, or capability waiver. Explicit user and repository requirements still apply. If a required check or review is unavailable, state the missing evidence and do not claim it passed.

## Authorization

Implementation authorization covers the agreed change. It does not grant unrelated rewrites, installation, publication, deployment, destructive data changes, or other unapproved external effects. Preserve existing work and resolve material departures from the agreed scope before continuing.

Use the active runtime's tools and delegation rules. This skill does not install tools, configure providers, widen permissions, or enforce a runtime boundary.
