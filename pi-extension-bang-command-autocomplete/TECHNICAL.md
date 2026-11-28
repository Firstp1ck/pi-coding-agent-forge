# Technical reference: Bang command autocomplete

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Hosts and installation

Linux behavior is verified with Pi 1.6.0 and OMP 19.2.1. Other platforms retain the existing platform-aware command list but have not been verified with OMP. Interactive terminal sessions support completion; print and RPC modes have no interactive completion menu.

Pi uses its package installer:

```bash
pi install npm:@firstpick/pi-extension-bang-command-autocomplete
```

OMP 19.2.1 can link a local directory with dependencies already installed:

```bash
omp plugin link /absolute/path/to/pi-extension-bang-command-autocomplete
```

This creates a user-level link, available across projects. Keep the directory and its dependencies in place. Start a fresh session after linking or updating. Do not start OMP with `--no-extensions` when you want linked packages loaded.

The package requires `@firstpick/pi-utils` 0.3.3 or later in the 0.3 range. Version 0.3.3 must be published before a fresh registry install of this release can work. Verification uses a private local dependency graph; it does not establish fresh registry installation.

## Completion

Type `!` or `!!`, a partial command, and Tab. In OMP, Tab requests the menu and a second Tab accepts its highlighted item. Enter on a displayed bang suggestion accepts it; submit the completed editor text explicitly to execute. Pi keeps its normal editor acceptance controls.

Commands come from the built-in list, optionally indexed shell history, and previously submitted bang commands. Learned full lines appear before command names and command-with-flag suggestions. Prefix matches precede substring matches. The menu shows at most 24 items.

After a command and a space, known flags appear. A flag prefix such as `!rg --c` narrows them. Longer input can match learned full lines. Both `!` and `!!` preserve their prefix when a suggestion is accepted. Positional arguments are not predicted independently, though a saved full line can contain them. Normal prompt and file completion are delegated to the host.

## Commands

| Command | Effect |
| --- | --- |
| `/bang-refresh` | Rebuild the common and optional history command index, then restore runtime-learned command names. |
| `/bang-status` | Show command count, history setting, learned command/line/flag counts, and runtime store path. |

Refresh reads shell history again when enabled. It does not reread a runtime store changed by another process. Restart to load external runtime-store changes.

## Configuration and storage

Set these variables before starting the host. They apply to Pi and OMP alike.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PI_BANG_AUTOCOMPLETE_INCLUDE_HISTORY` | Disabled | `1`, `true`, `yes`, or `on` enables command-name indexing from shell history. |
| `PI_BANG_AUTOCOMPLETE_RUNTIME_STORE_PATH` | Agent state path below | Override the file containing learned command names, full lines, and flags. Relative paths resolve against the host's working directory. |
| `PI_CODING_AGENT_DIR` | `~/.pi/agent` | Override the shared Pi agent directory used for the default runtime store. |

The default runtime store is `~/.pi/agent/state/bang-command-autocomplete-runtime.json`. OMP deliberately shares this Pi/WebUI location unless you override it. It does not automatically move to an OMP profile directory.

For a separate OMP store:

```bash
PI_BANG_AUTOCOMPLETE_RUNTIME_STORE_PATH="$HOME/.local/state/omp-bang/runtime.json" omp
```

History indexing reads these locations only when enabled:

- Bash: `~/.bash_history`.
- Zsh: `~/.zsh_history`, including extended timestamp entries.
- Fish: `$XDG_DATA_HOME/fish/fish_history`, or `~/.local/share/fish/fish_history` when `XDG_DATA_HOME` is unset.

History contributes executable names only. Runtime learning saves full submitted command lines and flags. There is no separate switch to disable runtime learning. Selecting or typing a suggestion does not learn or execute it; submission triggers learning. A failed or intercepted shell command can still be learned because learning occurs on submission.

## Privacy, updates and recovery

This extension reads local history only when opted in and makes no network requests. Host shell execution and model-context behavior remain under the host's controls. `!!` output exclusion does not disable local learning. Protect the runtime file with suitable directory permissions and never pass credentials as shell arguments you do not want retained.

To clear learned suggestions, close all sessions using the store, back it up if needed, remove that file, and start a fresh session. Older command-only stores remain readable. An unreadable or invalid runtime file starts with no learned entries; persistence errors leave current-session suggestions available without saving them. Concurrent sessions can overwrite each other's saved updates. Use separate store paths when that matters.

When updating or rolling back, keep a copy of the runtime file. Replace or update the local linked directory, keep its dependency graph available, and start a fresh host session. The commands and runtime-store location are unchanged between the two hosts.

## Troubleshooting

If no bang menu appears, press Tab after `!gi`. OMP does not automatically open bang menus while typing. Confirm the package is linked, its directory still exists, and a fresh interactive session is running without `--no-extensions`.

Use `/bang-status` to inspect configuration and store location. If a new history command is missing, verify the opt-in variable and run `/bang-refresh`. History settings are captured at session startup, so changing the variable requires a restart. If runtime suggestions disappear after restarting, check that the reported store path is writable and consistent between sessions.
