# Technical reference: Overview

[Back to README](README.md)

## Who sees it and what it runs

Every read and action runs on the session's machine as the person looking, and needs **Use** on that machine there
(the card runs commands, so watching is not enough). Agents get nothing from this plugin.

The machine needs `git`; `gh`, signed in, for pull requests; `ss` and `/proc` (Linux) for servers and machine load.

**Usage limits** read the sign-in of Claude Code (`~/.claude/.credentials.json`) or Codex (`~/.codex/auth.json`) on
the machine, not the model provider's login in Pi, and only after you press **Allow**. The token is sent from that
machine to its own provider and is never stored, refreshed or sent to the page. If that account differs from the
one Pi uses, the numbers are the other account's.

## Terminal drawer and right panel

The buttons and keys work where Pi Roam shows views side by side. On a phone, which shows one view at a time, they aren't there; use the tabs. ⌘K has **Toggle terminal drawer**, **Toggle right panel** and **Open a surface** too, and you can change the keys there as for any command.

- While you type in a terminal, Ctrl+J goes to the terminal, as Pi Roam does with every key that types a control character. Click the button instead, or give the command another key. On a Mac, ⌘J works there too.
- What you hide is kept per session and browser. A hidden terminal keeps running. A page in the Browser loads again when you show it.
- Opening a view of a hidden part, by you or by an agent, shows the part again.
- The drawer is the Terminals tab. Other views open in the right panel, unless you add them with the drawer's own **+**. If the Terminals tab shares a group with other tabs, the group counts as the right panel, and the drawer's button shows and hides only the Terminals tab.

**Browser** opens `http` addresses at `localhost` and `127.0.0.1`, and only when you use Pi Roam on the device it runs on, at one of these addresses. To allow this, the plugin permits Pi Roam's page to embed pages from any port of these two addresses, and from nowhere else. An embedded page can't read Pi Roam's page or take you away from it. A server that forbids embedding stays blank: use **Open in a browser tab**. The address bar shows what you opened, not where you went by links. The page's address names what the Browser shows, so a link to the session can too. An address you haven't opened yourself in this browser loads only after you press **Open**.

**Side chat** works like the one the Cite plugin opens, without a quote. You don't need Cite for it. It needs **Send** and **Configure** on the session.

- It starts with the conversation up to the last finished turn, and with its model and tools. During the very first turn it starts empty.
- Nothing goes to the model before your first message. That message sends the copied conversation along.
- It is listed with the session's subagents, where you can archive it.
- It never gets more tools than the main conversation has when you open it, and no tool runs in it until that is checked. If the check fails, it goes to the archived subagents and never runs a tool.
- What you discuss there isn't reported to the main agent. The main agent can write to it as to any subagent, and gets the answer to such a message.

## Project scripts

A script runs in a new terminal of the session, in Pi Roam's Terminals pane, in the folder the session works in. It starts at once. You can type into the terminal, stop the script with Ctrl+C and close the terminal there.

- It runs in bash 5.1 or later, else in zsh, whichever shell is your own. bash starts without your `.bashrc`, so your aliases don't apply. It has the environment of your own shell.
- Pi Roam counts the terminal as opened by the agent, which can read what it shows. Pi allows eight of those per session. At the limit, Overview closes its own oldest terminal that waits at a prompt.
- A script with hidden control or reordering characters isn't run.
- Where no such shell is there, or a later Pi Roam changes its terminals, the script runs in the background as in version 0.1.0. The card then lists it with **Log** and **Stop**. Runs started before the update stay listed the same way.

## Changes breakdown

The breakdown uses the same comparison as the Changes row: from where the current branch split from the default branch, or just uncommitted changes when no base is found. It includes up to 500 untracked files. Binary files don't add to the line counts.

The categories are estimates based on file names and folders. For example, lockfiles and build output count as **Generated**, test files as **Tests**, and Markdown files as **Docs**. **Code** includes anything that doesn't match the other categories. For a rename, the new path determines the category.

## Commit messages and pushing

When you submit **Commit and Push** or **Commit only** with an empty message, Overview generates the message and uses it for the commit without a separate preview. Generating needs **Configure** on the session and **Use** on its machine. It sends names of changed files and a limited patch of tracked changes to the selected model provider and may cost money. It does not send untracked file contents or binary diffs. Before the first commit, only changed paths are sent. **Latest GPT Luna** tracks the newest general-purpose Luna the session can use; Overview never replaces an unavailable saved model automatically.

If generation fails, including when Overview cannot safely read the patch, nothing is staged or committed. You can enter your own message or choose another model. A message you type skips the model request entirely.

**Commit and Push** is available on a named branch with a remote when the local checkout is not known to be behind its upstream. It stages all changes, including untracked files, and runs Git with the machine's configured push destination, refspecs, and hooks. When `push.autoSetupRemote` is unset, Overview enables it for the push so Git can set up tracking on first publication. Pending local commits may be pushed too. Avoid switching branches or making another commit in the same worktree while it runs. If the commit fails after staging, your changes remain staged. If the push fails or cannot be confirmed, your commit stays local; check the remote before using **Push** to retry. **Commit only** works without a remote.

## Provider and tool availability

Pull request actions require `gh` authentication on the session machine. With a different CLI sign-in from Pi Roam, usage limits will show the CLI account's limits. Do not press **Allow** if you do not want the host to send the token to its provider. Linux-only panels need `ss` and `/proc`; an unavailable panel does not stop the rest of the card.

## Install from an npm tarball

If the running Pi Roam cannot find npm, use the npm CLI on the Pi Roam host to download the published package and register the extracted folder. Keep that folder: Pi Roam runs the plugin from there and does not manage updates for it.

```sh
base="$HOME/.local/share/pi-roam-plugins"
mkdir -p "$base"
plugin_dir=$(mktemp -d "$base/pi-roam-overview.XXXXXX")
artifact=$(npm pack --silent --pack-destination "$plugin_dir" @firstpick/pi-roam-overview)
tar -xzf "$plugin_dir/$artifact" --strip-components=1 -C "$plugin_dir"
pi-roam plugin install "$plugin_dir"
```

To replace this copy later, remove the old folder source in **Plugins** before installing the new one. This keeps plugin data but avoids loading the same ID from two locations.

See the [development guide](DEVELOPMENT.md) for contributor setup and validation.
