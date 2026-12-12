# Pi Web UI

Run Pi or OMP in a local browser with multi-session tabs, streaming output, model controls, file uploads, Git workflows, and optional companion features.

[![npm version](https://img.shields.io/npm/v/%40firstpick%2Fpi-package-webui?color=cb3837&logo=npm)](https://www.npmjs.com/package/@firstpick/pi-package-webui)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Node.js 22.19+](https://img.shields.io/badge/Node.js-22.19%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Pi package](https://img.shields.io/badge/Pi-package-6c5ce7)](https://www.npmjs.com/package/@earendil-works/pi-coding-agent)

![Pi Web UI main window showing multi-tab chat, streaming output, footer status, composer, and side controls](https://raw.githubusercontent.com/Firstp1ck/pi-coding-agent-forge/main/pi-package-webui/images/Webui_MainWindow_v0.4.8.png)

**Optional feature needed:** None — the main window is included in Pi Web UI core. Companion widgets appear only when their packages are installed.

Pi Web UI keeps the normal Pi agent experience while giving you more room to manage sessions, inspect work, and control common workflows. It listens on localhost by default, runs alongside Pi, and can be opened from Pi or with a standalone launcher.

## What you can do

| Area | Highlights |
| --- | --- |
| **Sessions and workspaces** | Start a No Project conversation in its own folder, run several isolated Pi sessions, resume prior work in a new terminal without replacing the current one, switch projects, save unfinished No Project conversations as browser drafts, preserve per-tab drafts, add another tab directly from the tab strip, and create branch worktrees. Pick up saved Pi threads from the compact sidebar after a restart. |
| **Live agent work** | Follow streaming Markdown with syntax highlighting for code blocks, grouped consecutive thinking, tool output, queues, todo progress, managed agent runs, and direct agent-to-agent conversations without leaving the browser. |
| **Managed startup** | Launch integrations can prepare a startup receipt, confirm matching backend readiness, and cancel provisional sessions after a failed start. Existing sessions stay retained. |
| **Agent choice** | Keep Pi as the default, or start an OMP backend explicitly with `pi-webui --agent omp`. |
| **Models and controls** | Change models and thinking effort, check Codex CLI subscription usage, manage scoped models, configure tools and skills, and use the command palette. |
| **Files and prompts** | Upload or paste files and images, edit text attachments, use slash-command suggestions, browse project files, and reference project paths with `@`. |
| **Replies and feedback** | Fork a thread from an answer, quote it in your draft, or collect reactions to replies and tool results. |
| **Git workflows** | Review diffs by file, switch branches, stage work, generate commit messages with an optional one-shot fallback model, push, and prepare pull requests through guided steps. |
| **Project utilities** | Inspect Project and Activity from one right panel, manage a workspace from Overview before the first message, launch detected app runners, manage working directories, search files and transcripts, and customize themes. |
| **Companion features** | Add stats, remote access, voice, `/btw`, richer Git status, themes, release tools, and other supported Pi packages. |
| **Desktop and mobile** | Use resizable desktop panels or a compact phone layout. Refresh the page to return to your thread, sidebar and reading position. |
| **Customizable controls** | Hide optional workspace, Control Deck, composer, workflow, attachment, and input-tag controls while keeping Send available. |

In the compact layout, open **Overview** in the conversation header. Before sending a message, choose a folder, select **Branch** to switch branches or open a worktree, or select **Changes** to inspect the diff. Pick a model and reasoning level to see the context window and available provider limits. **Work** shows **Runner**, **Agents**, and **Queue**. On the local machine, use the arrow beside **Open in** to choose an editor or **Files**. Use **Inspector** for the full Project and Activity views.

Use the split button on a thread to open a second conversation beside it. In Compact, both panes have a **More** menu and share one session list.

## Quick start

### Requirements

- Node.js 22.19 or newer
- [Pi coding agent](https://www.npmjs.com/package/@earendil-works/pi-coding-agent) installed and configured
- A modern browser

### Install into Pi

```bash
pi install npm:@firstpick/pi-package-webui
```

Restart Pi, then run:

```text
/webui-start
```

Open the printed address, usually <http://127.0.0.1:31415/>. The browser normally opens automatically.

A fresh start shows **No Project** with no active session. Send your first message to start a conversation in its own folder, or choose a project. To start in a specific folder immediately, use `/webui-start --cwd /path/to/project`.

Check the server at any time with:

```text
/webui-status
/webui-status detailed
```

### Use OMP

Install the package with OMP's plugin manager, then restart OMP:

```bash
omp plugin install @firstpick/pi-package-webui
```

Run `/webui-start --no-open`, then open its printed address. Starting from OMP selects OMP automatically. For the standalone launcher, use:

```bash
pi-webui --agent omp --cwd /path/to/project
```

Keep Node.js on PATH. OMP needs its own models and credentials configured. Its sessions stay separate from Pi sessions. Web UI resource defaults remain shared, so changing Global or Model defaults affects both backends. Pi installation updates, credential management and native settings are available through their respective host CLIs. See the [OMP compatibility reference](TECHNICAL.md#omp-backend) for limitations.

### Managed launch integrations

An integration using Web UI's startup receipts can cancel the sessions it created if startup fails, even when its HTTP server stops responding. Ordinary `/webui-start` and standalone launches keep their existing behavior. Stopping the HTTP server with SIGTERM retains supervised sessions; it does not cancel a pending managed startup.

Integration authors can follow the [startup API example](DEVELOPMENT.md#managed-startup-api). See [managed startup and retained sessions](TECHNICAL.md#managed-startup-and-retained-sessions) for compatibility and cleanup limits.

### Choose your desktop layout

Fresh installations start with the compact desktop layout when the Web UI can confirm there is no earlier Web UI state. Existing installations keep Classic until you choose **Controls → Interface → Desktop layout → Compact preview**. Use **Inspector** in the header for Project and Activity, and the lower-left rail for **Attention**, **All tools**, and **Settings**. All tools searches commands and panels; pin frequent actions there. The footer's **Model** and **Effort** controls open their pickers. **All tools → /model** opens the full model catalog; **Model shortcuts** opens your saved scoped models. In Settings, search or choose a category to open the original control or Setup dialog.

Press **Pi** at the top left, or press the **New thread** (pencil) button and choose **No project**, to open an empty conversation. Its thread and folder are created when you send the first message. If you type and switch away, your text appears as a **Draft** in Inbox. Reopen it to continue, or close it to discard the text. Drafts cannot be settled. Existing sessions stay open; resuming one reuses its folder. From the empty screen, **Open workspace** or a recent folder chooses where your first prompt will run without opening a terminal. A saved Draft keeps both its text and selected folder.

The **New thread** button opens a searchable folder list: the current folder, No project, pinned and recent folders, **Browse…** and **Branch worktree…**. Picking a folder opens an empty draft there. Sending a prompt, starting Guided Git or opening a worktree starts a thread. On the empty screen, click the **Workspace** value to switch the draft's folder from the same list. The footer already shows the draft folder's Git status, model and effort. Branch worktree still creates its thread right away.

In the folder picker, **Pinned folders** appears above **Current location**, and **Create a folder** appears above the folder list. Both sections start expanded and can be collapsed.

In the compact left sidebar, expand **Settled** and click a Pi thread’s title to open it without moving it. Saved threads reopen in their original folders, even after a restart. You can start reading a saved conversation and drafting a reply while Pi starts. Choose **Unsettle** to move a thread back to **Inbox**. Active work appears in **Working**, and threads waiting for your input appear in **Inbox** with an **Input needed** label.

Choose **Settle** (✓) to move an idle or finished thread out of Inbox without closing it. Choose **Restore** (↥) to bring it back. New work or a request for input brings it back automatically.

In the compact layout, **Ctrl/Cmd+K** opens the same **All tools** search. Session and Project menus offer a short list of actions; **More actions** opens the full catalog. The **Attention** button separates decisions waiting for you, running sessions, and finished work. Select a decision to open its session's response dialog.

Drag the right edge of the compact session sidebar or the left edge of the inspector to resize it. Open Settings with the gear in the session bar (available in both **Sidebar** and **Top bar** session navigation, or via **All tools → Settings** when navigation is collapsed).

Select the model or effort in the footer to open its picker. The full model catalog groups models by provider, then sorts dated models newest first and undated models alphabetically. A choice applies to that session without a separate Apply button. While Pi is working, **During this run** chooses whether the single submission button steers the run or queues your message afterward; you can also change that default while idle in **Settings → Appearance → When sending while busy**. Enter follows that choice; Abort remains separate.

**Project** groups Files, Changes, Runners, Releases, and Documents. **Activity** groups Agents, Queues, Progress, Conversations, Events, and provider usage. Use the inspector header to choose a section without scrolling sideways. Open a section when you need it; changing views keeps running work and unsaved drafts. A queue count beside the draft opens pending follow-ups for editing and reordering.

Choose **Classic** in Settings to return. Your open sessions, drafts, and saved Classic arrangement remain available. Phone and tablet modes have separate preferences.

### Your first session

1. Start the Web UI with `/webui-start`.
2. Confirm the working directory in the footer or choose another project. You can paste or type a full path in the picker; on Windows, use a rooted drive path such as `C:/` or `D:/project`. From a drive root, choose **Parent** to open **This PC** and select another available drive.
3. Select a model and thinking effort.
4. Enter a prompt, attach context if needed, and follow the live response. The prompt grows to a bounded height, then scrolls vertically so every line stays reachable.
5. In the compact layout, use **Project**, **Activity**, **Settings**, or **All tools**. In Classic, open the Control Deck for sessions, Git, app runners, themes, updates, and optional features. Under **Controls → Interface**, choose **Top bar** or **Sidebar** for threads, then choose **Right**, **Left**, or **Both** for the Control Deck. In **Sidebar**, **Both** is unavailable; choosing **Right** or **Left** swaps the Control Deck and terminal/tabs rails across the chat.
6. In Classic on desktop, drag the workspace-facing edge of any visible Control Deck—or the terminal/tabs rail in **Sidebar**—to choose a comfortable width. In **Both**, resize the left and right Control Decks independently; widths return on your next visit.

Try opening a second thread, collapsing the sidebar and refreshing the page. The same thread stays selected and the sidebar stays collapsed. If you scroll up to read an earlier reply, refreshing keeps your place. Choose **Latest** to follow new messages again.

The completed response replaces the live draft, including thinking the provider corrects or removes. On older Pi releases, tool arguments may appear only after the tool is identified, so Intercom content stays out of the main transcript.

Beside **Copy** on a completed answer, choose **Fork from here** to try a different approach in a new Pi thread. The new thread includes that answer and skips later turns. To stay in the same thread, choose **Reply to this message**, type your question after the quote, and send it when ready.

To ask about a specific passage, select text in one assistant reply and choose **Cite**. Add an optional comment such as “Why 60 seconds?” and choose **Save**. The quote appears in your draft. Use the pencil to edit the comment or select the quote to revisit the passage.

To react to a whole reply or tool result, select the **Feedback** speech bubble and choose **Good job**, **Avoid this**, or **Explain this**. Review the drafts in the tray. **Steer** guides the current run. **Follow-up** waits until Pi finishes. When Pi is idle, **Send & create LEARNING** asks Pi to record the feedback for future work. Use **Clear** to discard unsent feedback.

When session history is loading, a small status overlay floats directly above the Git footer without resizing the transcript. It names the current step, such as **Checking for new messages…**, **Loading conversation history…**, or **Preparing your conversation…**. Existing transcript content and controls remain available; no popup interrupts your work.

Open **Events** to see bounded tool activity details such as status, duration, a safe target when available, and a shortened call ID. Use **Show** to isolate errors and failures, warnings, tool activity, or rows with **Tree…** available; **All events** restores the full browser-held history. Use **View** (or right-click any row) to switch between **Detailed** and **Compact** display. Compact keeps the timestamp and summary while hiding secondary metadata; tool rows retain a colored lifecycle accent. Select a row to jump to its chat card. Eligible tool rows also offer **Tree…** to confirm navigation to that exact point in the session; use `/tree` to navigate back. Repeated successful subagent Auto-Clear activity stays in one row whose finished-run count increases.

Tracked skills appear as compact tags above the composer. Select a named tag to open its skill file; when space is limited, select the **+X** tag to expand the remaining selectable tags upward.

To simplify the interface, right-click a supported button or empty space in a marked toolbar, Control Deck header/footer, or composer area, then choose **Open setup**. The setup groups every optional control and input-tag type in one scrollable dialog; clear or select a checkbox to save that change immediately. You can still choose **Hide** for one button, use **Show all** or **Reset defaults**, or run the matching recovery actions from the command palette. Visibility is global across Web UI workspaces and browsers. Unavailable controls may stay hidden, and **Send** always remains available.

Open **Subagents** to follow agent runs launched by managed extensions or registered SDK, RPC, JSON, print, interactive, tmux, workflow, schedule, gate, and custom integrations. Runs linked to an open WebUI terminal stay in that terminal’s group; other registered runs appear under **External agents**. Each agent row shows its launch source and lifecycle, and only offers output or controls that its owner supports. A `pi-subagents` workflow appears as a collapsible **Workflow** header with its model-powered agents nested inside, rather than as another agent row. Starting or restarting the server reconnects active runs without reopening stale, lost, or already-finished rows from an earlier server run.

Use **Agent models** in the Subagents panel (or **Settings → Models and resources** in the compact layout) to choose the default model and thinking level for each built-in role. WebUI applies those defaults when a `subagent` or `subagent_gate` launch omits its model, including children started by `runs.run` and `runs.all` workflow scripts. An explicit reviewer model that does not match its configured slot is blocked rather than silently replaced; omit the model or correct it before retrying. Only after you explicitly authorize the exact exception may Pi use `approve_subagent_model_deviation`; the tool shows you the exact occurrence and model in a confirmation dialog before creating a short-lived, one-use local permit. Save model changes, then reload the active Pi tab.

Independent Pi processes do not appear automatically. Start them through `pi-webui agent run`, attach a persisted session with `pi-webui agent attach`, or use a cooperating registration adapter. See [TECHNICAL.md](TECHNICAL.md#subagent-observability) for supported commands and limitations.

When agents exchange direct Intercom messages or use native subagent-supervisor coordination, one compact tag per conversation appears beneath the composer. The tags start at the right edge and extend toward the middle, using up to half of the prompt width. Each tag has a bounded width. If they do not fit, WebUI keeps complete tags visible and replaces the rest with a **+X** tag. Select **+X** to open the remaining conversations above the composer. Long names still shorten with an ellipsis when one name exceeds the available space, while the full name remains available to assistive technology and on hover. Select a conversation to open a read-only chat view showing the two agent names or IDs and their messages. Generic Intercom transport calls and received Intercom records stay out of the main agent-output transcript, while attachments, tool output, and reasoning remain excluded from the chat view.

If preview navigation gets in your way, add `?shell=classic` to the Web UI address to return to the standard layout without resetting your preferences. See [the technical reference](TECHNICAL.md) for the surrounding layout options.

Useful shortcuts:

- `Ctrl/Cmd+K` opens the command palette.
- `Ctrl/Cmd+L` opens the model selector.
- `Ctrl/Cmd+F` searches the active file, transcript, or subagent output and highlights every match.
- `Alt+Enter` queues the composer as a follow-up.
- Hold `Esc` (or the Abort button) for about a second to abort active work; a quick tap shows the hint instead.
- In the composer, `Enter` accepts a highlighted `/`, `@`, or `!` suggestion; once the token is complete, `Enter` sends. `Ctrl/Cmd+P`, `Ctrl/Cmd+T`, `Ctrl/Cmd+O`, and `Shift+Tab` (model cycle, thinking output, tool output, thinking level) act only while the composer has focus.
- Warnings and errors appear as short-lived notices at the bottom of the window and count up on the **Events** section header; the Events log keeps the full history.
- In the Control Deck, use `Alt+Up` / `Alt+Down` to reorder a section. In **Both**, use `Alt+Left` / `Alt+Right` to move it between sides.

## Feature gallery

Screenshots below show the v0.4.8 interface. Newer releases may contain additional controls while keeping the same core workflows.

### Sessions and workspace

#### Workspace dashboard

![Pi Web UI workspace dashboard showing the active project, model, session cards, and quick actions](https://raw.githubusercontent.com/Firstp1ck/pi-coding-agent-forge/main/pi-package-webui/images/Webui_Workspace_v0.4.8.png)

**Optional feature needed:** None — included in Pi Web UI core.

See the active project, model, context, Git state, queue, sessions, and common actions in one place.

#### Control panel

![Pi Web UI side control panel with model, session, workspace, theme, update, optional feature, and usage controls](https://raw.githubusercontent.com/Firstp1ck/pi-coding-agent-forge/main/pi-package-webui/images/Webui_ControlPanel_v0.4.8.png)

**Optional feature needed:** None — the control panel is included in Pi Web UI core. Companion-specific sections require their corresponding packages.

Manage the current session, workspace, model, theme, notifications, updates, usage, and optional packages. The **Controls** section keeps each setting on one compact name/value row; point to or focus a setting name for plain-language help.

#### Working-directory picker

![Pi Web UI working-directory picker with recent paths, saved directories, and create-directory action](https://raw.githubusercontent.com/Firstp1ck/pi-coding-agent-forge/main/pi-package-webui/images/Webui_CWDpicker_v0.4.8.png)

**Optional feature needed:** None — included in Pi Web UI core.

Browse, search, save, or create project directories and open them in the active Pi tab.

#### Files panel

**Optional feature needed:** None — the Files panel is included in Pi Web UI core.

Browse and search the files of the active project, open them in the viewer, and use the row menu for file actions. The viewer edits text, previews Markdown, and displays PNG, JPEG, GIF, WebP, and AVIF images read-only. In a Git repository, files and folders that Git ignores stay listed and fully usable, but appear greyed out so generated output such as `node_modules` or build folders is easy to tell apart. Point at a greyed row to see the “Ignored by Git” hint in its tooltip.

#### Queue manager

![Pi Web UI queue panel with prompt-list controls and queued-message status](https://raw.githubusercontent.com/Firstp1ck/pi-coding-agent-forge/main/pi-package-webui/images/Webui_Queues_v0.4.8.png)

**Optional feature needed:** None — queues and prompt lists are included in Pi Web UI core.

Review follow-ups, steering messages, user-bash work, and prompt lists while a tab is busy.

### Models, tools, and skills

#### Thinking effort

![Pi Web UI thinking effort picker showing off, minimal, low, medium, high, and xhigh choices](https://raw.githubusercontent.com/Firstp1ck/pi-coding-agent-forge/main/pi-package-webui/images/Webui_Effort_v0.4.8.png)

**Optional feature needed:** None — included in Pi Web UI core.

Choose the supported reasoning effort for the current thread from the footer before sending the next prompt. Local models that return tagged `<think>…</think>` reasoning keep that content in the Thinking card, including literal tag examples inside the reasoning. To change the default model, thinking effort, or thinking output visibility for new Web UI threads without affecting open threads, use **Controls → WebUI defaults**.

#### Scoped models

![Pi Web UI scoped models picker listing provider models and the current effective model](https://raw.githubusercontent.com/Firstp1ck/pi-coding-agent-forge/main/pi-package-webui/images/Webui_ScopedModels_v0.4.8.png)

**Optional feature needed:** None — included in Pi Web UI core.

Switch the active thread’s model from the footer without affecting other open threads, search available models, and control project or global model scope and cycling order.

For a long scoped-model list, right-click the Git footer **Model** box and choose **Toggle advanced**. The picker groups models into alphabetized provider columns. Drag a model within its provider column, or use `Alt+Up` / `Alt+Down`, to change that provider's cycling order. Models cannot move between providers. Use the arrow keys to navigate, `Enter` or `Space` to select, and `Escape` to close. On desktop the picker grows with the provider count, can overlay the side panels, and stops at the viewport edge with internal scrolling. Choose **Toggle Simple** to return to the flat list.

#### Tools setup

![Pi Web UI tools setup dialog listing available tools with enable and disable controls](https://raw.githubusercontent.com/Firstp1ck/pi-coding-agent-forge/main/pi-package-webui/images/Webui_ToolsSetup_v0.4.8.png)

**Optional feature needed:** None — the browser tools setup is included in Pi Web UI core.

Enable tools for the current session, save a global default, or configure an exact model profile. Selecting a configured model automatically applies its tool profile unless the session has its own tool selection. Pi's TUI `/tools` command belongs to the optional `@firstpick/pi-extension-tools` companion and uses the same Session, Global, and Model scopes; WebUI does not register a competing command.

#### Skills setup

![Pi Web UI skills setup dialog listing installed skills and activation controls](https://raw.githubusercontent.com/Firstp1ck/pi-coding-agent-forge/main/pi-package-webui/images/Webui_SkillSetup_v0.4.8.png)

**Optional feature needed:** None — the browser skills setup is included in Pi Web UI core.

Find installed skills and manage session, global, or exact-model activation. Selecting a configured model automatically applies its skill profile unless the session has its own skill selection. Pi's TUI `/skills` command belongs to the optional `@firstpick/pi-extension-setup-skills` companion and uses the same Session, Global, and Model scopes; WebUI does not register a competing command.

#### Append-system prompt picker

**Optional feature needed:** None. It is included in Pi Web UI core.

Choose one `APPEND_SYSTEM.md` file as a global append-system prompt for WebUI-managed Pi tabs. Open **Common Pi options**, choose **Feature Setup**, then select **Append-system Prompt**. You can also open the command palette and run **/append-system**. The picker shows files found by a bounded scan below your home `~/.pi` folder and the active tab's working directory, ready to filter and select. It follows file and folder links, including links to locations outside those two folders, while keeping the visible linked path in the list. The current choice is marked, and **Use Pi default discovery** removes the override again. Pi's exact global default file, `~/.pi/agent/APPEND_SYSTEM.md`, is represented by that default choice rather than a duplicate file row. Other files below `~/.pi`, including nested alternatives, remain selectable. Scan diagnostics explain when limits omit results; [TECHNICAL.md](TECHNICAL.md) lists the limits. The picker only shows file paths; it never edits or displays prompt file contents.

Saving the choice does not change a running Pi session by itself. After a changed save, the Web UI asks whether to restart the active Pi tab now; cancel keeps the saved choice for the next manual reload or new tab. Because the choice is global, it also applies to every new tab you open afterward. Pick files and links carefully: a followed link can scan or load a prompt from anywhere the Web UI process can read, and an append prompt changes Pi's high-priority instructions.

Hover a terminal tab to see the effective WebUI-selected non-default `APPEND_SYSTEM.md` visible path. Tabs using Pi's default discovery omit this line. Existing tabs keep their launch-time information until their Pi process is fully restarted or the tab is recreated, and the tooltip never reads or shows prompt contents.

### Project automation and Git

#### App runners

![Pi Web UI app runner selector showing detected project runners and custom runner creation](https://raw.githubusercontent.com/Firstp1ck/pi-coding-agent-forge/main/pi-package-webui/images/Webui_AppRunner_v0.4.8.png)

**Optional feature needed:** None — app runners are included in Pi Web UI core.

Launch detected development servers, tests, builds, scripts, and project-defined runners with pinned live output. ANSI colors are rendered safely, while progress written with carriage returns updates in place instead of filling the log with duplicate status lines.

#### Guided Git workflow

![Pi Web UI guided Git workflow showing staged changes, generated commit messages, and PR controls](https://raw.githubusercontent.com/Firstp1ck/pi-coding-agent-forge/main/pi-package-webui/images/Webui_GitWorkflow_v0.4.8.png)

**Optional features needed:** `@firstpick/pi-extension-git-guided-workflow` provides `/git-guided-workflow` plus native `/git-staged-msg`, `/git-branch-name`, and `/pr` generation commands. `@firstpick/pi-extension-aur-review` optionally adds the staged-review gate. The Optional features panel installs and audits the Guided Git extension as one complete feature.

Run `/git-guided-workflow` in the browser composer or use the **Guided Git workflow** button. You can click it before your first message. It opens a thread in the selected workspace and keeps your draft unsent. The extension starts the workflow in the originating tab without sending a repository path, diff, or Git data in its activation request. Browser generation requires the extension-owned RPC commands and does not fall back to same-named prompt templates.

Move through review, staging, commit-message generation, commit, push, and pull-request steps with explicit confirmations. If a repository has no remote, choose **Public** or **Private** from the visibility dropdown and confirm publication. Guided Git uses the local Git root directory name, runs the authenticated system `gh` command, adds `origin`, and pushes the current branch.

At the message step, leave the field empty and press **Enter** to generate a message for review, or type your own. The empty field shows the model and effort you chose in **Guided Git Setup**. Guided Git calls that model independently without changing the parent tab’s active model or effort. You can optionally choose a fallback model and its own reasoning effort; after a final primary generation failure, Guided Git tries the fallback once and reports the change in the workflow. Large staged diffs use multiple model requests; a fallback attempt sends the complete staged evidence again to the configured fallback provider and can nearly double the request count and cost. Validation failures, cancellation, Git command failures, and a stopped Pi process do not trigger fallback.

#### Git branch picker

![Pi Web UI git branch picker showing the current branch and create-branch action](https://raw.githubusercontent.com/Firstp1ck/pi-coding-agent-forge/main/pi-package-webui/images/Webui_GitBranches_v0.4.8.png)

**Optional feature needed:** None — branch and worktree controls are included in Pi Web UI core.

Switch branches, create a branch, or create a parallel branch worktree for isolated work.

#### Git diff viewer

![Pi Web UI Git Changes dialog showing repository status, file list, and side-by-side diff rows](https://raw.githubusercontent.com/Firstp1ck/pi-coding-agent-forge/main/pi-package-webui/images/Webui_GitDiff_v0.4.8.png)

**Optional feature needed:** None — the Git status and diff viewer are included in Pi Web UI core.

Open **Changes** in the footer. Each group lists files alphabetically by filename. Pick a file to jump to its diff. On a narrow screen, tap the file count to open the list. If you staged only part of a file, choose **Staged** to see what would go into the commit or **Unstaged** to see what you left out.

### Optional companions and usage

#### Optional features

![Pi Web UI optional features list showing companion packages and install or update states](https://raw.githubusercontent.com/Firstp1ck/pi-coding-agent-forge/main/pi-package-webui/images/Webui_OptionalFeatures_v0.4.8.png)

**Optional feature needed:** None — the package manager panel is included in Pi Web UI core; each listed companion is installed separately.

Install, update, enable, disable, or configure supported companion packages from one panel. Each row shows its system-prompt impact: `+` adds to the initial system prompt, `+...` can add system-prompt text while the session is running, and `-` means no measured system-prompt text.

#### `/btw` side questions

![Pi Web UI BTW widget showing a side-question input and live side-thread output](https://raw.githubusercontent.com/Firstp1ck/pi-coding-agent-forge/main/pi-package-webui/images/Webui_BTW_v0.4.8.png)

**Optional feature needed:** `@firstpick/pi-extension-btw`.

Ask a quick side question without derailing the main agent flow, then transfer useful context back when needed.

#### Codex usage

![Pi Web UI Codex usage widget showing subscription usage windows and reset timers](https://raw.githubusercontent.com/Firstp1ck/pi-coding-agent-forge/main/pi-package-webui/images/Webui_CodexUsage_v0.4.8.png)

**Optional feature needed:** No Pi companion package for usage reporting. Install [Codex CLI](https://developers.openai.com/codex/cli) and sign in with ChatGPT to use the preferred usage source. The Normal/Fast/Ultrafast selector requires `@firstpick/pi-extension-codex-fast-mode`.

Run `codex login`, check the login with `codex login status`, then choose **Refresh usage** under **Codex Usage**. Web UI shows the CLI account's subscription usage windows and reset times without starting a model turn. The panel labels the source because Codex CLI's login is separate from Pi's; do not assume its limits match Pi's newer ChatGPT-plan allowance.

If Codex CLI cannot provide usage, Web UI tries a compatible legacy Pi Codex login. Pi's newer **OpenAI → Sign in with ChatGPT** token cannot supply that fallback. See [authentication compatibility](TECHNICAL.md#codex-subscription-usage) for configuration and troubleshooting, or check [ChatGPT usage](https://chatgpt.com/settings/usage) directly.

With the companion enabled, choose a speed under Codex Usage and click Apply. Ultrafast is offered only for subscription-backed GPT-6 Astra and asks for cost confirmation.

**Ultrafast costs more:** it requires Pro $500 or eligible Enterprise/Edu access and uses 8× Standard included usage or 6× purchased-credit/pay-as-you-go usage. Workspace terms may differ. The selector shows your preference, not confirmation of upstream acceptance.

#### Pi stats

![Pi Web UI stats dashboard showing token, cost, cache, model, and daily usage analytics](https://raw.githubusercontent.com/Firstp1ck/pi-coding-agent-forge/main/pi-package-webui/images/Webui_Pistats_v0.4.8.png)

**Optional feature needed:** `@firstpick/pi-extension-stats`.

Explore token, cost, cache, model, session, and daily usage through the optional stats companion.

## Optional features

Open **Optional features** in the side panel to discover Web UI-aware companions. Configurable companions expose separate **Enable/Disable** and **Setup** actions, so configuration remains available without forcing a feature on. The loaded **TUI Skills command** and **TUI Tools command** rows provide **Setup** buttons for the browser-native Skills Setup and Tools Setup dialogs.

Popular additions include:

- Remote Web UI for trusted-LAN access and PIN protection
- Pi stats and richer Git/footer status
- Natural Conversation Mode and voice controls
- `/btw` side questions
- Additional themes, release workflows, safety controls, and prompt tools

Optional companions are installed separately and remain governed by normal Pi package settings.

## Standalone launcher

You can start the browser UI without opening terminal Pi first:

```bash
npm install -g @firstpick/pi-package-webui
pi-webui
```

Choose a project immediately:

```bash
pi-webui --cwd ~/src/my-project
```

Without `--cwd`, a fresh start opens **No Project** with no active session. Type your first message to create a conversation in its own folder, or choose a project. Previously running or explicitly restored sessions remain available.

## Keep it private

> [!WARNING]
> Pi Web UI can do anything the connected Pi session is allowed to do. It listens only on `127.0.0.1` by default. Do not expose it directly to an untrusted network.

Use the optional Remote Web UI package when you need trusted-LAN access and PIN protection. Treat that PIN as a convenience for a trusted network, not as hardened multi-user authentication.

The server only answers API requests addressed to `localhost`, `127.0.0.1`, its own network addresses, or names you allow. If you reach Pi Web UI through a reverse proxy or DNS name and see a "Host ... is not allowed" error, add that name when you start it, for example `pi-webui --allowed-host pi.example.com`, or set `PI_WEBUI_ALLOWED_HOSTS=pi.example.com`. See [Remote access](TECHNICAL.md#remote-access) for details.

## Technical details

Use the **Updates** button beside Settings to update **Pi and extensions + WebUI**, **WebUI only**, or **Pi only**. WebUI checks its Pi-managed and global npm installation locations and uses the matching update command. Selecting a scope starts the update immediately. A progress card shows the current step, elapsed time, and an estimated percentage while commands run. It says **Already up to date** when the commands explicitly report no changes. Open **Details** for command results, then **Back to progress** while running or **Back to result** when finished. Otherwise, restart WebUI after a successful update to load the updated code. Updates can only be started from localhost. Package scripts run under your existing configuration, and package updates cannot be automatically rolled back.

> **Before downgrading:** stop the Web UI and back up `~/.pi/webui/settings.json`. Older releases do not understand the two-sided Control Deck layout and can overwrite it. Re-upgrade before restoring the backup.

See [TECHNICAL.md](TECHNICAL.md) for complete commands, configuration, update and rollback behavior, session continuity, security, compatibility, mobile behavior, and troubleshooting.

Contributor-only architecture, API, and testing information lives in [DEVELOPMENT.md](DEVELOPMENT.md).
