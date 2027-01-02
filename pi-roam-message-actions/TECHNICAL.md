# Technical reference: Message Actions

[Back to README](README.md) · [Development guide](DEVELOPMENT.md)

## Who can use it

| Action | Needs |
| --- | --- |
| Fork from this response | Send in the session, and a role that may make sessions in the place it is in (Editor) |
| Run in terminal | Send, and Use of the machine the conversation works on (Editor) |
| Copy message | Send in the session. A viewer has no message box, and so no button |
| Skill description | Use of the machine the conversation works on, or Read where the skill is in the place's folders |
| View instructions | Send in the session. The file itself shows only if you may read it on that machine |
| Edit from here | Send and Configure on the session's agents (Editor), and only for your own messages |

Someone without these rights doesn't see the buttons. Fork and Edit are offered in a session's main conversation. Run, Copy and the skill card are also offered in a subagent's or a side chat.

## What a fork contains

The new session has every message, answer and tool result up to the answer you chose. It has the model, the thinking level and the folder the first session has now. It does not have:

- The first session's subagents, open things, queued messages and cost.
- What other plugins keep about the conversation, such as a todo list.
- Saved files. "Revert files too" works there from its own first message on.

A fork of a private session is private too. That needs Admin in the place it is made in. A fork of any other session follows the session defaults of the place. If copying fails half-way, the new session is removed.

## What a rewind does

Pi never changes or deletes messages. The session goes on in a copy that ends before your message, and that copy becomes its main conversation. The later messages stay in the session's store, and message search can still find them. There is no button to go back to them.

- The model, thinking level and folder stay as they are now.
- The context and cost shown start again with the copy.
- Subagents keep running. What they report goes to the rewound conversation.
- A rewind is refused while the agent works, while messages wait for it, and when something was said after you opened the dialog.
- Wait for files in the composer to finish uploading first.
- If the page reloads, closes or loses its connection during a rewind, your message and your draft appear in the composer once you open the session again in the same browser. If the rewind was refused, the chat and your draft are as they were. When browser storage has no room for this, a reload during the rewind can still lose the draft. Your message stays in the session.
- With the session open in several tabs, the tab you pressed in gets the message and the draft.

## Copying a message

Copy is under every message a person wrote, not under those of agents or plugins. It copies plain text:

- Markdown stays as it was typed, quotes with their `>` too.
- A mention or an attached file is copied as `@` and its name. Pictures and file contents are not copied.
- What Pi adds for the agent, such as the sender's name or an attached file's text, is left out.
- A message that hasn't reached the conversation yet has no button.

The icon turns into a check mark once the text is copied. If it turns into a warning, the browser refused. Browsers allow copying only on a page opened over HTTPS or on the device itself (`localhost`).

## Looking up a skill

A skill you mention with `@` is a chip. Pressing it shows the skill's name and description.

- **View instructions** opens the file the agent would read for that name now. If a project and your home folder both have a skill of that name, the project's is used. An older message may have been sent with an earlier version of the file.
- The file opens as a preview tab, which the next file you open replaces.
- By keyboard: move onto the chip in the composer with the arrow keys and press Alt+Down. In a sent message, go to the chip with Tab and press Enter or Space.
- Before a session exists you see the description, but there is no pane to open the file in. The skills are those of the place's default folder, so a skill of another folder you picked may have no description there.
- "No description is available" means that the skill was removed or renamed, or that you may not look at the machine it is on.

## Files

Before the agent reads a message of yours, the plugin saves the worktree's files: tracked and untracked ones, and what is staged. This also happens for a message sent while the agent works. It happens on the machine the session works on, over SSH too. Files that Git ignores are never saved.

**A revert** puts the files and the staging area back to that state and removes files added since. The dialog counts each of these files once, also one where only the staging changes. If files changed after the dialog counted them, nothing is reverted. The dialog then shows the new count, and you press again to confirm it. A revert never moves a branch or undoes a commit. Files that Git ignored at the time, such as `.env`, stay as they are, even if they are no longer ignored.

