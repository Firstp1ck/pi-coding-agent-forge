# Pi Web UI

Use Pi or OMP in a local browser to chat about your code and review changes alongside the conversation.

[![npm version](https://img.shields.io/npm/v/%40firstpick%2Fpi-package-webui?color=cb3837&logo=npm)](https://www.npmjs.com/package/@firstpick/pi-package-webui)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Node.js 22.19+](https://img.shields.io/badge/Node.js-22.19%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Pi package](https://img.shields.io/badge/Pi-package-6c5ce7)](https://www.npmjs.com/package/@earendil-works/pi-coding-agent)

**[Quick start](#quick-start)** · [Standalone launcher](#standalone-launcher) · [Use OMP](#use-omp) · [Troubleshooting](TECHNICAL.md#troubleshooting)

## What you can do

- Run several conversations at once, compare two side by side, and reopen saved Pi threads in their original folders.
- Follow replies as they stream in, with syntax highlighting for code. Steer a running task or queue a follow-up.
- In an active thread, paste images, attach files, or type `@` to point Pi to a project file.
- Choose a model and thinking effort for each thread. Check how much of your provider allowance remains.
- Review diffs, switch branches, or open a separate working copy with a Git worktree.

## Quick start

You’ll need Node.js 22.19 or newer, a configured [Pi coding agent](https://www.npmjs.com/package/@earendil-works/pi-coding-agent), and a modern browser.

> [!WARNING]
> Anyone with access to the Web UI can see saved session details and use your agent’s permissions to read files, change them, or run commands. Keep the default local address (`127.0.0.1`). Never expose the Web UI directly to an untrusted network.

### Install into Pi

Install the package from your terminal.

```bash
pi install npm:@firstpick/pi-package-webui
```

Restart Pi and start the Web UI from the Pi prompt.

```text
/webui-start
```

Your browser usually opens automatically. Otherwise, open the address Pi prints, typically <http://127.0.0.1:31415/>. Run `/webui-status` in Pi to check the address or `/webui-status detailed` if a thread won’t reconnect.

### Your first session

1. When **Choose your desktop layout** appears, select **Use Compact** to follow this example. **Use Classic** puts the Control Deck beside your chat. You can [switch layouts later](TECHNICAL.md#compact-desktop-preview).
2. On **Start a conversation**, choose **Open workspace** and pick a project with a `README.md` in its top folder. Check the folder, model, and effort in the footer. Pi starts the thread when you send your first message.
3. Ask Pi to check the project’s setup instructions.

   > Read README.md. What’s the first command a new user should run, and what should they see if it works? Flag anything the guide leaves unclear. Don’t run commands or change files.

4. Open **Inspector → Project → Files** and select `README.md` to compare Pi’s answer with the instructions. Select a passage in the reply and choose [**Cite**](TECHNICAL.md#cite-an-assistant-reply) to ask about it.

On Windows, enter `C:/` or `D:/project` in the folder picker. From a drive root, **Parent** opens **This PC** so you can switch drives.

**No project handy?** Leave [**No Project**](TECHNICAL.md#no-project-conversations) selected and ask a question. Your first message creates a folder for that conversation. Files stay there after you close the thread. Pi still has its usual permissions.

## Main Window

![Compact layout with three threads, a conversation about filtering trails, and the changed source and test files in the Inspector](images/compact/main-window.png)

In this sample project, Pi has added a trail filter and one test. The next prompt asks Pi to cover two more cases. To try a different approach, choose [**Fork from here**](TECHNICAL.md#fork-from-a-completed-answer) on a reply. Use the split button to compare both threads.

## Feature gallery

### Check the workspace

![Overview showing the trail project, two changed files, model, context use, and running work](images/compact/overview.png)

Open **Overview** to check the folder and branch before sending a prompt. Under **Provider limits**, the bar shows usage and the line shows elapsed time. If you’ve used 70% halfway through the week, you’re ahead of pace.

For [Codex usage](TECHNICAL.md#codex-subscription-usage), check the account shown. The Codex CLI and Pi can use different accounts. The optional [Ultrafast mode](TECHNICAL.md#codex-subscription-fast-mode) costs more.

### Steer a run or queue the next task

![Activity showing one instruction to preserve trail order and two follow-ups to add a test and run the suite](images/compact/queues.png)

Choose **Steer run** to add a constraint while Pi works. Choose **Queue message** or press `Alt+Enter` to wait until it finishes. Review pending messages in **Inspector → Activity → Queues**. Hold `Esc` for about a second to abort active work.

### Review the changes

![Git Changes showing the new test and the filter implementation in separate diffs](images/compact/git-diff.png)

Open **Overview → Changes** and pick a file. If you staged only part of it, compare **Staged** with **Unstaged** to see what the commit would include. The [Git panel](TECHNICAL.md#git-panel) works without a companion package.

<details>
<summary>More screenshots from the Compact layout</summary>

- [Folder picker](images/compact/folder-picker.png) · [Settings](images/compact/settings.png) · [Model shortcuts](images/compact/scoped-models.png) · [Thinking effort](images/compact/thinking-effort.png)
- [Tools](images/compact/tools-setup.png) · [Skills](images/compact/skills-setup.png) · [App runners](images/compact/app-runners.png) · [Branches and worktrees](images/compact/git-branches.png) · [Codex usage](images/compact/codex-usage.png)
- [Optional features](images/compact/features.png) · [Guided Git](images/compact/guided-git.png) · [Side questions](images/compact/btw.png) · [Pi stats](images/compact/pi-stats.png)

</details>

## Pick up where you left off

- **Working** lists active threads. Check **Inbox** for **Input needed** or open **Attention** to review pending decisions.
- Choose **New thread** and pick a folder. If you type a message and switch away before sending it, this browser saves the text and folder as a **Draft** in Inbox. Closing the draft discards it.
- Choose **Settle** to put an idle thread away. After a restart, look in **Settled** for saved Pi threads. Select a title to reopen it or **Unsettle** to move it back. You can draft a reply while **Loading conversation history…** appears.
- Use **Stop** to end managed sessions. A [Web UI restart](TECHNICAL.md#session-continuity) normally keeps them running.

## Tools and settings

Press `Ctrl/Cmd+K` for **All tools** in Compact. Try asking “Use medium thinking for new sessions. Keep my current model.” [Settings changed in chat](TECHNICAL.md#settings-in-chat) apply across projects. Changing the default model requires confirmation.

- **Files** lets you edit text, preview Markdown, and view PNG, JPEG, GIF, WebP, and AVIF images. [App runners](TECHNICAL.md#app-runners) show live output from project commands.
- The [**Subagents** panel](TECHNICAL.md#subagent-observability) groups each workflow under a collapsible heading. When agents exchange messages, one compact tag per conversation appears beneath the composer. Select it to [read the exchange](TECHNICAL.md#agent-conversation-viewer).
- **Tools and skills** can apply to a [session, model, or all sessions](TECHNICAL.md#tool-and-skill-scopes). Only select trusted [append-system prompts](TECHNICAL.md#append-system-prompt-selection). Linked files can come from outside your project and change Pi’s instructions across projects.

### Optional features

Open **Settings → Features** in Compact or **Optional features** in Classic to add Pi stats, voice, or `/btw` side questions. The **TUI Skills command** and **TUI Tools command** rows offer **Setup** when loaded.

The [feature list](TECHNICAL.md#optional-features) shows how each package affects Pi’s instructions. `+` adds text to the initial system prompt, `+...` can add text while a session is running, and `-` means no measured system-prompt text.

### Guided Git

For guided staging, commits, pushes, and pull requests, install `@firstpick/pi-extension-git-guided-workflow` and run [`/git-guided-workflow`](TECHNICAL.md#guided-git-launcher). Check repository visibility before confirming publication.

[Guided Git Setup](TECHNICAL.md#guided-git-generation-profiles) lets you choose a fallback model and its own reasoning effort. If message generation fails, Guided Git tries the fallback once. **This can send the full staged diff to another provider and nearly double the cost.** Cancellation, Git errors, and a stopped Pi process do not trigger fallback.

## Standalone launcher

To launch from your shell without opening Pi first, install the launcher globally. Pi must still be installed and configured.

```bash
npm install -g @firstpick/pi-package-webui
pi-webui
```

A fresh launch opens **No Project**. To start in a specific folder, use `pi-webui --cwd ~/src/my-project` or `/webui-start --cwd ~/src/my-project` from Pi.

## Use OMP

Configure OMP’s models and credentials, keep Node.js on your `PATH`, and install the plugin.

```bash
omp plugin install @firstpick/pi-package-webui
```

Restart OMP, run `/webui-start --no-open`, and open the printed address. With the standalone launcher, use `pi-webui --agent omp`. Pi and OMP keep separate sessions but share Web UI defaults. See [OMP compatibility](TECHNICAL.md#omp-backend) for limitations.

## Keep it private

For another device on a trusted network, use [Remote Web UI](TECHNICAL.md#remote-access) and enable PIN protection. Everyone with access shares the agent’s permissions. Close network access when you finish. For a reverse proxy, check [allowed host names](TECHNICAL.md#allowed-host-names).

## Updates

From localhost, open **Updates**. Selecting **Pi and extensions + WebUI**, **WebUI only**, or **Pi only** starts the update immediately. Package scripts run with your current permissions. Updates have no automatic rollback. Restart Web UI to load changes.

Before downgrading, stop Web UI and back up `~/.pi/webui/settings.json`. Older versions can overwrite your Control Deck layout. [Re-upgrade before restoring the backup](TECHNICAL.md#backup-restore-and-downgrade-rollback).

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for commands, [keyboard shortcuts](TECHNICAL.md#keyboard-shortcuts), [mobile layouts](TECHNICAL.md#mobile-layout), and troubleshooting. For integrations, see [managed startup](TECHNICAL.md#managed-startup-and-retained-sessions) and the [contributor guide](DEVELOPMENT.md#managed-startup-api).

[MIT license](LICENSE) · [Report a security concern privately](https://github.com/Firstp1ck/pi-coding-agent-forge/security/policy)
