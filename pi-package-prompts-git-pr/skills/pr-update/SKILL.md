---
name: pr-update
description: "Merge latest branch changes into existing PR draft without removing prior content."
disable-model-invocation: true
---

Bring the saved PR draft up to date by adding to it. Text the author already has stays, word for word and in order. Do not push or edit the hosted PR.

**Find the draft.** It is `dev/PR/<branch>.md` under the repository root, with `/` in the branch name written as `%2F` (`dev/PR/feat%2Fexample.md`). Older drafts may be at `dev/PR/feat/example.md`. If both exist, ask which one is current. If there is none, stop and say so. Creating one is a new draft, not an update.

**Find what is missing.** Compare the draft with the whole diff, `git diff <remote>/<base>...HEAD`, using the base of the existing PR or the default branch. Commits newer than the file show where to look, but only the final diff says what is true now.

**Add only that.** Put each addition under the heading or paragraph where a reader looks for it. Describe the final behavior, not the new commits.

When the draft says something that is no longer true, add the correction directly after it and name the commit it applies to:

> Search is limited to 100 matches per file.
>
> Update at `3f2a91c`: the limit is gone. Search returns every match.

Do the same for test results: the old result keeps its commit, the new one names the current head. Never present an old run as evidence for new code. If nobody ran the check again, write that.

Keep the template headings and leave the attribution footer last. Use the `pr-writing` skill for wording if it is available. Then compare old and new text: every original line must still be there.

Reply with what you added, or that the draft is already current. In that case leave the file unchanged.
