---
name: incident
description: "Triage an incident with impact, severity, mitigation, and investigation plan."
argument-hint: "[issue/context]"
disable-model-invocation: true
---

The invocation input is the text the user supplied with this skill: the words after its command (such as `/<skill>` in Claude Code, `/skill:<skill>` in Pi, or `$<skill>` in Codex) or the request in the message that invoked it. It may be empty. Expected form: `[issue/context]`.

Run incident triage for this issue.

Issue/context: the invocation input

Process:
1. State impact and current severity.
2. Identify likely blast radius.
3. Gather highest-signal evidence first.
4. Propose immediate mitigation.
5. Propose root-cause investigation plan.

Return:
- Incident summary
- Timeline (known events)
- Hypotheses + confidence
- Immediate actions
- Next checkpoints
