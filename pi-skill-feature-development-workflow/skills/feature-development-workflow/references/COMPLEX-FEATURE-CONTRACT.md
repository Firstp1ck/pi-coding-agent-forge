# Substantial-feature guidance

Use when dependencies, compatibility, migrations, or recovery risks need a written plan. This reference adds planning detail, not fixed worker, reviewer, or reporting quotas. Explicit user and repository requirements remain authoritative.

## Plan and ownership

Record the intended outcome, measurable acceptance checks, scope, important decisions, dependencies, and unresolved risks. Name one integration owner when work is delegated. Keep changing task state in one plan and link existing project decisions instead of copying them.

Prefer independently verifiable vertical slices. State blocking dependencies and start only ready work. A migration can use compatible transition phases; when intermediate states cannot pass independently, identify the atomic integration boundary.

For changed interfaces, record relevant data shapes, invariants, ordering, errors, ownership, compatibility, and failure behavior. For persisted changes, distinguish code rollback from restoring data after new writes.

## Integration and review

Inspect actual changes and their verification evidence. Run affected checks against the integrated result; isolated passing branches do not prove integration.

Use independent review where the consequences justify it, especially authorization, data integrity, migration, and recovery changes. Verify each finding and record whether it is accepted, rejected, deferred, or needs evidence. Revalidate accepted fixes.

## Completion

Check the delivered behavior against the agreed acceptance criteria. State checks not run, unresolved decisions, and residual risks. Follow repository conventions for plans and handoffs. A separate report is needed only when the user or repository requires one.
