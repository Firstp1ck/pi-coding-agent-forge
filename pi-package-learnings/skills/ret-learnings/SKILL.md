---
name: ret-learnings
description: "Retrieve LEARNINGS summary for repeated issue solving"
argument-hint: "[issue/context]"
disable-model-invocation: true
---

The invocation input is the text the user supplied with this skill: the words after its command (such as `/<skill>` in Claude Code, `/skill:<skill>` in Pi, or `$<skill>` in Codex) or the request in the message that invoked it. It may be empty. Expected form: `[issue/context]`.

Find earlier solutions for that issue in the local LEARNINGS archive. If the input is empty, use the problem this conversation is about. If there is none, ask for the symptom.

1. Search with the words of the symptom. Use the `learnings_search` tool when the host has it. Otherwise run `python3 ../learnings/scripts/learnings.py search WORDS` from this skill's directory. If neither exists, search `LEARNINGS-SUMMARY.md` in `$LEARNINGS_DIR` (set in `~/.pi/agent/learnings.env`) or `~/.pi/agent/LEARNINGS` for those words. Do not read that file as a whole.
2. Open the matching notes. The search result is only an index.
3. Compare each note with the current system: same component, comparable version, same evidence.

Answer with the notes that apply, their paths, the solution, and what you checked. Name close matches that do not apply, with the difference. Say plainly when nothing matches.

Retrieval is read-only. Do not rebuild the index for it. Apply a fix only if the user's request includes fixing the problem.
