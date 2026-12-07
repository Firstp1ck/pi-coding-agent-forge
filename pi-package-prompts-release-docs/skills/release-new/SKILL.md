---
name: release-new
description: "Generate release notes file for a version from diff since previous release."
argument-hint: "<version>"
disable-model-invocation: true
---

The invocation input is the text the user supplied with this skill: the words after its command (such as `/<skill>` in Claude Code, `/skill:<skill>` in Pi, or `$<skill>` in Codex) or the request in the message that invoked it. It may be empty. Expected form: `<version>`.

Create release notes for the version given in the invocation input (`<version>` below, without a leading `v`).

Target file:
- `dev/RELEASES/RELEASE_v<version>.md`

Process:
1. Find previous release reference (tag/file/changelog marker).
2. Compare changes from previous release -> current state.
3. Group into user-facing categories.
4. Highlight breaking changes and migration notes if any.

Output format:
- `## Release v<version>`
- `## Highlights`
- `## Full Change Summary`
- `## Breaking Changes` (only if needed)
- `## Upgrade Notes` (only if needed)

Style:
- user-friendly, short, precise
- no invented entries
