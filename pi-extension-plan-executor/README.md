# Plan Executor

Works through a PLAN.md checklist in Pi or OMP, with a finite limit on turns that make no checklist progress.

## What you can do

- Choose a workspace plan or an archived plan, and preview it before starting.
- Continue to the next unchecked item after each agent run.
- Inspect the execution state and stop automatic continuation at any time.
- Keep completed plans in place while hiding them from future selection.

## Install

```bash
pi install npm:@firstpick/pi-extension-plan-executor
```

Restart Pi after installation. For OMP, link a local package directory with `omp plugin link /absolute/path/to/pi-extension-plan-executor`, keep that directory available, and start a fresh session. See the [technical reference](TECHNICAL.md) for requirements and the current local-install limitation.

## How to use it

Create a `PLAN.md` with Markdown checkboxes, then run `/execute-plan`. Choose a plan with the arrow keys, press `v` to preview it, and press Enter to start. Escape cancels the picker.

- `/execute-plan PLAN.md` starts a specific plan. A topic name can select an archived plan.
- `/plan-status` shows whether execution is active, its plan path, and the idle-turn count.
- `/stop-plan`, Escape, or Ctrl+C stops automatic continuation.

When every checklist item is checked, the extension records completion beside the plan. The plan stays in its existing location.

## Before you start

Starting execution authorizes the current agent to act on the plan with its existing tools and permissions. Review the plan first. Stopping the executor prevents further automatic prompts; it does not undo changes or cancel an already running tool or external job. Session changes stop the loop, and restarting the host requires an explicit start.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, configuration, compatibility, security, and troubleshooting information.

## Related packages

[Plan Mode Toggle](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-plan-mode-toggle/README.md) · [Todo Progress](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-todo-progress/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
