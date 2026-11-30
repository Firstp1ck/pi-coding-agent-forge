# Technical reference: cd

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## OMP 19.2.1 compatibility

**Unsupported on stock OMP 19.2.1.** Stock OMP 19.2.1 refuses switching into a session recorded in a different working directory. The same-directory control succeeds, but it cannot implement the package’s directory-changing behavior. A private patched-host candidate passed diagnostic checks; that does not establish support on stock OMP. This package does not install or patch the host.

This limitation is specific to the required behavior on that stock release. No support is claimed for later OMP versions. The Pi instructions below remain the supported usage path.

## Commands

| Command | Result |
| --- | --- |
| `/cd` | Open ranked suggestions. Enter selects, Escape cancels. |
| `/cd <dir-or-alias>` | Switch to an existing directory, preserving the conversation in a new session. Paths are tried literally first, including apostrophes, quotes, and backslashes. A single quoted argument is decoded if the literal path does not exist. |
| `/cd ..`, `/cd ~`, `/cd .` | Select parent, home, or the current directory. The last records a visit without switching. |
| `/cd --add <name> [dir]` | Save an alias. A relative path is resolved against the active session directory; omitting it uses that directory. |
| `/cd --remove <name>` | Remove an alias. `--rm` is equivalent. |
| `/cd --list` | Open the suggestion picker with aliases and history. Parent, home, and child folders can also appear. |
| `/cd --status` | Show alias/history counts and the store path. |
| `/cd --clear-history` | Clear learned visits after confirmation in interactive mode. Keep aliases. |
| `/cd --help` | Show command help. |
| `/cd-refresh` | Reload the store from disk. |

Aliases use letters, numbers, dots, underscores, and dashes, start with a letter or number, and have at most 64 characters. Alias names cannot contain spaces; their target paths can. Command options and the special path names cannot be aliases.

Exact matches rank ahead of partial and fuzzy matches. Without a query, aliases rank above ordinary child folders. Frequently visited and recent directories rank higher in history. The picker shows up to 24 suggestions; it considers up to 300 sorted child directories and retains at most 200 valid history locations. Missing directories are filtered when the store reloads. After a successful switch, completions use the new directory immediately. Native OMP session switches also refresh completions and the directory status.

## Configuration and storage

| Setting | Use |
| --- | --- |
| `PI_CD_HISTORY_STORE_PATH` | Explicit history/alias file, with tilde expansion. Relative values resolve against the process directory at startup. |
| `PI_CODING_AGENT_DIR` | Overrides the default agent-directory base when no explicit history file is set. |

The default store is `~/.pi/agent/state/cd-history.json`, including for the OMP entry. Set an explicit path to separate hosts or profiles. Existing history needs no migration. Both entries use the same store format. Reload occurs at session start, before commands and completion, and on `/cd-refresh`.

## Compatibility

Verified on Linux with Pi 1.6.0 and a private OMP 19.2.1 candidate containing a reviewed cross-directory session-switch callback fix. The OMP entry uses `/cd` and `/cd-refresh`; neither command was owned by the tested native command dispatcher.

Stock installed OMP 19.2.1 rejects a target session whose directory differs from the current one. Installing this package does not fix that host limitation. The OMP host must first provide working cross-directory extension session switching; use remains blocked on the installed host until that prerequisite is available. This package does not install or patch OMP. Candidate build details and the required host behavior are in the [contributor guide](DEVELOPMENT.md#host-prerequisite).

The shared utility minimum is `@firstpick/pi-utils` 0.3.3. Publication of this package must follow publication of that utility version. Windows, macOS, and other host versions have not been verified.

## Session behavior and privacy

Switching forks a persisted conversation into the target directory and activates it. An initially empty session becomes a persisted empty target session. Source-session content is preserved. The selected live conversation branch is retained in both hosts, including an earlier `/tree` selection or an empty root. Abandoned turns stay outside the active context. OMP's native fork also copies session artifacts.

A cancelled or failed switch reports its outcome and does not record a target visit or report success. A target session created before cancellation may remain on disk; the original remains active. A failed fork reports an error instead of starting a conversation without your existing context.

The extension sends no network requests. The host and model retain their usual access to the active conversation and target-directory tools. History contains directory paths and usage times; protect it like other local configuration. Store writes are best effort: directory switching can succeed even when the history file cannot be written. Concurrent processes do not merge simultaneous history edits.

## Troubleshooting

- **OMP reports `cd cancelled`:** check the host prerequisite above. Extension hooks can also veto a switch.
- **No matching directory:** check the path, quotes, and alias with `/cd --status` or `/cd --list`. Nonexistent directories are never created.
- **Alias resolves unexpectedly:** relative alias paths use the active session directory. Use an absolute path to make the location explicit.
- **History is missing:** check `/cd --status`, the configured file's permissions, and `/cd-refresh`. Invalid or unreadable stores load as empty.
- **Fork fails:** keep the source session and resolve the reported persistence problem. The extension refuses to discard an unpersisted conversation.
