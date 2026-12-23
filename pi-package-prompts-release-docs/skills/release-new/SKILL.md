---
name: release-new
description: "Generate release notes file for a version from diff since previous release."
argument-hint: "<version>"
disable-model-invocation: true
license: MIT
---

Write the release notes for one version. Save to `dev/RELEASES/RELEASE_v<version>.md` when `dev/RELEASES/` already exists, is git-ignored, or the user requested a file; otherwise return the notes in chat (or ask before creating `dev/RELEASES/` and suggest adding `dev/RELEASES/` to `.gitignore` or `.git/info/exclude`). This writes a local file or reply only. It does not tag, push or publish.

Input is the version, without a leading `v` (`<version>` below). If it is missing, ask.

## Before writing

1. **Is it already out?** Inspect existing tags (`git tag --list`) to match the repository or package tag format (for example `v<version>`, `<version>`, or `<pkg>@<version>`). Check whether that tag exists and check the forge release (`gh release view <tag>` on GitHub; `glab release view <tag>` on GitLab or `tea releases` on Forgejo/Gitea). Do not change the notes of a published release unless the user asked for exactly that. If the file exists for an unreleased version, rewrite it as a whole and keep facts in it that are still true.
2. **Range.** From the previous matching release tag to `HEAD`, or to the release tag if it exists (`git describe --tags --abbrev=0 --match '<pattern>'` in multi-package repos). A stable version compares with the last stable one, not with its own beta. In a repository with several packages, use this package's tags.
3. **House style.** Read the newest existing release notes (for example in `dev/RELEASES/` or `CHANGELOG.md`) and the project's rules for release notes. Their language, form of address, headings and length limits win over the format below. Run the project's notes check if it has one.

## What goes in

Read the diff, not only the commit titles. Leave out what was reverted before the release or never reached users. Look on purpose for what users must know before they update: changed defaults, removed options, migrations, new minimum versions, data that older versions can no longer open. Commit messages often do not mention these.

Default format:

```markdown
## Release v<version>

Changes since v<previous>.

## Highlights
- <two to four results that matter most>

## Full Change Summary
### <area of the product>
- <change>

## Breaking Changes
- <what stops working, who is affected, what to do>

## Upgrade Notes
- <step before or after the update>
```

Leave out the last two sections when they are empty. Group by product area, not by commit type. Do not repeat a highlight word for word in the summary.

Each bullet names the user's action and its result in a short active sentence, with the exact label from the interface:

- Good: "Choose **Retry update** to approve one new attempt after a failure."
- Weak: "Improved robustness of the update mechanism."

Do not announce planned features, and do not claim speed or test results without evidence.

Reply with the path, the range you compared, and entries you could not verify or that need the user's decision.
