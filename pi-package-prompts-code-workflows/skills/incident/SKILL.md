---
name: incident
description: "Triage an incident with impact, severity, mitigation, and investigation plan."
argument-hint: "[issue/context]"
disable-model-invocation: true
license: MIT
---

Help the user limit the damage first and find the cause second. Input is the text after the command, or the request in the invoking message. Use the project's runbook and severity levels if it has them.

Read-only checks are fine. Restarts, rollbacks, configuration changes, deletions and messages to others need the user's go-ahead. Propose the exact command, its effect and how to undo it.

- **Restore before you explain.** The best first action is usually reversible and works without knowing the cause: roll back, disable the feature, shift the traffic. Look first at what changed shortly before the start.
- **Keep evidence.** A restart or cleanup can destroy logs, memory state and queue contents. Name what to save first.
- **Data and security come first.** Ongoing data loss or an open intrusion outranks downtime. Stop the writes or the access.
- **Do not fill gaps.** Unknown start time, reach or cause is written as unknown, with the check that would answer it.

Answer in this order, short enough to read during an outage:

1. **Incident summary:** who is affected, how, since when, whether it continues, and the severity with its reason.
2. **Immediate actions:** in order, each marked proposed, approved or done, with its rollback.
3. **Timeline:** known events with time, time zone and source.
4. **Hypotheses:** confidence, evidence for and against, and the quickest check that separates them.
5. **Next checkpoints:** what to look at, when, and which result changes the plan.
