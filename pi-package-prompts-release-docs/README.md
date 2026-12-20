# Release and documentation skills

Prepare release notes, announcements, and documentation updates from real repository changes in Pi, Oh My Pi (OMP), Claude Code, Codex, and Antigravity.

## What you can do

- Draft release notes and short branch or version announcements.
- Update README and wiki content while preserving their structure.
- Summarize recent work, risks, and follow-ups.
- Prepare verification notes, commit message drafts, and rollback advice.

## Install

In Pi:

```bash
pi install npm:@firstpick/pi-prompts-release-docs
```

Start a fresh Pi session after installing.

In OMP, link this package from a local repository checkout:

```bash
omp plugin link /absolute/path/to/npm-packages/pi-package-prompts-release-docs
omp plugin list
```

This creates a user-level link. Keep the checkout at that path while using it, then start a fresh OMP session in the repository you want to document.

For Claude Code, Codex, or Antigravity, link or copy a skill folder such as `skills/release-new` into that host's user skills directory, for example `~/.claude/skills/` or `~/.codex/skills/`. See [TECHNICAL.md](TECHNICAL.md#install-on-other-hosts) for details.

## How to use it

These skills run only when you start them. The agent does not start one on its own because a task looks similar. How you start a skill depends on the host:

| Host | Example |
| --- | --- |
| Pi and OMP | `/skill:release-new 1.2.0` |
| Claude Code and Antigravity | `/release-new 1.2.0` |
| Codex | `$release-new 1.2.0` |

Open your agent in your project and try `/skill:summary` in Pi to summarize recent commits and changed files. Review the result against the actual changes. The examples below use the Pi form.

For release material, supply the version:

```text
/skill:release-new 1.2.0
/skill:announce-version 1.2.0
```

- `/skill:announce-branch` saves a short announcement under `dev/ANNOUNCEMENTS/`.
- `/skill:announce-version <version>` saves a version announcement in the same folder.
- `/skill:readme-update` updates your project's README in place.
- `/skill:release-new <version>` saves notes under `dev/RELEASES/`.
- `/skill:ship [change/context]` prepares verification, release notes, commit drafts, and risks.
- `/skill:summary` explains recent work and unresolved items. `summary-prompt` is the same skill under its older alias name.
- `/skill:update-wiki` updates wiki Markdown files from branch changes.

In Pi, `/skill:summary` no longer collides with the WebUI package's own `/summary` command, so you can use either.

Upgrading from 0.1.x? The commands were prompt templates such as `/release-new`. In Pi and OMP, use `/skill:release-new` now.

## Before you start

These skills ask the agent to inspect your repository. Some also ask it to write documentation or run checks. Review the changes before committing or publishing them, and follow your project's approval rules. The package supplies instructions; it cannot guarantee factual output or enforce approvals.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, input behavior, installation scope, security, and troubleshooting information.

## Related packages

[Project README](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-project-readme/README.md) · [npm publishing](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-release-npm/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
