---
name: pr-update
description: "Update an existing PR draft with the latest branch changes while preserving still-valid author text."
argument-hint: "[draft-path]"
disable-model-invocation: true
license: MIT
---

Bring the saved PR draft up to date with the branch's current final behavior. Preserve the author's structure and wording that is still true. Do not push or edit the hosted PR.

**Find the draft.** Use the path given with the command, otherwise `dev/PR/<branch>.md` under the repository root, with `/` in the branch name written as `%2F` (`dev/PR/feat%2Fexample.md`). Older drafts may be at `dev/PR/feat/example.md`. If both exist, ask which one is current. If there is none, stop and say so. Creating one is a new draft, not an update.

**Find what changed.** Compare the draft with the whole diff, `git diff <remote>/<base>...HEAD`, using the base of the existing PR or the default branch. Commits newer than the file show where to look, but only the final diff says what is true now.

**Update accurately.** Put each addition under the heading or paragraph where a reader looks for it. Describe the final behavior, not the history of commits.

When the draft states something that is no longer true:

- In a local unpublished draft, revise or remove the outdated statement so the PR description reflects the final code (and list what you replaced in your reply).
- If the user or a project policy explicitly asks to keep prior claims verbatim (for example on an already-published PR body), add the correction directly after the original line with the commit it applies to, or ask the user which style they want when instructions conflict.

For test results, never present an old run as evidence for new code: replace or label older results with their commit, and note clearly if checks were not re-run.

Keep the repository's template headings and any existing footer (such as an attribution or checklist footer) last. Use the `pr-writing` skill for wording if it is available.

Reply with what you added or revised, or that the draft is already current. In that case leave the file unchanged.
