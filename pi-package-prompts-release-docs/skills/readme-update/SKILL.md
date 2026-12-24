---
name: readme-update
description: "Update README with meaningful branch changes while preserving structure and tone."
disable-model-invocation: true
license: MIT
---

Bring `README.md` in line with what the current branch changes for its readers.

1. Read the project's documentation rules, then the diff against the default branch on the remote (`git diff <remote>/<default>...HEAD`) and any uncommitted work the user means.
2. List what a README reader would notice: a new, changed or removed feature, command, option, default, requirement, install step or warning. An internal change needs no README edit. If nothing is left, say so and leave the file alone.
3. Search the whole README for statements the branch made wrong: examples, tables, option names, version numbers, links, screenshots. A stale sentence does more damage than a missing one.
4. Edit in place, in the existing section and tone. Add a section only for a topic that has no home. If the project keeps details in another document, put them there and link it. Leave unrelated text as it is.

Write what the reader can do and what happens, not what was changed: "Run `app export --json` to get the raw data", not "Added a JSON option to the export command". The README describes the current state. "Now" and "new" belong in release notes.

Verify each command, option, default and path you write against the code or `--help`. Keep warnings about data loss, cost and security visible. Check that links and anchors still resolve.

Reply with the changed sections and why, and anything you could not verify.
