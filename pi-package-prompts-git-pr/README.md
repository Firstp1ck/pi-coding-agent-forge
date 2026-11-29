# Git and PR prompts for Pi and OMP

Prepare commit messages, pull request drafts, and reviews with reusable prompts in Pi or Oh My Pi (OMP).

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

Restart Pi if the package does not appear in your current session.

For OMP, link an existing checkout of this package:

```bash
omp plugin link /path/to/npm-packages/pi-package-prompts-git-pr
```

The OMP link applies to your user account, across projects. Keep the checkout at that path for as long as you use the link, and start a fresh OMP session after linking.

## How to use it

Start Pi or OMP in your Git repository. Stage the changes you want a commit message for, then run `/git-staged-msg en auto`. It asks the agent to save a short and a long message under `dev/COMMIT` at the repository root. Review those files before committing.

- `/check-pr`: audit PR commits by author/branch/URL and identify risks.
- `/git-staged-msg`: generate short and long conventional commit messages from staged changes.
- `/git-branch-name`: generate a `type/feature-name` PR branch name from staged changes.
- `/pr`: write a concise PR description from the current branch diff and save it under `dev/PR`.
- `/pr-review-branch`: run a non-editing PR-style review against the base branch.
- `/pr-review-implement`: safely implement valid PR review suggestions.
- `/pr-update`: append new branch changes to an existing PR draft.

Run `/pr` on your feature branch, then review the saved draft before posting it. It explains the reason for the change, what changed, and what was verified without forcing a report-style layout. Required repository templates still take precedence. Use `/pr de` for German.

If you also use Guided Git Workflow, its own `/pr`, `/git-branch-name`, and `/git-staged-msg` commands run instead of these templates in Pi. Use `/git-pr-prompt`, `/git-branch-name-prompt`, and `/git-staged-msg-prompt` to reach the templates, for example `/git-staged-msg-prompt en auto`. They send the same instructions and take the same arguments on Pi and OMP.

## Before you start

These prompts guide an agent that can read your repository and write files. `/pr-review-implement` asks it to change code. Check the selected command and follow your host's tool permissions. The package does not add a sandbox or enforce the prompt's instructions.

Prompt content and repository material the agent reads may reach your configured model provider. `/pr` saves a local draft and instructs the agent not to publish it; review the draft and any proposed actions before sharing it.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, configuration, compatibility, security, and troubleshooting information.
