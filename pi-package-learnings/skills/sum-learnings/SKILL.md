---
name: sum-learnings
description: "Generate one consolidated LEARNINGS summary with references"
disable-model-invocation: true
license: MIT
---

Rebuild the index and summary of the local LEARNINGS archive. Resolve `$LEARNINGS_DIR` first (in Pi, `~/.pi/agent/learnings.env` or `~/.pi/agent/LEARNINGS`; ask if unknown).

1. Use the `learnings_sync` tool when the host has it. Otherwise, if the sibling script exists, run `python3 ../learnings/scripts/learnings.py refresh` (`py -3` on Windows) from this skill's directory; if it is missing, report that the refresh script is unavailable rather than guessing a private binary path.
2. Check that the run succeeded, that `LEARNINGS-SUMMARY.md` has a new `Generated:` time, and that its `Entries:` number equals the number of source notes. An old summary also exists after a failed run.
3. Report the summary's path, the number of entries, and any error.

This rewrites `manifest.json`, `INDEX.md` and `LEARNINGS-SUMMARY.md` and adds copies under `archive/`. It never changes the notes. The summary keeps a `Source:` reference for each entry so that readers can open the original.
