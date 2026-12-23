---
name: memory-prune
description: "Review long-term agent memory for stale, duplicate, or low-signal entries."
argument-hint: "[section|topic]"
disable-model-invocation: true
license: MIT
---

Propose which entries in `<memory-root>/MEMORY.md` to remove, shorten or move. Do not edit it. The user decides on the patch first. The text after the command limits the review to a section or topic.

Resolve `<memory-root>` to the user's configured private memory directory (in Pi, `$PI_CODING_AGENT_DIR` or `~/.pi/agent/`; ask if unknown). Never access another agent's store by default.

An entry earns its place if it would change what an agent does in a future session. Candidates are:

- **Superseded:** a newer entry, rule or decision says otherwise. Name it.
- **Duplicate:** the global instructions or a `rule-*` note in `<memory-root>/memory/notes/` already say it. Keep the one that agents actually follow.
- **Transient:** versions, finished tasks, one-time problems, states of a machine.
- **Wrong place:** an instruction belongs in a rule note, project knowledge in the project, a solved problem in the troubleshooting notes. Propose the move, and do not remove the entry before the new place has it.

Old is not stale. A preference stays valid until something contradicts it. Before you call an entry outdated, check it: read the daily logs in `<memory-root>/memory/` and any `YYYY-MM/` archive folders, and look at the system when the entry is about it. A missing source is a reason to ask, not to delete. Blocks marked `AUTO-GENERATED` are no proof.

Reply with:

- One sentence: how many entries you reviewed and how many you would change.
- `## Keep`: the entries you would keep, a few words each, without private details.
- `## Prune Candidates` and `## Merge / Rewrite Candidates`: the entry shortened to what identifies it, the reason with its evidence, and any uncertainty. Leave uncertain items out of the patch and note what is missing.
- `## Proposed Patch`: a unified diff of the well-supported changes.
- `## Sources & Gaps`: files checked and anything you could not verify.

If you find a secret, name its line without the value and put it first.

If the user approves, apply exactly that patch, check that the file did not change in between, update `_Last updated: YYYY-MM-DD_` (if the file uses that marker) and read the result again.
