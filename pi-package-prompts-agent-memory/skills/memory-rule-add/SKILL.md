---
name: memory-rule-add
description: "Draft a scoped agent memory rule note from a repeated preference or workflow."
argument-hint: "<rule/preference>"
disable-model-invocation: true
license: MIT
---

Turn a preference into a draft for a standing rule. The preference is the text after the command, or the request in the invoking message.

Resolve `<memory-root>` to the user's configured private memory directory (in Pi, `$PI_CODING_AGENT_DIR` or `~/.pi/agent/`; ask if unknown). Never access another agent's store or activate a rule automatically. Show the draft in the reply and write the file only after the user explicitly approves the wording. Good evidence for a rule is not an approval.

## Check first

1. **Is it a rule?** It must hold for future sessions and different tasks. A fact about one project belongs in that project's documentation, a one-time wish nowhere.
2. **Does it exist already?** Read the active host's global instructions (if present and readable), `<memory-root>/MEMORY.md` and existing `rule-*` notes under `<memory-root>/memory/notes/`. If one covers it, propose a change to that text. If one contradicts it, show both and ask which one holds.
3. **Is it clean?** No secrets, names or private details.

## Write the draft

State when it applies, what to do, the exception, and the reason if it helps to decide a new case. Keep it to a few lines. Do not make it broader than what the user said: "no emojis in commit messages" is not "no emojis".

```markdown
# Rule: commit message language

Write commit messages in English unless the repository's history uses another language.
```

If existing notes in that directory use a scope-marker comment for specific hosts, follow that existing convention when the rule names a host-specific tool.

Reply with `## Rule Draft`, the proposed target path `<memory-root>/memory/notes/rule-<short-slug>.md`, `## Why It Belongs as a Rule` with one sentence of evidence, and `## Duplicate / Privacy Check` with overlaps, conflicts, or gaps you found. Then ask for approval.

## After approval

Write the new file without overwriting an existing one. If the target directory already maintains an index file, update it in the same format. Read the note again. If the user's setup syncs or loads `rule-*.md` notes into other agents' prompts, note whether that sync/activation step still needs to be run (creating the file alone does not activate it on hosts without such a loader).
