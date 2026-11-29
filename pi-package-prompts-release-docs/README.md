# Release and documentation prompts

Prepare release notes, announcements, and documentation updates from real repository changes in Pi or Oh My Pi.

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

In Oh My Pi 19.2.1, link this package from a local repository checkout:

```bash
omp plugin link /absolute/path/to/npm-packages/pi-package-prompts-release-docs
omp plugin list
```

This creates a user-level link. Keep the checkout at that path while using it, then start a fresh OMP session in the repository you want to document. Passing `--scope project` does not make the link project-only in OMP 19.2.1.

## How to use it

Open Pi or OMP in your project and try `/summary` to summarize recent commits and changed files. Review the result against the actual changes. If you also use the WebUI package, its own `/summary` command runs instead in Pi. Use `/summary-prompt` for this template; it works the same on both hosts.

For release material, supply the version:

```text
/release-new 1.2.0
/announce-version 1.2.0
```

- `/announce-branch` saves a short announcement under `dev/ANNOUNCEMENTS/`.
- `/announce-version <version>` saves a version announcement in the same folder.
- `/readme-update` updates your project's README in place.
- `/release-new <version>` saves notes under `dev/RELEASES/`.
- `/ship [change/context]` prepares verification, release notes, commit drafts, and risks.
- `/summary` explains recent work and unresolved items. `/summary-prompt` sends the same template.
- `/update-wiki` updates wiki Markdown files from branch changes.

## Before you start

These prompts ask the agent to inspect your repository. Some also ask it to write documentation or run checks. Review the changes before committing or publishing them, and follow your project's approval rules. The package supplies instructions; it cannot guarantee factual output or enforce approvals.

Use `/announce-branch`, `/readme-update`, `/summary` (or `/summary-prompt`), and `/update-wiki` without arguments for consistent behavior across hosts. OMP appends extra arguments to those prompts; Pi ignores them.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, argument behavior, installation scope, security, and troubleshooting information.
