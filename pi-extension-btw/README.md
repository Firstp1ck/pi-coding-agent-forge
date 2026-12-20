# BTW for Pi and OMP

Ask a quick side question without derailing the main conversation.

## What you can do

- Opens a small side-question view over the current session.
- Lets you ask something unrelated without losing your main task.
- Summarizes your current goal, progress, next step, and uncertainty with `/btw-status`.
- Can copy a useful answer back into the main conversation.
- Works in Pi and OMP terminals and Pi Web UI.

## Install

Install it through Pi:

```bash
pi install npm:@firstpick/pi-extension-btw
```

Restart Pi if the package does not appear in your current session.

In OMP, install the same package with `omp plugin install npm:@firstpick/pi-extension-btw` and start a new session. OMP already owns `/btw`, so this package uses `/firstpick-btw`, `/firstpick-btw-status`, and `/firstpick-btw-transfer` there.

## How to use it

Ask a side question with `/btw <question>`. If the answer matters to the main task, use the transfer action to bring it back.

```text
/btw what was the config file name again?
```

For a quick progress check, run:

```text
/btw-status
```

`/btw-status` asks the selected model for a concise, transcript-based summary of the current goal, completed and active work, remaining todos and next step, and any blockers or uncertainty. Each run uses a fresh snapshot of the main-session transcript. The result streams under the label **Current session, goal, and todo status** in the BTW overlay or Pi Web UI output card.

In OMP, ask `/firstpick-btw what was the config file name again?`. Continue with another `/firstpick-btw <question>` to keep the same side conversation. Run `/firstpick-btw-status` for a fresh progress check. After closing the answer overlay, explicitly transfer the latest completed side answer with `/firstpick-btw-transfer full` or `/firstpick-btw-transfer summary`.

Terminal overlay keys:

- `↑` / `↓` — scroll
- `PageUp` / `PageDown` — scroll faster
- `Home` / `End` — jump to top/bottom
- `Enter`, `Space`, `Esc`, `Ctrl+C` — close the overlay; if the side request is still running, it is aborted

## Before you start

Side questions and status checks send transcript context to your selected model provider and use its authentication. Provider charges still apply. They have no tools and cannot verify files or work outside the transcript. Answers stay separate until you explicitly transfer them.

OMP support covers its native terminal. OMP browser integration requires support in the browser companion; Pi Web UI support does not establish that path.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, configuration, compatibility, security, and troubleshooting information.

## Related packages

[Local notes and rules](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-notes/README.md) · [Natural Conversation Mode](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-package-natural-conversation/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
