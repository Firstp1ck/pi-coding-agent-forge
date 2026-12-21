---
name: release-new
description: "Generate release notes file for a version from diff since previous release."
argument-hint: "<version>"
disable-model-invocation: true
---

Write the release notes for one version to `dev/RELEASES/RELEASE_v<version>.md`. This writes a file only. It does not tag, push or publish.

Input is the version, without a leading `v` (`<version>` below). If it is missing, ask.

## Before writing

1. **Is it already out?** Check `git tag --list v<version>` and `gh release view v<version>`. Do not change the notes of a published release unless the user asked for exactly that. If the file exists for an unreleased version, rewrite it as a whole and keep facts in it that are still true.
2. **Range.** From the previous release to `HEAD`, or to the tag if it exists. `git describe --tags --abbrev=0` finds the nearest tag. A stable version compares with the last stable one, not with its own beta. In a repository with several packages, use this package's tags.
3. **House style.** Read the newest file in `dev/RELEASES/` and the project's rules for release notes. Their language, form of address, headings and length limits win over the format below. Run the project's notes check if it has one.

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
