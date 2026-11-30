# Technical reference: Fish User Bash for Pi

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor guide](DEVELOPMENT.md)

Use fish (or a custom shell) for Pi `!` and `!!` command execution.

## OMP 19.2.1 compatibility

**Unsupported on stock OMP 19.2.1.** OMP 19.2.1 cannot apply this package’s user-command shell override while retaining native streaming, cancellation, timeouts and !/!! history behavior. The package’s PI_USER_BASH_SHELL_PATH setting is not honored by the OMP native executor. OMP can use its own user-shell configuration; configure the host separately and check its effect on assistant shell commands. This package does not configure OMP.

This limitation is specific to the required behavior on that stock release. No support is claimed for later OMP versions. The Pi instructions below remain the supported usage path.

## What it does

- Overrides Pi `user_bash` operations to use your preferred shell.
- Prefers explicit shell configuration via env var.
- Auto-detects fish if not configured.
- Falls back to `$SHELL` (if valid), then bash.
- Uses cross-platform shell resolution (PATH-aware; supports Windows `.exe` lookups).

## Install

```bash
pi install npm:@firstpick/pi-extension-fish-user-bash
```

## Configuration

- `PI_USER_BASH_SHELL_PATH`
  - absolute path (example: `/usr/bin/fish`), or
  - executable name resolvable on `PATH` (example: `fish` or `bash`)
  - if unset: tries fish automatically, then `$SHELL` (if valid), then bash

## Commands

- `/user-bash-shell` — print the currently resolved shell path.

## Example view

```text
/user-bash-shell
Using shell for !/!! commands:
/usr/bin/fish

!echo $version
3.7.1
```

Use this when your normal shell setup lives in Fish and you want Pi bang commands to behave like your own terminal.
