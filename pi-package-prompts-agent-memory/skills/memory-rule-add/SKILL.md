---
name: memory-rule-add
description: "Draft a scoped Pi memory rule note from a repeated preference or workflow"
argument-hint: "<rule/preference>"
disable-model-invocation: true
---

Turn a preference into a draft for a standing rule. The preference is the text after the command, or the request in the invoking message.

**A file named `rule-*.md` in `~/.pi/agent/memory/notes/` is active as soon as it exists**, in every later session. So show the draft in the reply and write the file only after the user approved this wording. Good evidence for a rule is not an approval.

## Check first

1. **Is it a rule?** It must hold for future sessions and different tasks. A fact about one project belongs in that project's documentation, a one-time wish nowhere.
2. **Does it exist already?** Read the global instructions of the agent in use (for example `~/.pi/agent/AGENTS.md` or `~/.claude/CLAUDE.md`), `~/.pi/agent/MEMORY.md` and all `rule-*` notes. If one covers it, propose a change to that text. If one contradicts it, show both and ask which one holds.
3. **Is it clean?** No secrets, names or private details.

## Write the draft

State when it applies, what to do, the exception, and the reason if it helps to decide a new case. Every session reads it, so keep it to a few lines. Do not make it broader than what the user said: "no emojis in commit messages" is not "no emojis".

```markdown
# Rule: commit message language

Write commit messages in English, also when the conversation is in German.
Exception: a repository whose history uses another language.
```

If existing notes limit rules to some tools with a comment such as `<!-- harnesses: pi, omp -->`, propose that scope when the rule names a tool that others lack.

Reply with `## Rule Draft`, the target path `~/.pi/agent/memory/notes/rule-<short-slug>.md`, `## Why It Belongs as a Rule` with one sentence of evidence, `## Duplicate / Privacy Check` with overlaps or conflicts you found, and `## Confidence` with a reason if it is below 95/100. Then ask for approval.

## After approval

Write the file, never over an existing one (the note tools only update and delete, they cannot create). Then add an entry in the same form as the others to `index.json` in that directory if it exists. Read the note again. If the setup copies rules into other agents' prompts, say that this step is still open.
