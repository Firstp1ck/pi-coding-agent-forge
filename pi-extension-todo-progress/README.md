# Todo Progress for Pi and OMP

Follow checklist progress and continue unfinished goals in Pi or OMP.

![Todo progress widget](https://unpkg.com/@firstpick/pi-extension-todo-progress/images/todo_progress_v0.1.8.png)

## What you can do

- Follow checklist updates in Pi or OMP's compact terminal widget, or T3 Code's native Tasks panel with an updated Pi adapter.
- Let Pi set a durable goal from your multi-step request, or start one yourself with `/goal`.
- Inspect or pause a goal with dedicated commands, then ask Pi to resume it.
- Get a normal final reply after Pi records completion, a blocker, or a waiting job, with the details that matter to you.
- Ask for checklist-only work without automatic continuation when you prefer.

## Install

Install it through Pi:

```bash
pi install npm:@firstpick/pi-extension-todo-progress
```

Restart Pi if the package does not appear in your current session.

For OMP 19.2.1, link a prepared local package and start a fresh session:

```bash
omp plugin link /absolute/path/to/pi-extension-todo-progress
```

Keep the linked directory available. This OMP update requires the local `@firstpick/pi-utils` 0.3.3 dependency, which is not published yet. A fresh npm installation of this update is not verified.

## How to use it

Ask your agent as usual, for example:

> Fix the failing parser tests and verify the change without modifying the public API.

For multi-step work, Pi is instructed to use the `goal` tool to set an outcome from your request and start durable execution. You do not need to type `/goal`. Pi then uses `todo_update` to keep the progress display current without repeating the checklist in chat, and records whether the goal is complete, blocked, waiting, or needs more work. After recording a final status, Pi should still reply in its own words with the result, checks, and anything you need to do next.

Try asking: "Track the parser fix and verification in the progress display, and keep the final reply focused on the result." If `todo_update` is disabled or unavailable, Pi can still update the terminal widget through Markdown checklists. T3's native Tasks panel requires both this extension and a T3 Pi adapter that supports these updates; changing extension source alone does not update a running installation.

Simple conversational replies do not need a goal. To keep a task checklist-only, ask: "Do this without automatic continuation."

In OMP, the agent uses `firstpick_goal`. Start a package goal yourself with `/firstpick-goal <goal>`. The package keeps `/goal-status`, `/goal-pause`, `/goal-resume`, `goal_resume`, `goal_checkpoint`, and `todo_update`. OMP's own `/goal` and `goal` tool control its separate native goal mode.

OMP's `/clear` pauses unfinished package goals and cancels pending package work. Resume explicitly when you want to continue. A queued goal canceled before it starts stays canceled when you restore the session.

You can quote controller markers when asking about a transcript. Quoted text stays ordinary conversation. In OMP, reference notes added only to model context leave a waiting goal unchanged; a delivered notice or explicit resume can wake it.

To set the goal yourself in Pi:

1. Run `/goal <one-sentence goal>` or use `/goal` and enter the goal when prompted.
2. Let Pi work. The controller continues unfinished work only after Pi has fully settled.
3. Use `/goal-status` to inspect progress and `/goal-pause` to stop automatic work. To continue a paused, blocked, or waiting goal, say "Resume the goal" or run `/goal-resume`. Pi uses `goal_resume` when you ask in ordinary language.

Example:

```text
/goal Implement the complete plan in plans/planned/example.md and verify all acceptance checks.
```

## Before you start

Both `/goal` and an agent's `goal` tool call enable automatic follow-up turns, which can use additional tokens and incur costs. Use `/goal-pause` or Pi's normal cancellation control whenever you want execution to stop. Restored running or waiting goals stay paused until you explicitly resume them, either by asking Pi or using `/goal-resume`. Resuming enables another bounded cycle of automatic follow-ups. Creating or resuming a goal does not expand your request or bypass normal approvals.

Goal completion, blockers, and external job references are reported by the agent; the extension validates their structure and identity but cannot independently prove that the work or external job is correct.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, behavior, safety controls, limits, and troubleshooting information.

## Related packages

[Plan Executor](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-plan-executor/README.md) · [Saved Pi workflows](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-workflows/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
