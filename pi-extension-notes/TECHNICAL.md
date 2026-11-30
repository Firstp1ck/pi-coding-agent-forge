# Technical reference: Notes for Pi and OMP

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Requirements and installation

Runtime verification covers Linux with Pi 1.6.0 and OMP 19.2.1. Other platforms are unverified. Pi uses `pi install npm:@firstpick/pi-extension-notes`. OMP uses `omp plugin link /absolute/path/to/pi-extension-notes`, which creates a user-level link across projects. Retain the checkout and start a fresh OMP session. Linking with project scope does not isolate the plugin to that project in OMP 19.2.1.

`@firstpick/pi-utils` must be at least 0.3.3. That version remains unpublished; local verification uses a private copy. A fresh registry dependency installation has not been verified.

## Storage and configuration

Notes default to `~/.pi/agent/memory/notes` in both hosts. Note text is plain Markdown, with a neighboring `index.json` catalog. There is no automatic migration into OMP storage.

| Setting | Effect |
| --- | --- |
| `PI_NOTES_DIR` | Notes-only directory override. Relative paths resolve from the current working directory. |
| `PI_NOTES_INCLUDE_RULES_IN_PROMPT` | `1`, `true`, `yes` or `on` enables rule inclusion, ignoring case. Other values disable it. |
| `PI_CODING_AGENT_DIR` | Changes the shared Pi agent directory used for default notes and the global `.env`. OMP 19.2.1 also treats this as its full host agent directory. It is not a notes-only isolation setting. |
| `VISUAL`, then `EDITOR` | External editor command for interactive creation and content editing. |

Rule settings resolve from the process environment, then the workspace `.env`, then Pi's global `.env`. `/notes-rules` sets the current process value and saves the choice to the global `.env`. An explicit process or workspace setting can override that file in a later session.

Use a simple editor executable with optional space-separated arguments. Quoted arguments and executable paths containing spaces are not parsed as shell syntax. A successful exit with changed text saves the note. A nonzero exit or unchanged text leaves the note unchanged. Temporary editor files are removed when the editor exits. External editors require an interactive terminal; direct title/content commands also work without one.

## Commands

| Command | Use |
| --- | --- |
| `/note` | Open the external editor. Use a `# Title` first line and content below it. |
| `/note <title> :: <content>` | Save a named note. Saving the same normalized title replaces its content while retaining its creation time. |
| `/note <content>` | Generate a title from the first two words and local timestamp. |
| `/note-list` | List up to 30 notes, newest first. |
| `/note-read [slug or query]` | Read the closest title/slug match, or choose from a selector. |
| `/note-update` | Choose title/filename or content, then select a note. |
| `/note-title-update [query]` | Choose or find a note, then enter a new title. |
| `/note-title-update <query> :: <new title>` | Rename directly. A title that collides with another note is refused. |
| `/note-content-update [query]` | Choose or find a note and edit its content externally. |
| `/note-content-update <query> :: <content>` | Replace content directly. |
| `/note-delete [query]` | Choose or find a note and confirm deletion in interactive mode. An explicit query deletes directly without interactive UI. |
| `/notes-rules` | Select ON or OFF and persist rule inclusion. Requires interactive UI. |
| `/note-status` | Show the notes directory, rule inclusion and setting source. |

Selectors show at most 40 notes and argument completion offers at most 25. Lookup prioritizes exact slug, exact title, slug prefix, title prefix, slug substring and title substring, then newest update time. A slug is the filename without `.md`; use `/note-read protected` for `protected.md`. Lookup does not search content or correct spelling.

The assistant can list, read, update content and delete through note tools. Deletion requires explicit user intent and an explicit confirmation flag; interactive tools also ask for confirmation. A refused or cancelled OMP confirmation leaves the note unchanged. OMP serializes mutation tool calls in a batch. This is not a cross-process storage lock; avoid concurrent writers from separate sessions.

## Rule inclusion and privacy

A title or content starting with `rule`, ignoring case and leading whitespace, classifies the note as a rule. There is no separate approval flag per rule note. With inclusion enabled, up to 20 newest rule notes with readable, nonempty content are appended to the system prompt for the next turn. A rule that is missing or empty when first read contributes no text. Ordinary notes are omitted. OMP preserves its original system-prompt blocks and adds a separate rule block; Pi retains its string prompt behavior.

Rule content is cached during the session. After a rule has been read, deleting or emptying its file outside the host can leave the cached text in later prompts. Turn inclusion off with `/notes-rules` or restart the host after external changes before sending another prompt. Restarting clears the cache; it does not erase earlier conversation history.

Notes are local unencrypted files. Rule content reaches your selected provider when enabled. Keep secrets out of rule notes. Turn inclusion off with `/notes-rules` when you only want storage. Changing the setting does not remove instructions or note text already present in conversation history.

## Updates and troubleshooting

Back up the entire notes directory before manual edits or upgrades. This release keeps the existing Markdown and catalog format, so no conversion is required. To roll back code, restore the previous package and restart; restore your backup separately if you also need earlier note content.

If commands are missing, restart the host and check that the checkout linked in OMP still exists. If the external editor does not open, set `VISUAL` or `EDITOR`, check that its executable is on `PATH`, and use an interactive session. For a quick save without an editor, use `/note Title :: Content`.

If a note cannot be read, inspect its Markdown file and restore it from backup. Avoid editing the catalog by hand. A malformed or unreadable catalog is currently treated as empty; a later write can replace it. Back up or repair that catalog before saving further notes. Missing note files are not recovered automatically. These storage recovery limits predate OMP support.
