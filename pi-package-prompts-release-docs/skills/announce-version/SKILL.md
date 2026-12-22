---
name: announce-version
description: "Build a version announcement from changes since the previous release and save to dev/ANNOUNCEMENTS."
argument-hint: "<version>"
disable-model-invocation: true
---

Write a short announcement that tells users what they can do now or what works again. Save it locally. Do not post it.

Input is the version, without a leading `v` (`<version>` below). If it is missing, ask.

**Range.** Compare the previous release with this one:

- `v<version>` is tagged: from `git describe --tags --abbrev=0 v<version>^` to the tag. Otherwise from `git describe --tags --abbrev=0` to `HEAD`.
- A stable version compares with the last stable one, not with its own beta or release candidate.
- Check that the found tag belongs to this product. A repository can hold tags for several packages.
- Without a tag, use the changelog or the last release commit, and end the announcement with that assumption in one short line.

If `dev/RELEASES/RELEASE_v<version>.md` exists, use it for selection and wording, and check it against the diff.

**File.** Write `dev/ANNOUNCEMENTS/version_announcement_content.md`, at most **800 characters** in total, in this format:

```markdown
## What's New in v<version>

- Feature: ...
- Fix: ...
- Improvement: ...
```

- Most important change first. Leave out categories without content and merge commits that serve one result.
- Each bullet is a result in the user's words: `- Fix: Drafts survive a reload`, not `- Fix: Refactor draft store`.
- Skip internal work. Use `Chore:` or `Refactor:` only for something users notice, such as a new minimum version.
- A breaking change or required action always gets a place, before smaller features.
- Take facts from the diff, not only from commit titles. A change that was reverted before the release is not in it. No "faster" without a measurement.

Check with `wc -m < dev/ANNOUNCEMENTS/version_announcement_content.md`. If it is too long, drop the least important bullet instead of cutting words out of every line.

Reply with the path, the character count, and the range you compared.
