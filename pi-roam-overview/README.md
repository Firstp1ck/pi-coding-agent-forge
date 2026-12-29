# Overview

A session's overview card for Pi Roam, after the "thread details" window of [T3 Code](https://github.com/pingdotgg/t3code).

![The card beside a session](docs/screenshots/desktop-dark.png)

## Install

Start Pi Roam first. This plugin requires Pi Roam 1.x (1.10.0 or later), not the Pi terminal agent. Once the package is published, run:

```sh
pi-roam plugin install npm:@firstpick/pi-roam-overview
```

If Pi Roam reports that npm is unavailable, see the [folder install option](TECHNICAL.md#install-from-an-npm-tarball). Before publication, run `pi-roam plugin install "$PWD"` from this package directory instead. Use only one source per plugin ID. Check **Plugins** in Pi Roam to see that Overview is loaded.

Run `pi-roam plugin off firstpick.overview` to hide the plugin.

## Use

The card is an overlay at the top right of the chat; the chat under it keeps its width. Over a wide chat it stays
open until you close it with the title bar's button. Over a narrow one (a phone, or beside an open pane) that button
opens it. It is also a side tab (**+ → Overview**), and ⌘K has
"Show or hide the overview".

Right-click the card to choose what it shows. Drag a block by its grip (or focus the grip and press Alt+↑/↓) to
reorder. Both are kept per browser. Everything is on by default except Machine load.

## What is on it

| Item | What it does |
| --- | --- |
| Machine | The host the conversation works on. |
| Checkout or worktree | Which one; move the session to another, or make a new one (`<repo>-worktrees/<branch>`). |
| Open in editor | Zed, VS Code, VSCodium, Cursor, Windsurf, IntelliJ or the file manager. This device only. |
| Project scripts | Saved per project; offered from `t3.json` and `package.json`. Runs keep a log and can be stopped. |
| Branch | Switch or create. The pull request below it: checks, and **Fix**, **Resolve**, **Ready** or **Merge**. |
| Git actions | Commit and Push, Commit only, Push, Pull, create a pull request, `git init`. |
| Changes | Lines added and removed against the default branch; opens the Changes pane. |
| Repositories | Submodules, or the repositories in a folder that is none. |
| Servers | Programs listening from below the folder; open (on the machine itself) or stop them. |
| Lineage | The session's subagents, the finished ones under **Previous agents**. |
| Usage limits | What is left of the Claude or Codex subscription's windows, by the conversation's model. |
| Context window | Tokens used of the model's window, with a mark where compaction comes. |
| Machine load | CPU, memory and disk. |

**Fix** and **Resolve** put a task into the message box; you read it and send it.

## Commit and Push

1. Review the repository in **Changes**, then open **Commit and Push**. Use **Commit only** in the Git actions menu if you want to keep the commit local.
2. The commit message model defaults to **Latest GPT Luna** available to the session. Pick another model if you prefer; the card remembers your choice in this browser without changing the chat model.
3. Type a commit message, or leave it blank to have the selected model write it when you submit. If you leave it blank, changed file names and part of the tracked diff go to the provider and the request may cost money. Type a message to avoid sharing the diff.
4. Confirm **Commit and Push** to stage and commit all current changes, including untracked files, then push. If the model can't write a message, nothing is staged. If the push fails, your local commit stays.

## Before enabling usage limits

The plugin can run commands on the session machine only if you have **Use** there. **Usage limits** is opt-in: pressing **Allow** lets the plugin use your Claude Code or Codex CLI login to ask its provider for limits. It does not use your Pi Roam login or send the token to the browser.

## Differences from T3 Code

- No automations, side chats or agent task list: Pi Roam has none to show.
- No linked issues, script keybindings, scripts run on worktree creation, or preview URLs.
- Script output shows as a log, not in a terminal.
- A short card scrolls instead of folding into a compact form.

See the [technical reference](TECHNICAL.md) for configuration, privacy and limitations.
