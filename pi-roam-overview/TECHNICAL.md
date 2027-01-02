# Technical reference: Overview

[Back to README](README.md)

## Who sees it and what it runs

Every read and action runs on the session's machine as the person looking, and needs **Use** on that machine there
(the card runs commands, so watching is not enough). Agents get nothing from this plugin.

The machine needs `git`; `gh`, signed in, for pull requests; `ss` and `/proc` (Linux) for servers and machine load.

**Usage limits** read the sign-in of Claude Code (`~/.claude/.credentials.json`) or Codex (`~/.codex/auth.json`) on
the machine, not the model provider's login in Pi, and only after you press **Allow**. The token is sent from that
machine to its own provider and is never stored or sent to the page. If that account differs from the one Pi uses,
the numbers are the other account's.

**Google AI** shows for a session whose model comes from the provider **Google AI Ultra plan**, and uses that provider's
login in Pi Roam. It is the one allowance all apps and models of the plan share, and starts again each month. Google
counts Antigravity and its other apps separately. To see it you need **Configure** on the session, as for a commit
message, besides **Use** on its machine. Gemini by API key has no such allowance, so nothing shows. Neither does the
start screen, since only a session can use the login. Sign the provider in with another Google account, and the last
numbers can be the earlier account's for up to two minutes, or longer while Google can't be asked.

While a card shows them, Claude's numbers are read every 5 minutes, Codex's every minute and Google's every 2, however
many cards are open. A limit whose reset time passes is asked for at once. Pi Roam's database keeps the last numbers and the wait after a
failure, so both outlast a restart. It holds no token and no readable account name or ID, only a hash.

For Claude, Overview also looks into `~/.claude.json`, where Claude Code keeps the limits it last read itself. It takes
them when they are newer than its own and belong to the same account and organization, and then asks Anthropic later. An
older Claude Code may not keep them; nothing else changes then. Right after you change the organization within one
account while no card is open, they can still be the earlier organization's until Claude Code reads them again.

When a read fails, the card keeps showing the last numbers. Once they are 15 minutes old, their time stands beside
the subscription's name; the tooltip of that row always tells the time, the reason and the next try. Without kept numbers,
the card says when it tries again, or what you have to do. It retries by these rules:

- After "too many requests" (429), Overview waits as long as the provider asks, at least 30 seconds and at most a week.
  If it doesn't say, the wait for Claude is 2 minutes, then 4, 8 and at most 10. For Codex it is 1 minute, then longer
  each time, up to 30 minutes. A login the provider refuses (401 or 403) waits as Codex does, but a new login is tried at
  once. Waits the provider didn't name are up to a tenth longer, chosen at random.
- After any other failure it asks again after 10 seconds, then less often, down to every 5 minutes, unless the provider
  names a time.
- These waits are for one account: another one you sign in with is asked at once.
- Kept numbers of a limit whose reset time has passed are left out until new ones arrive. All numbers go when you sign
  out or the login on the machine is another account's, and the stored ones when the last person who allowed them on a
  machine presses **Stop reading the sign-in** (for Google **Stop asking for the allowance**). An open card notices each of these at its next look, within a
  minute.

The sign-ins expire, Claude Code's after some hours and Codex's after some days. The program then renews its own: the
card runs `claude auth status` in `~/.claude`, or `codex app-server` for some seconds in `~/.codex`. Neither sends a
prompt to a model. Codex also contacts its other services then, as at any start. A folder `.pi-roam-renewing` is in
`~/.codex` meanwhile, so that no two renewals run at once. It happens only while the
card asks for the limits and only when the sign-in has expired. Closing the page or losing the connection to the
machine doesn't stop a renewal that has begun. Shutting down the machine or stopping the Pi service in that moment
can, and you may then have to sign in to that program again. After a failed one the card waits 1 minute, then longer
each time, up to 30 minutes. A sign-in you renew yourself is used at the next look, within a minute.

- **claude (or codex) was not found:** install it on the machine, or put it on the `PATH`, `~/.local/bin`,
  `~/.npm-global/bin` or `/usr/local/bin`.
- **run claude (or codex) on the machine to renew it:** the card doesn't renew on Windows, nor on a machine that has
  neither `setsid` nor `perl`. Run the program there.
- **not signed in:** run the program there and sign in again.

Sign-ins are read only from `~/.claude/.credentials.json` and `~/.codex/auth.json`: one kept in a system keyring or another
folder isn't found.

## Before the first message

The card on the start screen acts on the folder shown above the message box, at once and for real: a branch you switch
or a commit you make there stays, whether or not you send a message. It needs **Use** on the machine at the place the
session will be made in.

- Picking or making a worktree changes the folder for the session you are about to start, not the project's own folder.
- Project scripts run in the background with a log on the card, since there is no session to open a terminal in. They keep
  running when you send the message.
- Write commit messages yourself. A model can write them once the session has started.
- Usage limits follow the model picked under the message box.
- Lineage, the context window, the terminal drawer and the right panel need a session. Changes shows its line counts but
  opens nothing.

The card stays open where it fits beside the message box. In a narrower window its button opens it. On a project's page
that button is at the top right of the page instead of in the title bar.

## Terminal drawer and right panel

The buttons and keys work where Pi Roam shows views side by side. On a phone, which shows one view at a time, they aren't there; use the tabs, and **+ → Open a surface** for the list with **Side chat**. What you pick there takes the list's place. ⌘K has **Toggle terminal drawer** and **Toggle right panel** where the buttons are, and **Open a surface** on a phone too. You can change the keys there as for any command.

