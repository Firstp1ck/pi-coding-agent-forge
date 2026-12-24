---
name: announce-branch
description: "Build a publish-ready branch announcement from changes since the default branch and save it under dev/ANNOUNCEMENTS."
disable-model-invocation: true
license: MIT
---

Write a short announcement of what this branch gives its users. Save it locally. Do not post it.

**Range.** Compare with the default branch on the remote: `git diff <remote>/<default>...HEAD`. `git symbolic-ref refs/remotes/<remote>/HEAD` (typically `origin`) names the default branch when set; otherwise check `git remote show <remote>` or `main`/`master`. Uncommitted work is not included. Mention it in the reply if there is any. If the branch changes nothing that users notice, say so instead of filling the file.

**File.** Write `dev/ANNOUNCEMENTS/branch_announcement_content.md` when `dev/ANNOUNCEMENTS/` already exists, is git-ignored, or the user requested a file; otherwise return the announcement in chat (or suggest adding `dev/ANNOUNCEMENTS/` to `.gitignore` or `.git/info/exclude`). Default cap is **800 characters** in total unless the project or user specifies another limit, in this format:

```markdown
## What's New

- Breaking: ...
- Feature: ...
- Fix: ...
- Improvement: ...
```

- Keep categories in order: `Breaking`, `Feature`, `Fix`, `Improvement`, `Chore`, `Refactor`, with the most important change first in each. Leave out categories without content and merge commits that serve one result.
- Each bullet is a result in the words of someone who does not read code: `- Fix: Drafts survive a reload`, not `- Fix: Refactor draft store`.
- Skip formatting, lockfiles and internal work. Use `Chore:` or `Refactor:` only for something users notice, such as a new minimum version.
- A breaking change or required action always gets a place (`- Breaking: ...`), before smaller features.
- Describe the final state of the branch. A commit that was reverted later is not in it. No "faster" without a measurement, and no release date or version the repository does not name.

Check the character count (directly, or `wc -m < dev/ANNOUNCEMENTS/branch_announcement_content.md` on POSIX / `(Get-Content -Raw ...).Length` in PowerShell). If it exceeds the limit, drop the least important bullet instead of cutting words out of every line.

Reply with the path (if saved) and the character count.
