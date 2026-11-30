# Technical reference: Reverse Last

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Commands and selection

`/reverse-last [count]` undoes captured write and edit operations in the current session. Count must be a positive whole number. A count larger than the available history undoes the available operations.

With no count, an interactive session opens a chooser. It first shows operations since the most recent user message, falling back to all available operations when that set is empty. Select particular rows and apply them explicitly. Cancel leaves both files and history untouched. Without an interactive UI, the command defaults to one operation.

In Pi, use Up/Down or j/k to move, Space to toggle, a to select all or none, Enter to apply, and Escape or Ctrl+C to cancel.

In OMP's terminal UI, use the native chooser to search and select rows. Enter toggles, Ctrl+A selects all, Ctrl+X clears the selection, Ctrl+S applies, and Escape or Ctrl+C cancels. The chooser's enabled rows are the operations selected for restoration. OMP RPC mode uses the one-operation default without a chooser.

The agent can also call `reverse_last`. Its optional count is an integer from 1 through 20 and defaults to one. Successful operations with no resulting file change do not add history.

## Storage and privacy

The default history directory is `~/.pi/agent/state/reverse-last`. `PI_CODING_AGENT_DIR` changes the agent root used by the shared path helpers. `PI_REVERSE_LAST_STATE_DIR` overrides just this extension's history location and accepts an absolute path or a path relative to the agent directory, including `~` expansion.

History retains at most 100 operations per session and survives a restart of that same session. New and branched sessions have separate histories. Switching back to a previous session loads that session's history. A history directory override does not combine sessions.

History includes absolute filenames and previous text contents without encryption. Apply your own filesystem permissions and retention policy. Removing history prevents future undo; it does not change the working files.

## Compatibility and limits

The native port targets OMP 19.2.1. Pi retains its own entry and chooser. OMP requires a local `@firstpick/pi-utils` 0.3.3 until that version is published. Other host versions and platforms require their own verification.

OMP captures native text-file write/edit operations across the host's edit modes, including multi-file edits and move destinations. File-backed `local://` targets resolve within their owning session. Virtual URL actions, such as replies or settings commands, do not become text-file undo entries.

OMP's tool selection and disabled edit mode remain in effect. This extension captures only the native write and edit tools admitted by the session; it does not enable excluded tools.

OMP preserves UTF-8 text, including BOM, CRLF, and final-newline bytes. It refuses to snapshot existing files that are not valid UTF-8. Binary containers, archive entries, and database rows are not supported undo targets. Pi retains its existing text-snapshot behavior; use separate turns when successive Pi operations touch the same file.

OMP serializes captured mutations and restoration, and checks cancellation before restoration begins. Pi retains its existing host scheduling. The extension does not capture changes made by bash, external programs, or other tools.

Undo does not check whether a file changed after capture. Selecting an older operation can overwrite later edits, including edits from operations you leave out of the selection. File permissions, ownership, timestamps, links, and empty directories are not restored. A filesystem error midway through undo can leave a partial restoration. Keep a real backup or version-control history for recovery.

## Troubleshooting

- **Nothing to undo:** confirm the change used the current session's write or edit tool and changed a captured text file. New sessions and branches do not inherit another session's undo stack.
- **A capture is still pending:** wait for the active file operation to finish, then retry.
- **OMP cannot snapshot a file:** check its permissions and encoding. Existing non-UTF-8 files are refused before the delegated operation.
- **The package is missing:** restart the host after installation or linking. Keep OMP's linked directory and its dependencies available.
- **A restore failed:** inspect the affected files before retrying. Partial-I/O recovery is not transactional.
