---
name: issue-new
description: "Draft a clean GitHub issue from a user perspective with strict title/body structure."
argument-hint: "<problem-or-feature-request>"
disable-model-invocation: true
---

The invocation input is the text the user supplied with this skill: the words after its command (such as `/<skill>` in Claude Code, `/skill:<skill>` in Pi, or `$<skill>` in Codex) or the request in the message that invoked it. It may be empty. Expected form: `<problem-or-feature-request>`.

Create a GitHub issue for the request in the invocation input.

Requirements:
- Plain language, maintainer-friendly, no jargon-heavy phrasing
- No duplicated information
- Write as user-reported

Title format:
- `[Type]: [Title]`
- Type must be one of: `Feature | Bug | Improvement | Doc | Question`

Body format:
```markdown
### Short Summary
<max 2 sentences>

### Body
<only if needed; concrete details, list style preferred>
```

Quality bar:
- Repro/expectation should be obvious for bugs
- Value/goal should be obvious for features
- Keep concise
