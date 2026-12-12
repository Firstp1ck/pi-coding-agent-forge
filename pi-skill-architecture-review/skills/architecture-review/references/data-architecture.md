# Design state and recovery

Follow one record through creation, change, read and removal where applicable. Identify its stable identity, relationships, authoritative copy and permitted writers. Distinguish durable facts from derived views, caches and disposable work. State whose data each reader and writer may access and where that restriction is enforced.

For each important invariant, identify the enforcement point. Use storage guarantees for rules that must hold across concurrent writes. Keep contextual business decisions with their domain owner. Show which updates must commit together and which effects can happen later. If multiple stores or external systems are involved, explain what happens between commits.

## Worked example

Suppose a lab requires all rows of an import to be accepted together and a repeat submission must never duplicate readings. The instrument supplies a stable batch ID unique within a lab.

- The import operation checks access to the lab and validates the rows. The store enforces uniqueness of the lab and batch ID together. The batch and its readings commit in one transaction.
- If the response is lost after commit, a retry with identical content returns the recorded result. A concurrent attempt must respect the same uniqueness rule. Different content under the same ID is a conflict to surface, never a silent overwrite.
- Check a race between two submissions and interrupt a write before commit. Verify the resulting records and the caller's answer against the stated all-or-nothing rule.

If the instrument supplies no stable identity, resolve what counts as a duplicate before choosing a key. A file name alone may be reused.

## Evolution and recovery

When replicas can diverge, define acceptable staleness, the effect of an offline edit and who resolves conflicting updates or deletions. For valuable data, explain retention, backup and restore checks. For durable formats, identify supported readers, upgrade order, interrupted migrations and the point where rollback requires restoring or converting data.
