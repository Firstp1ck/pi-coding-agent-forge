# Changelog

## [Unreleased]

- Gemini sessions on the **Google AI Ultra plan** show what is left of the plan's monthly allowance, once you allow it.
- The card shows before the first message too, on the start screen and on a project's page. A worktree picked there is where the session starts.
- Claude usage limits keep showing after the saved login expires: Claude Code renews it, without a request to a model.
- Codex usage limits keep showing after its saved login expires too: Codex renews it, without a request to a model.
- Usage limits no longer disappear when a request for them fails. The card keeps the last numbers; hover the Claude or Codex row to see from when they are and what went wrong. It drops them once a limit was reset or the login is another account's.
- Usage limits are there again right after Pi Roam restarts: the last numbers are stored, and so is the wait after "too many requests".
- Claude's limits are read every 5 minutes instead of every minute, which Anthropic often refused, and Codex's every minute. Cards share one request. Overview waits as long as the provider asks, and otherwise at most about 10 minutes after Anthropic's "too many requests".
- Overview also uses the limits Claude Code last read itself, when they are newer than its own.
- Numbers older than 15 minutes show their time beside **Claude** or **Codex**. Without any, the card says when it tries again.
- Pick the branch the Changes pane compares yours with, at the top of that pane. The card follows, and each branch keeps its own choice.
- **Pull** also works when your branch has commits of its own: it merges the remote's into them, and **Push** then sends both. If they conflict, nothing changes and the card names the files.
- Reload a page that was open during the update. Otherwise its card can stay at "Loading…", also after a restart of Pi Roam.
- Buttons and keys for a terminal drawer (Ctrl+J) and a right panel (Ctrl+Alt+B). Hidden tabs come back as they were.
- **Open a surface** in an empty right panel: Browser, Terminal, Files, Changes, Pull request, Linked items, Subagents and Side chat.
- A Browser tab for servers on this device. Pi Roam's page may now embed pages from `localhost` and `127.0.0.1`.
- Side chats: ask something beside the conversation while the agent works.
- **Open a surface** is among the views a tab group's **+** and a phone's **+** offer, so you can start a side chat on a phone.
- When **Commit and Push** commits but can't push, the form closes and the card says that the commit is saved. **Push** tries again; if the remote has commits you don't have, they are fetched, and **Pull** brings them in. What an action came to stays in sight while the card scrolls.
- On a phone, the title bar's button also shows the card from another view, and looks pressed only while the card shows.
- Buttons of the card are named by what they show, such as **Run test**, for screen readers and voice control.
- Moving a block of the card with Alt+↑/↓ keeps the focus on it.
- A name Git refuses for a new worktree stays in the form, to correct it. While the worktree is being made, the form can't be changed or cancelled.
- Project scripts run in a terminal beside the chat instead of in the background with a log.
- Hover or focus the Changes row to see added and removed lines by category.
- Hover or focus a subagent under Lineage to see its full name, model, thinking level and how its run goes.

## [0.1.0]

First version: a session's overview card, after T3 Code's thread details.

- Machine, checkout or worktree (switch or create one), Open in editor, project scripts with their runs and logs.
- Branch picker, pull request with its checks and Fix / Resolve / Ready / Merge, git actions, changes against the
  default branch, submodules and nested repositories.
- Commit and Push as the main commit action. Leave the message blank to generate it with GPT Luna or another session model when you submit.
- Dev servers, lineage (subagents), Claude and Codex usage limits, context window, machine load.
- An overlay at the top right of the chat, opened from the title bar over a narrow one, and is a side tab. Items can be hidden and reordered.
