# AUR Review for Pi and OMP

Adds a careful review checkpoint before selected Git changes move forward.

## What you can do

- Reviews the exact Git changes you selected.
- Keeps approval tied to that unchanged snapshot.
- Collects your review comments before corrections continue.
- Works with native terminal dialogs and guided Git flows in Pi Web UI.

## Install

Install it through Pi:

```bash
pi install npm:@firstpick/pi-extension-aur-review
```

For Oh My Pi (OMP) 19.2.1 or later:

```bash
omp plugin install @firstpick/pi-extension-aur-review
```

Restart your agent after installation.

## How to use it

Stage or select changes in the active Git repository, then start `/aur-review` or the matching guided Git action. Despite the historical package name, the review works with ordinary repositories as well as AUR packaging work. Inspect the diff yourself, then approve or leave comments before continuing with commit or release work.

For a staged review, use `git diff --cached --` to inspect the selected index. A working-tree review also includes unstaged and untracked files; inspect those before deciding.

- `/aur-review` or `/aur-review start [--report path]` — create a standalone `working-tree` review.
- `/aur-review start --scope staged --origin guided-git` — create the canonical Guided Git review for exactly the current index.
- `/aur-review refresh` — create a new snapshot using the stored scope/origin after remediation.
- `/aur-review status` — show the record and whether a pending snapshot remains current.
- `/aur-review approve` — requires native confirmation and approves only the exact snapshot.
- `/aur-review decline` — requires non-empty multiline editor comments, records the decline, and sends constrained remediation instructions.
- `/aur-review close` — hides/archives the card; never approves anything.

## Before you start

You need Git and an interactive UI to approve or decline. The extension records your decision; it does not run an autonomous reviewer, stage files, commit or push. OMP decisions require its terminal UI; OMP browser review cards are not verified.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, configuration, compatibility, security, and troubleshooting information.

## Related packages

[Guided Git commits and pushes](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-git-guided-workflow/README.md) · [AUR publishing](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-release-aur/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
