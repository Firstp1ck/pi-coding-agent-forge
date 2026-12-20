# Plan Mode Toggle for Pi

Adds a planning mode for thinking through a change before code is written.

> **OMP 19.2.1:** Planning-model selection is unsupported on OMP 19.2.1 because extensions cannot obtain the session’s allowed model choices. See [compatibility details](TECHNICAL.md#omp-1921-compatibility).

## What you can do

- Switches Pi into a planning-first mode.
- Can use a dedicated model for planning.
- Asks for important decisions before writing a plan.
- Checks plan quality before implementation begins.

## Install

Install it through Pi:

```bash
pi install npm:@firstpick/pi-extension-plan-mode-toggle
```

Restart Pi if the package does not appear in your current session.

## How to use it

Turn planning on with `/plan-mode on`, describe the change, and answer the planning questions. Review the resulting plan before switching back to implementation work.

- `/plan-mode [on|off|status]` — enable, disable, or inspect plan mode.
- `/plan-model [select|provider/model-id]` — choose or configure the planning model.

## Before you start

Brave Search is optional. Configure the Brave Search extension first if you want planning mode to use current web results.

## Technical details

See [TECHNICAL.md](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-plan-mode-toggle/TECHNICAL.md) for complete commands, configuration, compatibility, security, and troubleshooting information.

## Related packages

[Grill Me design interviews](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-grill-me/README.md) · [Plan Executor](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-plan-executor/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
