---
name: announce-version
description: "Build a version announcement from changes since the previous release and save to dev/ANNOUNCEMENTS."
argument-hint: "<version>"
disable-model-invocation: true
---

The invocation input is the text the user supplied with this skill: the words after its command (such as `/<skill>` in Claude Code, `/skill:<skill>` in Pi, or `$<skill>` in Codex) or the request in the message that invoked it. It may be empty. Expected form: `<version>`.

Create a version announcement for the version given in the invocation input (`<version>` below, without a leading `v`).

Do this first:
1. Detect changes since the previous release tag (or nearest prior release marker).
2. Group meaningful changes: Features, Fixes, Improvements, Chores, Refactors.
3. Exclude internal-only noise unless it affects users.

Output constraints:
- Max 800 characters total
- User-friendly release wording
- Do not invent changes

Save to:
- `dev/ANNOUNCEMENTS/version_announcement_content.md`

Use exactly:
```markdown
## What's New in v<version>

- Feature: ...
- Fix: ...
- Improvement: ...
- Chore: ...
- Refactor: ...
```

If prior release data is missing, state assumptions briefly at the end.
