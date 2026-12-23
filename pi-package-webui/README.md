# Pi Web UI

<p align="center">
  <img src="public/icon-192.png" alt="Pi Web UI logo" width="128" height="128" />
</p>

[![npm version](https://img.shields.io/npm/v/%40firstpick%2Fpi-package-webui?color=cb3837&logo=npm)](https://www.npmjs.com/package/@firstpick/pi-package-webui)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Node.js 22.19+](https://img.shields.io/badge/Node.js-22.19%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Pi package](https://img.shields.io/badge/Pi-package-6c5ce7)](https://www.npmjs.com/package/@earendil-works/pi-coding-agent)

[![Repository activity for all packages in Pi Coding Agent Forge](https://oss-health-monitor.vercel.app/api/badge/Firstp1ck/pi-coding-agent-forge)](https://github.com/Firstp1ck/pi-coding-agent-forge/commits/main/ "Activity across all packages in Pi Coding Agent Forge")

Use Pi or OMP in a local browser to chat about your code and review changes alongside the conversation.

**[Quick start](#quick-start)** · [General usage](#general-usage) · [Feature gallery](#feature-gallery) · [Troubleshooting](TECHNICAL.md#troubleshooting)

## Community

<p align="center">
  <a href="https://github.com/Firstp1ck/pi-coding-agent-forge/issues/new">Report a bug</a> ·
  <a href="https://github.com/Firstp1ck/pi-coding-agent-forge/discussions/categories/ideas">Share an idea</a> ·
  <a href="https://github.com/Firstp1ck/pi-coding-agent-forge/discussions/categories/q-a">Ask a question</a>
</p>

Mention Pi Web UI and include your browser, agent, and the steps that led to the problem. Remove private paths and conversation details. [Report security concerns privately](https://github.com/Firstp1ck/pi-coding-agent-forge/security/policy).

## Supported platforms

| Component | Requirements and compatibility |
| --- | --- |
| Agent | [Pi](https://www.npmjs.com/package/@earendil-works/pi-coding-agent) by default, or [OMP](TECHNICAL.md#omp-backend) (tested with 19.2.1 on Linux) |
| Runtime | Node.js 22.19 or newer on the machine running the agent |
| Browser | A modern browser. The [Compact desktop layout](TECHNICAL.md#compact-desktop-preview) was tested in Chromium on Linux. |
| Interface | English, with separate [phone and tablet layouts](TECHNICAL.md#mobile-layout) |

## What you can do

- Run several conversations at once, compare two side by side, and reopen saved Pi threads in their original folders.
- Follow streaming replies, steer a running task, or queue a follow-up.
- Paste images, attach files, or type `@` to point Pi to a project file.
- Choose models and thinking effort, save a model shortlist, and check your provider allowance.
- Go back to an earlier message, edit it, and continue in the same thread or in a new fork.
- Review diffs, switch branches, or open a separate working copy with a Git worktree.

## Quick start

Configure your agent’s model and credentials, then choose **one** way to start the Web UI. Start [inside Pi](#install-into-pi), [from your shell](#standalone-launcher), or [inside OMP](#use-omp).

> [!WARNING]
> Anyone with access to the Web UI can see saved session details and use your agent’s permissions to read files, change them, or run commands. Keep the default local address (`127.0.0.1`). Never expose the Web UI directly to an untrusted network.

### Install into Pi

If you already use Pi in a terminal, install the package from your shell.

```bash
pi install npm:@firstpick/pi-package-webui
```

Restart Pi and enter this command at the Pi prompt.

```text
/webui-start
```

Your browser usually opens automatically. Run `/webui-status` in Pi to check the address or `/webui-status detailed` if a thread won’t reconnect.

### Standalone launcher

To start from your shell without opening Pi first, install the launcher globally. It still uses your installed agent.

```bash
npm install -g @firstpick/pi-package-webui
pi-webui
```

The launcher uses Pi by default. Run `pi-webui --agent omp` to use OMP instead.

### Use OMP

If you prefer to start from inside OMP, install the plugin from your shell.

```bash
omp plugin install @firstpick/pi-package-webui
```

Restart OMP and run `/webui-start --no-open`. Pi and OMP keep separate sessions but share Web UI defaults. See [OMP compatibility](TECHNICAL.md#omp-backend) for limitations.

### Your first session

Open the printed address, usually <http://127.0.0.1:31415/>, if the browser hasn’t opened yet.

1. When **Choose your desktop layout** appears, select **Use Compact** to follow this example. **Use Classic** puts the Control Deck beside your chat. You can [switch layouts later](TECHNICAL.md#compact-desktop-preview).
2. On **Start a conversation**, choose **Open workspace** and pick a project with a `README.md` in its top folder. Check the folder, model, and effort in the footer. Your first message starts the thread.
3. Ask your agent to check the project’s setup instructions.

   > Read README.md. What’s the first command a new user should run, and what should they see if it works? Flag anything the guide leaves unclear. Don’t run commands or change files.

4. Open **Inspector → Project → Files** and select `README.md` to compare the answer with the instructions. Select a passage in the reply and choose [**Cite**](TECHNICAL.md#cite-an-assistant-reply) to ask about it.

On Windows, enter `C:/` or `D:/project` in the folder picker. From a drive root, **Parent** opens **This PC** so you can switch drives.

**No project handy?** Leave [**No Project**](TECHNICAL.md#no-project-conversations) selected and ask a question. Your first message creates a folder for that conversation. Files stay there after you close the thread. Pi still has its usual permissions.

## General usage

### Manage threads and drafts

To open a project directly, run `/webui-start --cwd ~/src/my-project` in Pi or `pi-webui --cwd ~/src/my-project` in your shell.

- The top of the compact sidebar lists threads that need you, finished threads, blank terminals and drafts. **Working** and **Settled** stay at the bottom. Open **Attention** to review pending decisions.
- Right-click a thread, long-press it on a touch screen, or press `Shift+F10` to see its actions: **Pin**, **Rename…**, **Settle**, **Unsettle**, **Close terminal**, **Delete session…** and more.
- With persistent Pi sessions, the Web UI server saves the active workspace's pins, pin order, and settled placement and shares them with authorized remote clients, including phones. Pin a thread on desktop and it appears pinned on your phone; settle it from your phone and desktop moves it to **Settled** with the pin cleared. Both devices remember the result after a Web UI restart.
- Choose **Unsettle** on a closed **Saved** thread to move it back to the top list without starting Pi. Select its title when you want to reopen it in its original folder. You can keep reading or drafting a reply while **Loading conversation history…** appears above the footer.
- Choose **New thread** and pick a folder. If you type a message and switch away before sending it, this browser saves the text and folder as a **Draft**. **Discard draft…** removes it.
- Choose **New session** or type `/new` in a Pi project thread to open a fresh conversation in a separate thread for the same folder, leaving the current thread open and unchanged. In a **No Project** thread, both actions always open a separate thread in a fresh folder, including with OMP. In an OMP project thread, **New session** and `/new` still replace the active thread in place.
- Open the **Workspaces** menu in thread navigation. Choose **Save workspace** to capture the active workspace's open threads, saved unsettled rows, pins, and layout by name. When you switch through **Load workspace**, Web UI saves unsaved outgoing changes to **Automatic draft** first, tells you where to find it, and leaves shared **Settled** history untouched. Load **Automatic draft** to get those threads and choices back.
- **Close terminal** stops Pi but keeps the conversation. It moves to **Settled** with a **Saved** label. Select it to reopen it in its original folder.
- **Delete session…** removes the saved conversation, even while it is working. Check the dialog first: it names the thread and folder and says what will be stopped.
- In **Rename…**, type a title or choose **Suggest with AI**. Nothing is sent until you choose it, and only **Save** changes the title.
- Sidebar sync never shares ordinary thread switching, section collapse state, scroll position, unsent composer text, standalone drafts, draft titles, or draft pins. **Save workspace** and **Load workspace** share and restore the saved workspace's active thread across connected browsers, and workspace requests may send only boolean flags showing whether local drafts exist or changed, never draft text or titles. See [Session sidebar organization](TECHNICAL.md#session-sidebar-organization) and [Saved workspaces](TECHNICAL.md#saved-workspaces).
- Use **Stop** to end managed sessions. A [Web UI restart](TECHNICAL.md#session-continuity) normally keeps them running.

### Tools and settings

In Compact, click the **Settings** gear to open a popup over your workspace. Press `Esc`, click outside the popup, or select **×** to return to your work.

Press `Ctrl/Cmd+K` for **All tools** in Compact. Try asking “Use medium thinking for new sessions. Keep my current model.” [Settings changed in chat](TECHNICAL.md#settings-in-chat) apply across projects. Changing the default model requires confirmation.

- **Files** lets you edit text, preview Markdown, and view PNG, JPEG, GIF, WebP, and AVIF images. Select the magnifying glass in the file viewer to search the open file. Fenced code blocks in replies and Markdown previews use [syntax highlighting](TECHNICAL.md#code-block-syntax-highlighting) that follows your active theme. [App runners](TECHNICAL.md#app-runners) show live output from project commands. If none are detected, choose **Configure runners** in **Project → Runners**.
- The [**Subagents** panel](TECHNICAL.md#subagent-observability) groups each workflow under a collapsible heading. When agents exchange messages, one compact tag per conversation appears beneath the composer. Select it to [read the exchange](TECHNICAL.md#agent-conversation-viewer).
- **Scoped models** saves the models the footer offers and `Ctrl/Cmd+P` cycles through. Open it with `/scoped-models`, **Settings → Models and resources → Model cycling**, or **Edit scoped models…** in the footer picker. It writes Pi's `enabledModels` in your Global or Project settings. The Web UI footer and `Ctrl/Cmd+P` use a saved list right away; Pi's own model cycling picks it up the next time a session starts. See [Scoped models](TECHNICAL.md#scoped-models).
- **Tools and skills** can apply to a [session, model, or all sessions](TECHNICAL.md#tool-and-skill-scopes). Only select trusted [append-system prompts](TECHNICAL.md#append-system-prompt-selection). Linked files can come from outside your project and change Pi’s instructions across projects.

### Optional features

Open **Settings → Features** in Compact or **Optional features** in Classic to add Pi stats, voice, or `/btw` side questions. The **TUI Skills command** and **TUI Tools command** rows offer **Setup** when loaded.

If WebUI starts without optional companions, choose **Reload** in the startup warning to check again and load the companions that are ready.

The [feature list](TECHNICAL.md#optional-features) shows how each package affects Pi’s instructions. `+` adds text to the initial system prompt, `+...` can add text while a session is running, and `-` means no measured system-prompt text.

### Guided Git

For guided staging, commits, pushes, and pull requests, install `@firstpick/pi-extension-git-guided-workflow` and run [`/git-guided-workflow`](TECHNICAL.md#guided-git-launcher). Check repository visibility before confirming publication.

[Guided Git Setup](TECHNICAL.md#guided-git-generation-profiles) lets you choose a fallback model and its own reasoning effort. If message generation fails, Guided Git tries the fallback once. **This can send the full staged diff to another provider and nearly double the cost.** Cancellation, Git errors, and a stopped Pi process do not trigger fallback.

## Main Window

![Compact layout with three threads, a conversation about filtering trails, and the changed source and test files in the Inspector](images/compact/main-window.png)

In this sample project, Pi has added a trail filter and one test. The next prompt asks Pi to cover two more cases. To try a different approach, choose [**Fork from here**](TECHNICAL.md#fork-from-a-completed-answer) on a reply. Use the split button to compare both threads.

To change something you already sent, choose **Edit & retry from here** (`↺`) on your message. **Keep file changes** rewinds this chat and puts your edited prompt back in the composer. **Revert files too** also puts the files in a separate Git worktree back to how they were before that message. This removes later edits in that worktree, including your own, so check the listed files first. Web UI saves the current files before it reverts them, and you can [bring them back](TECHNICAL.md#undo-a-file-revert). [Read when each choice is available](TECHNICAL.md#edit-an-earlier-message).

## Feature gallery

These screenshots show an earlier Compact layout. The steps below use the current controls.

### Check the workspace

![Overview showing the trail project, two changed files, model, context use, and running work](images/compact/overview.png)

Open **Overview** to check the folder and branch before sending a prompt. Under **Provider limits**, the bar shows usage and the line shows elapsed time. If you’ve used 70% halfway through the week, you’re ahead of pace.

For [Codex usage](TECHNICAL.md#codex-subscription-usage), check the account shown. The Codex CLI and Pi can use different accounts. The optional [Ultrafast mode](TECHNICAL.md#codex-subscription-fast-mode) costs more. With Codex Fast Mode installed, type `/fast-mode-` in chat to find speed settings.

### Steer a run or queue the next task

![Activity showing one instruction to preserve trail order and two follow-ups to add a test and run the suite](images/compact/queues.png)

Choose **Steer run** to add a constraint while Pi works. Choose **Queue message** or press `Alt+Enter` to wait until it finishes. Review pending messages in **Inspector → Activity → Queues**. Expand **Prompt lists** below them to create a list or load one with the folder icon. Hold `Esc` for about a second to abort active work.

### Review the changes

![Git Changes showing the new test and the filter implementation in separate diffs](images/compact/git-diff.png)

Open **Overview → Changes** and pick a file. If you staged only part of it, compare **Staged** with **Unstaged** to see what the commit would include. The [Git panel](TECHNICAL.md#git-panel) works without a companion package.

<details>
<summary>More screenshots from the Compact layout</summary>

- [Folder picker](images/compact/folder-picker.png) · [Settings](images/compact/settings.png) · [Model shortcuts](images/compact/scoped-models.png) · [Thinking effort](images/compact/thinking-effort.png)
- [Tools](images/compact/tools-setup.png) · [Skills](images/compact/skills-setup.png) · [App runners](images/compact/app-runners.png) · [Branches and worktrees](images/compact/git-branches.png) · [Codex usage](images/compact/codex-usage.png)
- [Optional features](images/compact/features.png) · [Guided Git](images/compact/guided-git.png) · [Side questions](images/compact/btw.png) · [Pi stats](images/compact/pi-stats.png)

</details>

## Keep it private

**Suggest with AI** sends a short excerpt of the text you typed in that thread, or of the draft you chose, to your configured summary model provider. Assistant replies, tool output and attachments are not sent. You can always type the title yourself.

**Delete session…** moves the conversation file to the system trash when one is available. Without a trash, the file is deleted permanently, so treat every delete as permanent. Files in the project folder are not touched.

Shared sidebar sync and saved workspaces store thread titles, folder paths, pins, placement, and saved workspace layout, including the saved active thread, on the server for authorized clients. Shared sidebar and workspace storage never receives unsent drafts, draft titles, draft pins, or composer text; workspace requests may send only boolean flags showing that local drafts exist or changed.

For another device on a trusted network, use [Remote Web UI](TECHNICAL.md#remote-access) and enable PIN protection. Everyone with access shares the agent's permissions and can edit shared sidebar state or switch workspaces. Close network access when you finish. For a reverse proxy, check [allowed host names](TECHNICAL.md#allowed-host-names).

## Updates

From localhost, open **Settings → System → Updates** in Compact or **Updates** by the version numbers in Classic. Selecting **Pi and extensions + WebUI**, **WebUI only**, or **Pi only** starts the update immediately. Package scripts run with your current permissions. Updates have no automatic rollback. Restart Web UI to load changes.

Before downgrading, stop Web UI and back up `~/.pi/webui/settings.json`. Older versions can overwrite your Control Deck layout. [Re-upgrade before restoring the backup](TECHNICAL.md#backup-restore-and-downgrade-rollback).

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for commands, [keyboard shortcuts](TECHNICAL.md#keyboard-shortcuts), [mobile layouts](TECHNICAL.md#mobile-layout), and troubleshooting. For integrations, see [managed startup](TECHNICAL.md#managed-startup-and-retained-sessions) and the [contributor guide](DEVELOPMENT.md#managed-startup-api).

[MIT license](LICENSE)

## Related packages

[Pi Web UI on a trusted network](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-package-remote-webui/README.md) · [Qt desktop interface for Linux](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-package-qt-webui/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