- While you type in a terminal, Ctrl+J goes to the terminal, as Pi Roam does with every key that types a control character. Click the button instead, or give the command another key. On a Mac, ⌘J works there too.
- While you write in the message box, Ctrl+Alt+B does nothing. Pi Roam's message box takes Ctrl+B, which would make text bold elsewhere, and takes it with Alt as well. Click the button, pick **Toggle right panel** in ⌘K, or give the command another key.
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

The breakdown uses the same comparison as the Changes row: from where the current branch split from the default branch or the one you picked, or just uncommitted changes when no base is found. It includes up to 500 untracked files. Binary files don't add to the line counts.

The categories are estimates based on file names and folders. For example, lockfiles and build output count as **Generated**, test files as **Tests**, and Markdown files as **Docs**. **Code** includes anything that doesn't match the other categories. For a rename, the new path determines the category.

## Compare with another branch

The branch you pick in the Changes pane is kept in the repository's own Git configuration, as `branch.<your branch>.pi-roam-base`. This means:

- Each branch has its own choice. It applies in every session and worktree that has the branch checked out, and to everyone who uses them. Git removes it when you delete the branch and moves it when you rename the branch.
- You need **Use** on the machine to pick one. Others see the choice but can't change it.
- It changes only what Changes shows, also for the agent's review comments. Pull requests, pushes and pulls work as before.

**Automatic** is the remote's default branch, else the first of `origin/main`, `origin/master`, `main` and `master` that exists. Overview also uses it when the branch you picked is gone.

- Remote branches are listed as of your last fetch.
- With no branch checked out (a detached head), there is nothing to pick.
- A branch that shares no history with yours is refused.
- If you merged the other branch into yours, **Branch** in the pane can also show what that merge brought in. Pi Roam counts from before your oldest commit there. The card's Changes row leaves it out, so the two can differ.

If another open page still shows the old comparison, press **Refresh** in its Changes pane.

## Commit messages and pushing

When you submit **Commit and Push** or **Commit only** with an empty message, Overview generates the message and uses it for the commit without a separate preview. Generating needs **Configure** on the session and **Use** on its machine. It sends names of changed files and a limited patch of tracked changes to the selected model provider and may cost money. It does not send untracked file contents or binary diffs. Before the first commit, only changed paths are sent. **Latest GPT Luna** tracks the newest general-purpose Luna the session can use; Overview never replaces an unavailable saved model automatically.

If generation fails, including when Overview cannot safely read the patch, nothing is staged or committed. You can enter your own message or choose another model. A message you type skips the model request entirely.

**Commit and Push** is available on a named branch with a remote when the local checkout is not known to be behind its upstream. It stages all changes, including untracked files, and runs Git with the machine's configured push destination, refspecs, and hooks. When `push.autoSetupRemote` is unset, Overview enables it for the push so Git can set up tracking on first publication. Pending local commits may be pushed too. Avoid switching branches or making another commit in the same worktree while it runs. If the commit fails after staging, your changes remain staged. If the push fails or cannot be confirmed, your commit is saved locally all the same: the form closes, and the foot of the card says what happened. Check the remote, then use **Push** to retry.

If the remote refuses a push because it has commits you don't have, Overview fetches them, so that **Pull** becomes available. It never pulls or forces by itself. If the fetch fails too, the card says so, and **Push** tries both again. Where your branch pushes to another place than it pulls from, such as a fork, **Pull** wouldn't help, so nothing is fetched: bring the two together in a terminal. **Commit only** works without a remote.

## Pulling

**Pull** fetches, then brings the remote branch's commits into yours. If you have commits of your own, it makes a merge commit, and **Push** then sends your commits and the merge.

- Your Git configuration decides where it says something: with `pull.rebase` your commits are put on top of the remote's instead, and with `pull.ff` set to `only` a branch with commits of its own isn't pulled.
- If both sides changed the same lines, Overview undoes the pull and names the files. Your branch is as it was. Run `git pull` in a terminal to resolve the conflicts, or ask the agent to.
- Uncommitted changes stay. If the pull would overwrite them, Git refuses it, and you can commit them first.
- A merge you have already started yourself is left alone.

The number beside **Pull** is from the last fetch, so a pull can bring more.

## Provider and tool availability

Pull request actions require `gh` authentication on the session machine. With a different CLI sign-in from Pi Roam, usage limits of Claude and Codex will show the CLI account's limits. Do not press **Allow** if you do not want the host to send the token to its provider. Linux-only panels need `ss` and `/proc`; an unavailable panel does not stop the rest of the card.

## Install from an npm tarball

If the running Pi Roam cannot find npm, use the npm CLI on the Pi Roam host to download the published package and register the extracted folder. Keep that folder: Pi Roam runs the plugin from there and does not manage updates for it.

```sh
base="$HOME/.local/share/pi-roam-plugins"
mkdir -p "$base"
plugin_dir=$(mktemp -d "$base/pi-roam-overview.XXXXXX")
artifact=$(npm pack --silent --pack-destination "$plugin_dir" @firstpick/pi-roam-overview)
tar -xzf "$plugin_dir/$artifact" --strip-components=1 -C "$plugin_dir"
npm install --prefix "$plugin_dir" --omit=dev --legacy-peer-deps --ignore-scripts
pi-roam plugin install "$plugin_dir"
```

To replace this copy later, remove the old folder source in **Plugins** before installing the new one. This keeps plugin data but avoids loading the same ID from two locations.

See the [development guide](DEVELOPMENT.md) for contributor setup and validation.
