# Qt WebUI

Use Pi or OMP in a Linux desktop window built with Quickshell and Qt Quick.

## What you can do

- Use Pi or OMP in a desktop window, with separate sessions and saved window state.
- Read streaming replies and expandable tool results, attach files, and steer or queue work.
- Search and reopen saved sessions, organize Working and Settled lists, and open projects or Git worktrees in tabs.
- Choose models and thinking effort, configure resources, and answer extension questions in native dialogs.
- Use keyboard shortcuts, desktop notifications, and light or dark themes that follow your desktop.

## Install

Install it as a Pi package to add the `/qt-webui-start` command:

```bash
pi install npm:@firstpick/pi-package-qt-webui
```

For a standalone terminal command instead, install it globally with npm:

```bash
npm install -g @firstpick/pi-package-qt-webui
```

## How to use it

After installing the Pi package, start Pi in the project you want to open:

```bash
cd ~/projects/example
pi
```

Then enter this command inside Pi:

```text
/qt-webui-start
```

The command starts Qt WebUI for Pi's current working directory and returns immediately, leaving Pi open. With the global npm installation, run `qt-webui` from the project directory instead.

### Use OMP

Configure OMP separately and keep `omp` and Node.js on PATH. With a standalone installation, start it from your project:

```bash
qt-webui --agent omp
```

For the local OMP candidate, link a retained package checkout at user level, then start a fresh OMP session:

```bash
omp plugin link /absolute/path/to/pi-package-qt-webui
omp
```

Enter `/qt-webui-start` in that OMP session. It selects OMP automatically. Keep the linked checkout available; moving it breaks the link. The OMP candidate and its required local Web UI dependency have not yet been published. See the [OMP reference](TECHNICAL.md#omp-backend) for setup, resource isolation, and current limits.

### Your first session

1. Choose a session from **Working**, or open another project with `Ctrl+O`. **Search workspaces** filters saved sessions by title, identifier, or folder.
2. Type a prompt and press `Enter`. Use `Shift+Enter` for a new line, attach files with `Ctrl+Shift+A`, or type `@` to complete a workspace path.
3. Read the streaming reply and expand tool rows with **▸**. While the agent works, steer it with another prompt, queue a follow-up with `Alt+Enter`, or choose **Abort**.
4. Use **Settle** to put an idle session away and **Restore** to bring it back. Closing a tab leaves it in **Working**; settling does not close the tab or delete its conversation.

Your prompt stays in the editor until accepted. If a submission times out, check the session before retrying because its outcome is unknown. A timed-out extension answer is never resent automatically.

Qt WebUI settles closed sessions after 30 days without activity by default. Change the delay under **More options → Automatic settlement**. Lowering it can settle older closed sessions immediately; open tabs stay in **Working**.

See [sessions and worktrees](TECHNICAL.md#tabs-sessions-and-worktrees) for activity labels, bulk settlement, saved-session refresh, and tab behavior. The [window reference](TECHNICAL.md#the-window) covers resizing, text selection, transcript navigation, and status panels.

## Main window

![Qt WebUI dark window with Working sessions above an expanded Settled section in the left rail](screenshots/session-settlement.png)

The screenshot uses the package's deterministic fake-session environment; it contains no real project or conversation data.

Useful shortcuts:

- `Ctrl+K` opens the command palette for actions, tabs, models, and display settings.
- `Ctrl+F` searches the transcript; choose **Latest** to return to new output after scrolling back.
- `Ctrl+M` chooses a model and `Ctrl+E` opens thinking effort.

Use **More options** for themes, resources, saved prompt sequences, events, and diagnostics. The [keyboard reference](TECHNICAL.md#keyboard-reference) lists all shortcuts.

Tool and skill choices are shared with Pi Web UI. Changes to a global, model, or saved-session selection affect both interfaces; sampling choices remain specific to Qt WebUI. See [models and resources](TECHNICAL.md#models-thinking-effort-and-compaction) before changing shared defaults.

Links in answers open in your default application only after you confirm the full address. Your display choices are saved between sessions.

For QML editing and native reload, see the [contributor guide](DEVELOPMENT.md#source-checkout-development).

## Before you start

Qt WebUI requires Linux, a Wayland desktop session, Quickshell 0.3 or newer, Node.js 22.19 or newer, and the `flock` command from util-linux. The selected host uses its own credentials and settings; Qt WebUI never asks you to enter provider secrets. OMP additionally requires its installed executable on PATH. The compiled OMP executable does not replace Node.js.

The selected agent runs with access to the directory where you launch the app. Review prompts, tool cards, extension dialogs, and resource profiles just as you would in Pi's terminal interface, because enabled tools and skills can read or change project files. An empty profile intentionally disables every item in that category; **Inherit** does not. If Pi is using an ephemeral session, Qt WebUI warns that a session profile applies only until that session ends instead of claiming it was saved.

Theme selection stays in Qt WebUI's private settings and never writes Pi's `theme` setting. Theme discovery reads JSON color data only. It ignores arbitrary CSS, gradients, and images from HTML export fields and does not execute package extensions.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, requirements, settings, security behavior, limitations, and troubleshooting information.

## Related packages

[Pi Web UI](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-package-webui/README.md) · [Local Quickshell and Qt docs](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-quickshell-wiki-local/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
