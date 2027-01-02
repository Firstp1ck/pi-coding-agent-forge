# Overview

A session's overview card for Pi Roam, with buttons for a terminal drawer and a right panel, after [T3 Code](https://github.com/pingdotgg/t3code).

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
opens it, and where another view covers the chat, such as Changes on a phone, it takes you back to the chat. It is also a side tab (**+ → Overview**), and ⌘K has
"Show or hide the overview".

It is there before you send anything, too: on the start screen and on a project's page, it shows the folder the session
will work in. Switch the branch, or pick or make a worktree, and the session starts there. With no folder chosen, the
card only tells you that the session gets a new, empty one.

Right-click the card to choose what it shows. Drag a block by its grip (or focus the grip and press Alt+↑/↓) to
reorder. Both are kept per browser. Everything is on by default except Machine load.

## What is on it

| Item | What it does |
| --- | --- |
| Machine | The host the conversation works on. |
| Checkout or worktree | Which one; move the session to another, or make a new one (`<repo>-worktrees/<branch>`). |
| Open in editor | Zed, VS Code, VSCodium, Cursor, Windsurf, IntelliJ or the file manager. This device only. |
| Project scripts | Saved per project; offered from `t3.json` and `package.json`. Each run opens a terminal beside the chat. |
| Branch | Switch or create. The pull request below it: checks, and **Fix**, **Resolve**, **Ready** or **Merge**. |
| Git actions | Commit and Push, Commit only, Push, Pull, create a pull request, `git init`. |
| Changes | Lines added and removed against the default branch, or the one you [compare with](#compare-with-another-branch). Hover or tab to the row for Code, Tests, Generated, Docs and Total; click to open the Changes pane. |
| Repositories | Submodules, or the repositories in a folder that is none. |
| Servers | Programs listening from below the folder; open (on the machine itself) or stop them. |
| Lineage | The session's subagents, the finished ones under **Previous agents**. Hover or tab to one for its full name, model, thinking level, and how long it has been running or why it failed; click to open it. |
| Usage limits | What is left of your Claude, Codex or Google AI subscription, by the conversation's model. |
| Context window | Tokens used of the model's window, with a mark where compaction comes. |
| Machine load | CPU, memory and disk. |

**Fix** and **Resolve** put a task into the message box; you read it and send it.

![The card with the lines behind Changes, by category](docs/screenshots/changes-dark.png)

## Compare with another branch

The Changes pane compares your branch with the default one, such as `origin/main`. To compare it with another:

1. Click **Changes** on the card.
2. Click the branch after the arrow at the top of the pane, such as **→ origin/main**.
3. Pick a local or remote branch, or type part of its name.

The pane and the card's Changes row then count from where your branch left the one you picked. Nothing is switched or merged. The choice stays with your branch until you pick **Automatic** again.

## Terminal drawer and right panel

Two buttons beside the overview's in the title bar show and hide what is open around the chat. Your tabs stay as they were.

- **Terminal drawer** (Ctrl+J, ⌘J on a Mac): the session's terminals, under the chat.
- **Right panel** (Ctrl+Alt+B, ⌘⌥B on a Mac): everything else beside the chat. With nothing open, it offers **Open a surface**. While you write in the message box, Ctrl+Alt+B does nothing: click the button instead.

A phone shows one view at a time and has neither button. There, tap **+ → Open a surface** for the same list, side chats included. The **+** of a group of tabs has it on a desktop too.

![The right panel with the list of surfaces to open](docs/screenshots/surfaces-dark.png)

Press a row or its letter:

| Surface | Key | What opens |
| --- | --- | --- |
| Browser | B | A web page from a server on this device. The arrow lists the servers running in the session's folder. |
| Terminal | T | The terminal drawer. |
| Files | F | The session's files. |
| Changes | D | The Changes pane, with your diff. |
| Pull request | P | The branch's pull request on GitHub, in a new browser tab. |
| Linked items | L | Documents, boards and other things in this session. |
| Subagents | A | The latest subagent's conversation. The arrow lists the others. |
| Side chat | S | A copy of the conversation so far, to ask something while the agent keeps working. |

A grayed-out row tells you why when you point at it.

A side chat uses the session's model, so its messages cost money like any other. It works in the same folder and can change the same files as the main chat.

## Commit and Push

1. Review the repository in **Changes**, then open **Commit and Push**. Use **Commit only** in the Git actions menu if you want to keep the commit local.
2. The commit message model defaults to **Latest GPT Luna** available to the session. Pick another model if you prefer; the card remembers your choice in this browser without changing the chat model.
3. Type a commit message, or leave it blank to have the selected model write it when you submit. If you leave it blank, changed file names and part of the tracked diff go to the provider and the request may cost money. Type a message to avoid sharing the diff.
4. Confirm **Commit and Push** to stage and commit all current changes, including untracked files, then push. If the model can't write a message, nothing is staged. If only the push fails, the card says that your commit is saved and what to do: **Pull** and then **Push** if the remote has commits you don't have, otherwise check the remote and press **Push** again.

## Before enabling usage limits

The plugin can run commands on the session machine only if you have **Use** there. **Usage limits** is opt-in: pressing **Allow** lets the plugin use your Claude Code or Codex CLI login to ask its provider for limits. It does not use your Pi Roam login for that or send the token to the browser.

Gemini models of the **Google AI Ultra plan** are the exception: their requests count against a monthly allowance that only the plan's login in Pi Roam can ask for. **Allow** uses that login, and sends it to Google alone. Antigravity has limits of its own, which Gemini sessions in Pi Roam don't use. Both show in the [Usage](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-roam-usage/README.md) plugin.

The last numbers and a scrambled account ID are stored in Pi Roam's database, so they are still there after a restart. For Claude, the plugin also looks into `~/.claude.json` for the limits Claude Code last read itself. **Stop reading the sign-in** deletes the stored numbers once nobody else uses them on that machine.

These logins expire after a while. The card then has Claude Code or Codex renew its own, so the limits keep showing. This sends nothing to a model. On Windows, run `claude` or `codex` there yourself.

If the provider can't be asked for a moment, the card keeps the last numbers and tries again by itself. Once they are older than 15 minutes, their time stands beside the subscription's name. Hover that row to see why, and when the next try is.

## Differences from T3 Code

- No automations or agent task list: Pi Roam has none to show.
- No Device surface: Pi Roam can't show a simulator or an emulator.
- The Browser shows pages of this device only and has no profiles. **Linked items** are the session's own things, not issues.
- No linked issues, script keybindings, scripts run on worktree creation, or preview URLs.
- A short card scrolls instead of folding into a compact form.

See the [technical reference](TECHNICAL.md) for configuration, privacy and limitations.
