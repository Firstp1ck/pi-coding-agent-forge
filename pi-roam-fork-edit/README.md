# Fork & Edit

Fork a session from any of the agent's answers, or go back to one of your messages and edit it. It brings T3 Code's "Fork from this response" and "Edit from here" to Pi Roam.

![The pencil under a message and the fork button under an answer](docs/screenshots/buttons-dark.png)

## What you can do

- **Fork from this response:** open a new session that holds the conversation up to that answer. The old session stays as it is.
- **Edit from here:** rewind the chat to before one of your messages. Your words and attachments return to the composer.
- **Revert files too:** in a separate Git worktree, also put the files back to how they were before that message.

## Install

Start Pi Roam first. This plugin requires Pi Roam 1.x (1.10.0 or later), not the Pi terminal agent. Once the package is published, run:

```sh
pi-roam plugin install npm:@firstpick/pi-roam-fork-edit
```

Before publication, run `pi-roam plugin install "$PWD"` from this package directory instead. Use only one source per plugin ID. Check **Plugins** in Pi Roam to see that Fork & Edit is loaded.

## How to use it

**To fork,** press the branch icon under an answer, between Copy and Quote. The new session opens at once. It is named after the old one with "fork" at the end and works in the same folder with the same model.

![The fork button](docs/screenshots/fork-dark.png)

**To edit,** point at one of your own messages and press the pencil under it. On a touch screen the pencil always shows. Then choose:

- **Revert and keep changes** rewinds the chat and leaves your files alone.
- **Revert files too** rewinds the chat and the files.
- **Cancel** changes nothing.

![The dialog of Edit from here](docs/screenshots/dialog-dark.png)

Your message is then in the composer. If you had a draft there, it follows the message. Nothing runs until you send.

![The pencil](docs/screenshots/edit-dark.png)

## Before you start

- **"Revert files too" also undoes your own edits** made since that message. The dialog says how many files will change, and the state before the revert is kept in Git.
- It works only in a separate Git worktree, not in a project's main folder, and only for messages sent while the plugin was on. The dialog says why when it isn't available.
- A fork and its first session share one folder. If both change files there, they change the same files.
- A rewind moves everyone in the session, not only you.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for permissions, what a fork contains, how files are saved and restored, and troubleshooting.
