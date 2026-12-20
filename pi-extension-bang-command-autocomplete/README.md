# Bang command autocomplete

Complete shell commands, learned flags and saved command lines in Pi and OMP.

![Common bang command suggestions in Pi](images/Common_commands_v0.1.4.png)

## What you can do

- Complete common commands after `!` or `!!`.
- Reuse command lines and flags learned from your submitted shell commands.
- Keep learned suggestions across sessions.
- Add command names from shell history when you opt in.
- Keep your host's normal prompt and file completion.

## Install

For Pi:

```bash
pi install npm:@firstpick/pi-extension-bang-command-autocomplete
```

For OMP, link a local package directory with its dependencies installed:

```bash
omp plugin link /absolute/path/to/pi-extension-bang-command-autocomplete
```

The OMP link is available to your user across projects. Keep that directory available and start a fresh OMP session. See the [technical reference](TECHNICAL.md) for requirements and update steps.

## How to use it

Type `!gi`, press Tab to show suggestions, then choose `!git`. Finish the command and submit it explicitly. In OMP, press Tab again to accept the highlighted suggestion. Selecting a suggestion fills the editor without running it.

Use `!!` when the shell output should stay out of the model context. Both prefixes offer the same suggestions and keep the prefix you typed.

- `/bang-refresh` rebuilds the command index, including opted-in shell history.
- `/bang-status` shows whether history indexing is enabled, learned command and flag counts, and the runtime store location.

## Before you start

Shell history indexing is off by default. Submitted bang commands, including `!!` commands, are learned and saved locally by default. Full saved lines can contain secrets. `!!` excludes output from the model context; it does not prevent this extension from saving the command. Use a private runtime store and avoid putting secrets in shell arguments.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, configuration, compatibility, security, and troubleshooting information. Contributor contracts and checks are in [DEVELOPMENT.md](DEVELOPMENT.md).

## Related packages

[Fish shell commands](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-fish-user-bash/README.md) · [Directory shortcuts](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-cd/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
