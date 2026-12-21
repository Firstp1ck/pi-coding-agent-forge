# Git and PR skills

Prepare commit messages, pull request drafts, and reviews with reusable skills in Pi, Oh My Pi (OMP), Claude Code, Codex, and Antigravity.

## What you can do

- Generate commit messages and branch names from staged changes.
- Write and update short, plain-language pull request drafts.
- Review branches and pull requests without editing code.
- Apply valid review suggestions and record accepted and rejected items.

## Install

Install it through Pi:

```bash
pi install npm:@firstpick/pi-prompts-git-pr
```

Restart Pi if the skills do not appear in your current session.

For OMP, link an existing checkout of this package:

```bash
omp plugin link /path/to/npm-packages/pi-package-prompts-git-pr
```

The OMP link applies to your user account, across projects. Keep the checkout at that path for as long as you use the link, and start a fresh OMP session after linking.

For Claude Code, Codex, or Antigravity, link or copy a skill folder such as `skills/git-staged-msg` into that host's user skills directory, for example `~/.claude/skills/` or `~/.codex/skills/`. See [TECHNICAL.md](TECHNICAL.md#install-on-other-hosts) for details.

## How to use it

These skills run only when you start them. The agent does not start one on its own because a task looks similar. How you start a skill depends on the host:

| Host | Example |
| --- | --- |
| Pi and OMP | `/skill:git-staged-msg en auto` |
| Claude Code and Antigravity | `/git-staged-msg en auto` |
| Codex | `$git-staged-msg en auto` |

Start your agent in your Git repository. Stage the changes you want a commit message for, then run `/skill:git-staged-msg en auto` in Pi. It asks the agent to save a short and a long message under `dev/COMMIT` at the repository root. Review those files before committing. The examples below use the Pi form.

- `/skill:check-pr`: audit PR commits by author/branch/URL and identify risks.
- `/skill:git-staged-msg`: generate short and long conventional commit messages from staged changes.
- `/skill:git-branch-name`: generate a `type/feature-name` PR branch name from staged changes.
- `/skill:pr`: write a concise PR description from the current branch diff and save it under `dev/PR`.
- `/skill:pr-review-branch`: run a non-editing PR-style review against the base branch.
- `/skill:pr-review-implement`: check each suggestion of the current branch's review, apply the valid ones, and list the rejected and open ones.
- `/skill:pr-update`: append new branch changes to an existing PR draft.

Run `/skill:pr` on your feature branch, then review the saved draft before posting it. It explains the reason for the change, what changed, and what was verified without forcing a report-style layout. Required repository templates still take precedence. Use `/skill:pr de` for German.

`git-pr-prompt`, `git-branch-name-prompt`, and `git-staged-msg-prompt` are deprecated aliases of the same skills under their older names. They still work, but prefer `pr`, `git-branch-name`, and `git-staged-msg`. In Pi, `/skill:pr` no longer collides with Guided Git Workflow's own `/pr`, `/git-branch-name`, and `/git-staged-msg` commands, so you can keep both packages and use either.

Upgrading from 0.1.x? The commands were prompt templates such as `/pr`. In Pi and OMP, use `/skill:pr` now.

## Before you start

These skills guide an agent that can read your repository and write files. `pr-review-implement` asks it to change code. Check the selected skill and follow your host's tool permissions. The package does not add a sandbox or enforce the skill's instructions.

Skill content and repository material the agent reads may reach your configured model provider. `pr` saves a local draft and instructs the agent not to publish it; review the draft and any proposed actions before sharing it.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, host support, compatibility, security, and troubleshooting information.

## Related packages

[PR Writing](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-pr-writing/README.md) · [Release and documentation skills](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-package-prompts-release-docs/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
