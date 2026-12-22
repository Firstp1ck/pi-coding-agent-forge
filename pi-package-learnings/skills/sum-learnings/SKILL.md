---
name: sum-learnings
description: "Generate one consolidated LEARNINGS summary with references"
disable-model-invocation: true
---

Rebuild the index and summary of the local LEARNINGS archive. It is in `$LEARNINGS_DIR` (set in `~/.pi/agent/learnings.env`), otherwise in `~/.pi/agent/LEARNINGS`.

1. Use the `learnings_sync` tool when the host has it. Otherwise run `python3 ../learnings/scripts/learnings.py refresh` from this skill's directory, or `~/.pi/agent/bin/learnings-summary` when that script is missing.
2. Check that the run succeeded, that `LEARNINGS-SUMMARY.md` has a new `Generated:` time, and that its `Entries:` number equals the number of source notes. An old summary also exists after a failed run.
3. Report the summary's path, the number of entries, and any error.

This rewrites `manifest.json`, `INDEX.md` and `LEARNINGS-SUMMARY.md` and adds copies under `archive/`. It never changes the notes. The summary keeps a `Source:` reference for each entry so that readers can open the original.
