# Technical reference: Conditional system prompts for Pi and OMP

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

## Install

```bash
pi install npm:@firstpick/pi-extension-conditional-system-prompts
```

For OMP 19.2.1, keep a local checkout available and link its package directory:

```bash
omp plugin link /path/to/pi-extension-conditional-system-prompts
omp
```

The link applies to your OMP user configuration and is available across projects. Start a fresh session after linking. Pi installation remains unchanged.

## Compatibility and requirements

Pi 1.6.0 and OMP 19.2.1 were checked. Node.js 22.19.0 or later is required for Pi. OMP's packaged runtime loads the same extension.

Windows guidance applies on Windows. Delegation guidance applies when Pi's `subagent` tool or OMP's `task` tool is active.

In OMP, keep `skills.enableSkillCommands` enabled, its default. The extension uses the loaded governance skill's command to verify its file. Disabling skill commands produces stop-delegation guidance even if the skill remains otherwise available. OMP uses the portable governance instructions and its own delegation mechanics; it does not require Pi's execution adapter or `pi-subagents` skill.

When `pi-extension-setup-skills` is also loaded, OMP interactive TUI sessions check its effective `/firstpick-skills` selection. A session choice overrides the exact model profile, which overrides the global default. Legacy session exclusions remain respected. Disabled governance or unreadable profile settings produces stop-delegation guidance regardless of extension load order.

The shared defaults normally live at `~/.pi/webui/settings.json`; `PI_WEBUI_SETTINGS_FILE` selects another file. This package only reads them. OMP print, JSON, RPC and ACP modes do not activate that selector's enforcement, so this extension checks native governance availability in those modes. Saved profiles alone do not impose restrictions when the selector is absent.

## What is loaded

| Situation | Added guidance |
| --- | --- |
| The host is running on Windows | The local `APPEND_WINDOWS.md` policy |
| Delegation tools are enabled | A short instruction to load the enabled `subagent-governance` skill |

When both apply, Windows guidance is added first. Unrelated sessions receive neither addition.

## Setup

- Keep `APPEND_WINDOWS.md` in the configured agent directory when Windows guidance is needed. Defaults are `~/.pi/agent` for Pi and `~/.omp/agent` for OMP. Both honor `PI_CODING_AGENT_DIR`; OMP profiles use their profile's agent directory.
- Install and enable `subagent-governance` before using delegated agents.
- Start a fresh host session after changing the extension, skill selection, or Windows policy.

No separate delegation-policy prompt file is required.

## Privacy and safety

The extension reads the Windows policy locally, only on Windows. Its text becomes system guidance sent to your configured model provider. Treat it as trusted configuration and avoid putting secrets in it.

The delegation addition points the model to the installed governance skill instead of copying the entire policy into every conversation. The extension checks local governance files but does not append their bodies. The model's later skill reads can send those contents to its provider.

## Failure behavior

- A missing Windows policy causes a visible error on Windows but is ignored on other systems.
- Missing, empty or unreadable governance files produce a model-visible configuration error requiring delegation to stop. In Pi, the execution adapter must also be readable and non-empty.
- In OMP, check that the governance skill is enabled and `skills.enableSkillCommands` is true if you receive the configuration error.
- This package checks that required guidance is available. It does not block tool calls, replace runtime safety guards or manage host settings.
