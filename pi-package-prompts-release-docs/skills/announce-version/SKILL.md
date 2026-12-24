---
name: announce-version
description: "Build a version announcement from changes since the previous release and save to dev/ANNOUNCEMENTS."
argument-hint: "<version>"
disable-model-invocation: true
license: MIT
---

Write a short announcement that tells users what they can do now or what works again. Save it locally. Do not post it.

Input is the version, without a leading `v` (`<version>` below). If it is missing, ask.

**Range.** Inspect existing tags (`git tag --list`) first to match the repository or package tag format (for example `v<version>`, `<version>`, or `<pkg>@<version>`). Compare the previous release with this one:

- If the target release tag `<tag>` exists: from `git describe --tags --abbrev=0 <tag>^` (with `--match '<pattern>'` in multi-package repos) to `<tag>`. Otherwise from the previous matching release tag to `HEAD`.
- A stable version compares with the last stable one, not with its own beta or release candidate.
- Check that the found tag belongs to this product. A repository can hold tags for several packages.
- Without a tag, use the changelog or the last release commit, and end the announcement with that assumption in one short line.

If release notes for this version exist (for example `dev/RELEASES/RELEASE_v<version>.md`), use them for selection and wording, and check them against the diff.

**File.** Write `dev/ANNOUNCEMENTS/version_announcement_content.md` when `dev/ANNOUNCEMENTS/` already exists, is git-ignored, or the user requested a file; otherwise return the announcement in chat (or suggest adding `dev/ANNOUNCEMENTS/` to `.gitignore` or `.git/info/exclude`). Default cap is **800 characters** in total unless the project or user specifies another limit, in this format:

```markdown
## What's New in v<version>

- Breaking: ...
- Feature: ...
- Fix: ...
- Improvement: ...
```

- Keep categories in order: `Breaking`, `Feature`, `Fix`, `Improvement`, `Chore`, `Refactor`, with the most important change first in each. Leave out categories without content and merge commits that serve one result.
- Each bullet is a result in the user's words: `- Fix: Drafts survive a reload`, not `- Fix: Refactor draft store`.
- Skip internal work. Use `Chore:` or `Refactor:` only for something users notice, such as a new minimum version.
- A breaking change or required action always gets a place (`- Breaking: ...`), before smaller features.
- Take facts from the diff, not only from commit titles. A change that was reverted before the release is not in it. No "faster" without a measurement.

Check the character count (directly, or `wc -m < dev/ANNOUNCEMENTS/version_announcement_content.md` on POSIX / `(Get-Content -Raw ...).Length` in PowerShell). If it exceeds the limit, drop the least important bullet instead of cutting words out of every line.

Reply with the path (if saved), the character count, and the range you compared.
