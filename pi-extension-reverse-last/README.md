# Reverse Last

Undo recent text-file changes made through Pi or OMP's write and edit tools.

## What you can do

- Select particular changes or undo several recent operations.
- Restore overwritten text and remove files created by a captured operation.
- Undo native OMP edits across several files, including moves and deletions.
- Keep a separate history for each session.

## Install

```bash
pi install npm:@firstpick/pi-extension-reverse-last
```

For OMP 19.2.1, link a local package directory with `omp plugin link /absolute/path/to/pi-extension-reverse-last`, retain that directory, and start a fresh session. The package requires `@firstpick/pi-utils` 0.3.3, which must be published before a fresh registry installation can work.

## How to use it

After the agent changes a text file, run `/reverse-last`. Select the operations you want to undo, then apply the selection. In Pi, Space toggles a row and Enter applies. In OMP, Enter toggles a row and Ctrl+S applies. Escape cancels.

Run `/reverse-last 2` to undo the two most recent captured operations. An operation can include several files.

In OMP RPC mode, `/reverse-last` without a count undoes one operation.

## Before you start

Undo replaces the current file with its captured contents. Later manual changes can be lost. This is not a backup system.

Undo history contains the previous file contents in plain text. Keep its directory private. Bash commands, external editors, and non-file URL actions are outside the captured history. See the reference for text-file limits.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for commands, storage, compatibility, limitations, and troubleshooting.

## Related packages

[Safety Guard for Pi](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-safety-guard/README.md) · [Git snapshot review](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-review/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
