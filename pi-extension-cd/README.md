# cd for Pi

Change your session's working directory while keeping the conversation, with ranked suggestions, history, and aliases.

> **OMP 19.2.1:** Changing directories with this extension is unsupported on stock OMP 19.2.1: the host refuses an extension session switch into another working directory. See [compatibility details](TECHNICAL.md#omp-1921-compatibility).

## What you can do

- Jump to a folder or choose from ranked aliases, history, parent, home, and child folders.
- Keep the conversation in a new session for the target folder.
- Save short aliases for project paths, including paths with spaces.
- Reload your local history and aliases with `/cd-refresh`.

## Install

```bash
pi install npm:@firstpick/pi-extension-cd
```

Restart Pi after installation.

## How to use it

Run `/cd` to open the picker. Choose a folder and press Enter, or press Escape to cancel. You can also enter a path directly.

```text
/cd ../my-app
/cd --add app "../my app"
/cd app
/cd-refresh
```

If you select an earlier conversation branch with `/tree`, `/cd` keeps that selection.

Use `/cd --list` to browse saved suggestions, `/cd --remove app` to remove an alias, and `/cd --status` to find the local store.

## Before you start

Directory history and aliases contain local paths. Set `PI_CD_HISTORY_STORE_PATH` if you need a separate store. Switching creates a new session; the original session remains available.

The OMP entry requires a host fix for cross-directory session switching. Stock OMP 19.2.1 cancels these switches. Verification uses a private patched candidate and does not establish installed OMP support. See the [compatibility requirements](TECHNICAL.md#compatibility).

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for commands, configuration, compatibility, privacy, and troubleshooting.

## Related packages

[Shell command autocomplete](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-bang-command-autocomplete/README.md) · [Git and token status](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-git-footer-status/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
