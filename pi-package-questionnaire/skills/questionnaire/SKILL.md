---
name: questionnaire
description: Collect related single-select and multi-select answers through the native questionnaire tool. Use when several bounded choices block the work, when the user asks for a menu or form, or when a result returns QUESTIONNAIRE_NEEDS_CLARIFICATION. Do not use for secrets, open questions, or one simple yes/no.
license: MIT
---

# Questionnaire

Settle the choices that change what you do next, in one dialog. Read the files first: a question you could have answered yourself costs the user more than it saves. If the `questionnaire` tool is not available, ask the same questions as one numbered list in normal text.

## Design the questions

- **Combine.** Put every related question into one `start` call.
- **Stable IDs.** Results return IDs, so use names such as `deploy_target`. They are unique per call, and option IDs are unique per question.
- **Concise text.** One clear sentence per prompt. Put the consequence of an option in its `description` when the label does not show it, and say which option you recommend.
- **Honest types.** `single` when exactly one answer is valid, `multi` when several are.
- **Realistic bounds.** A `multi` question defaults to `minSelections: 0`, so an empty answer counts. Set 1 when you need an answer. `single` questions reject both bounds.
- `allowOther` defaults to `true`. Set `false` when you cannot act on a custom answer.

Limits: 20 questions, 50 options each, IDs 128 characters, labels 200, prompts 2000, descriptions 500.

```json
{
  "action": "start",
  "questions": [
    {
      "id": "deploy_target",
      "label": "Target",
      "prompt": "Which environment should this release go to?",
      "type": "single",
      "options": [
        { "id": "staging", "label": "Staging", "description": "Recommended: no release window needed" },
        { "id": "production", "label": "Production", "description": "Requires an approved release window" }
      ],
      "allowOther": false
    },
    {
      "id": "checks",
      "label": "Pre-flight checks",
      "prompt": "Which checks must pass before the deploy?",
      "type": "multi",
      "options": [
        { "id": "unit", "label": "Unit tests" },
        { "id": "e2e", "label": "End-to-end tests" }
      ],
      "minSelections": 1
    }
  ]
}
```

## Act on the result

| Marker | What to do |
| --- | --- |
| `QUESTIONNAIRE_COMPLETED` | Use the answers and continue |
| `QUESTIONNAIRE_NEEDS_CLARIFICATION` | Explain, then resume in the same turn |
| `QUESTIONNAIRE_CANCELLED` | Stop and ask in normal text how to go on |
| `QUESTIONNAIRE_UNAVAILABLE` | Ask the same questions in normal text |

Never guess the answers the user did not give. A custom answer is in `other`: on a `single` question it replaces the selection, on a `multi` question it adds to it and counts as one choice.

## Clarification

The user paused at a question to ask you something. Earlier answers are stored.

1. Answer the user's request in normal assistant text.
2. Immediately call `questionnaire` again with `action: "resume"` and **only** the three fields below, with ID and revision from the latest result:

```json
{
  "action": "resume",
  "questionnaireId": "3f2a6f2c-1d47-4c2b-9a0e-1f7c9d1a55b1",
  "revision": 1,
  "clarificationResponse": "Production deploys need an approved release window; staging does not."
}
```

`clarificationResponse` is a summary of at most 1000 characters. Each new request returns a higher revision, and resuming works only on the same session branch.

- Never resend `questions` on resume. Never start a new questionnaire to recover: the earlier answers would be lost.
- Never infer, assume, or fabricate the pending answer. The user still has to choose.
- Do not end your turn after a clarification result without resuming.

## Privacy

Answers are visible to the model and persisted with the session. Do not copy them into logs, files or external systems unless the user asked for that. Never use `questionnaire` to collect passwords, API keys, tokens, or other secrets, including through Other.
