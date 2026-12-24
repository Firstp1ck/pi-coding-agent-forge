---
name: memory-session-save
description: "Save a concise end-of-session agent memory note with outcomes and next steps."
argument-hint: "[summary/context]"
disable-model-invocation: true
license: MIT
---

Append a short note about this session to today's log, so that a later session can continue without this conversation. Text after the command says what to include or stress.

Resolve `<memory-root>` to the user's configured private memory directory (in Pi, `$PI_CODING_AGENT_DIR` or `~/.pi/agent/`; ask if unknown). Never access another agent's store by default.

Target: `<memory-root>/memory/YYYY-MM-DD.md` with the local date. Read the current local date and time from the host environment or OS (for example `date '+%F %H:%M'` on Linux/macOS, or `Get-Date -Format 'yyyy-MM-dd HH:mm'` in PowerShell), not from memory. Create the file if it is missing.

Append one block. Never rewrite earlier text in the file, because other sessions write to it too. Only a mistake in the block you just wrote may be corrected.

```markdown

## 22:14 — invoice-export: dates in the CSV

- Fixed: the export wrote dates in local time. Now UTC (`src/export.ts`, commit `3f2a91c`, not pushed).
- Decided: old files are not converted, because customers already imported them.
- Checked: export tests pass. Not run: import into the accounting tool.
- Open: ask the customer about files from before October.
```

- Three to six bullets. Name the project, and use full paths or names that make sense without this chat.
- Keep done, decided, checked, not run and open apart. A plan is not a result.
- Give the reason for a decision. It is the part nobody can find again in the code.
- Leave out secrets, private data, command output, and what the commit already explains. The log is context for later, not a place for rules or lasting preferences.

Read the block again after writing. Reply with the path, the saved bullets, any uncertainty or unverified items, and anything you left out on purpose. If writing failed, say so and give the block in the reply.