"Revert files too" is unavailable when:

| Reason | What to do |
| --- | --- |
| The folder is a project's main folder or not in Git | Work in a worktree: `git worktree add ../my-task` |
| No files were saved before the message | It was sent before the plugin was on, more than 100 messages or 60 days ago, or saving failed or took over 20 seconds |
| The branch or its commits changed after the message | Reset the branch yourself |
| Another Pi Roam session has worked in the same worktree since | Use one worktree per session |
| A merge, rebase or another Git command is in progress | Finish it |
| The worktree has submodules, nested repositories or a sparse checkout | Not supported |
| A subagent or another task of the session is working | Wait or stop it |

The plugin sees other sessions of a Pi Roam that has it on. It can't see other programs, such as T3 Code or Pi Web UI, working in the same worktree.

### Where saved files are kept

They are in the repository's own Git objects, under `refs/worktree/pi-roam-message-actions/`. Git doesn't push these refs, and `git worktree remove` drops them. Anyone who can read the repository's `.git` folder can read them, **untracked files included**. Large untracked files take that much space again, so list build output in `.gitignore`.

To get back what a revert undid, list the states kept before each revert and copy a file or everything from one:

```sh
git for-each-ref refs/worktree/pi-roam-message-actions/backup
git restore --source=<commit> -- path/to/file
```

To delete everything saved in a worktree:

```sh
git for-each-ref --format='delete %(refname)' refs/worktree/pi-roam-message-actions | git update-ref --stdin
```

This needs Git 2.31 or later and a POSIX shell. On a Windows machine without one, files can't be reverted. Forking and rewinding work.

## Running commands

The block's language decides which shell runs it, whichever shell is your own:

| Block | Runs in |
| --- | --- |
| `bash`, `sh`, `shell`, `shellscript`, `console`, `shellsession`, `shell-session` | bash 5.1 or later, else zsh |
| `zsh` | zsh |
| `fish` | fish |

A terminal opens with your own shell in the conversation's folder. Run starts the block's shell in it and types nothing until that shell is in front. If it isn't there or doesn't start, nothing runs and a message says so. This matters because the same line can mean different things: `read -r line` waits for input in bash, but starts a program named `line` in fish.

- bash starts without your `.bashrc`, so your own aliases don't apply. It has the environment of your shell. An `rm` that asks first in your shell doesn't ask here.
- A block with several lines is typed as one. A command that asks for something, such as a password, waits for you.
- Where a block shows prompts (`$ npm test`), only the lines after a prompt run, not the output shown. The text of a here-document (`cat <<'EOF'`) in a script is never taken for a prompt.
- Where it isn't clear which lines are commands, there is no button: a script with a prompt further down, a prompt followed by a here-document, or a command with a `>` line right after it, which may continue the command or be its output. After a `\` at the end of a line, `> ` is a continuation. Copy what you need.
- A block with hidden control or reordering characters isn't run.
- Each block goes by its own language, also where two blocks show the same text, and inside a list or a quotation.
- Blocks with no language or another one have no button, nor do an agent's notes while it still works.
- Each press opens a new terminal. Pi Roam counts it as opened by the agent, which can read what it shows. Pi allows eight of those per session. At the limit, Run closes its own oldest terminal that is waiting at a prompt.
- Run needs Pi Roam's own Terminals plugin and a machine that can keep terminals. If a later Pi Roam changes its terminals, Run says that they don't answer. Copy the command then.

## Other plugins

Pi Roam lets one plugin draw the row under an answer. If another plugin replaces that row too, only one of them shows. Copy and Edit under your messages are not affected.

## Turning it off and updating

`pi-roam plugin off firstpick.message-actions` takes the buttons away. Forks and rewound chats stay as they are. To update an npm install, use `pi-roam plugin update npm:@firstpick/pi-roam-message-actions`.
