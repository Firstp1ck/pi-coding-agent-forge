---
name: announce-branch
description: "Build a publish-ready branch announcement from changes since the default branch and save it under dev/ANNOUNCEMENTS."
disable-model-invocation: true
---

Write a short announcement of what this branch gives its users. Save it locally. Do not post it.

**Range.** Compare with the default branch on the remote: `git diff <remote>/<default>...HEAD`. `git symbolic-ref refs/remotes/origin/HEAD` names it. Uncommitted work is not included. Mention it in the reply if there is any. If the branch changes nothing that users notice, say so instead of filling the file.

**File.** Write `dev/ANNOUNCEMENTS/branch_announcement_content.md`, at most **800 characters** in total, in this format:

```markdown
## What's New

- Feature: ...
- Fix: ...
- Improvement: ...
```

- Keep the categories in the order Feature, Fix, Improvement, Chore, Refactor, with the most important change first in each. Leave out categories without content and merge commits that serve one result.
- Each bullet is a result in the words of someone who does not read code: `- Fix: Drafts survive a reload`, not `- Fix: Refactor draft store`.
- Skip formatting, lockfiles and internal work. Use `Chore:` or `Refactor:` only for something users notice, such as a new minimum version.
- A breaking change or required action always gets a place.
- Describe the final state of the branch. A commit that was reverted later is not in it. No "faster" without a measurement, and no release date or version the repository does not name.

Check with `wc -m < dev/ANNOUNCEMENTS/branch_announcement_content.md`. If it is too long, drop the least important bullet instead of cutting words out of every line.

Reply with the path and the character count.
