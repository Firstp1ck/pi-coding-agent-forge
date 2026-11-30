# Technical reference: Plan Mode Toggle for Pi

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md)

Plan mode workflow extension for Pi.

## OMP 19.2.1 compatibility

**Unsupported on stock OMP 19.2.1.** OMP 19.2.1 exposes authenticated models to extensions without exposing the active session’s model restrictions. The package cannot check that its selected model is in the scope you allowed. Reading settings or listing all authenticated models does not supply that missing session decision. A planning-model picker cannot safely offer every authenticated model as though it were admitted to the session.

This limitation is specific to the required behavior on that stock release. No support is claimed for later OMP versions. The Pi instructions below remain the supported usage path.

## What it does

- Toggle plan mode with `Ctrl+Q` or `/plan-mode on|off|status`.
- Optionally select a dedicated planning model with `/plan-model`.
- Runs a mandatory planning questionnaire before transforming prompts.
- Forces structured `PLAN.md` planning output and checks for web evidence links.
- Archives `PLAN.md` snapshots to `~/.pi/agent/docs/<topic>/PLAN.md`.

## Install

```bash
pi install npm:@firstpick/pi-extension-plan-mode-toggle
```

## Configuration

No required configuration beyond runtime requirements.

## Requirements

- `brave_search` tool must be available in Pi.
- `BRAVE_SEARCH_API_KEY` must be set in Pi environment.

## Commands

- `/plan-mode on|off|status`
- `/plan-model [select|provider/model-id]`

## Shortcuts

- `Ctrl+Q` — toggle/arm plan mode.

## Example view

```text
/plan-mode on
Plan mode enabled. Your next request will be turned into a PLAN.md first.

Ctrl+Q
Plan mode armed for the next prompt.

/plan-model select
Pick planning model:
  gpt-5-codex
  gemini-3-pro
  claude-sonnet
```

Plan mode is useful when the next task needs deliberate research, sequencing, or review before code changes begin.
