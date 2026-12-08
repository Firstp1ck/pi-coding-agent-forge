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

Windows guidance applies on Windows. Local-model guidance applies when the active model's provider is in the local provider set. Delegation guidance applies when Pi's `subagent` tool or OMP's `task` tool is active.

In OMP, keep `skills.enableSkillCommands` enabled, its default. The extension uses the loaded governance skill's command to verify its file. Disabling skill commands produces stop-delegation guidance even if the skill remains otherwise available. OMP uses the portable governance instructions and its own delegation mechanics; it does not require Pi's execution adapter or `pi-subagents` skill.

When `pi-extension-setup-skills` is also loaded, OMP interactive TUI sessions check its effective `/firstpick-skills` selection. A session choice overrides the exact model profile, which overrides the global default. Legacy session exclusions remain respected. Disabled governance or unreadable profile settings produces stop-delegation guidance regardless of extension load order.

The shared defaults normally live at `~/.pi/webui/settings.json`; `PI_WEBUI_SETTINGS_FILE` selects another file. This package only reads them. OMP print, JSON, RPC and ACP modes do not activate that selector's enforcement, so this extension checks native governance availability in those modes. Saved profiles alone do not impose restrictions when the selector is absent.

## What is loaded

| Situation | Added guidance |
| --- | --- |
| The host is running on Windows | The local `APPEND_WINDOWS.md` policy |
| The active model uses a local provider | The local `APPEND_LOCAL_MODEL.md` guidance, when the file exists and is not empty |
| Delegation tools are enabled | A short instruction to load the enabled `subagent-governance` skill |

Additions appear in that order: Windows, local model, then delegation. Unrelated sessions receive none of them.

## Local-model guidance

Hosted frontier models do not need generic working guidance such as an operating loop or failure-handling steps, so a shared agent policy can keep it out of the always-on prompt. Smaller local models often still benefit from it. Put that text in `APPEND_LOCAL_MODEL.md` in the agent directory, and the extension appends it only for local providers.

| Setting | Effect |
| --- | --- |
| `PI_LOCAL_MODEL_PROVIDERS` unset | Local providers are `lmstudio`, `ollama`, `llama.cpp`, and `llm-gateway` |
| `PI_LOCAL_MODEL_PROVIDERS=lmstudio,vllm` | Replaces the default set; entries are comma-separated and trimmed |
| `PI_LOCAL_MODEL_PROVIDERS=` (empty) | Turns local-model guidance off |

Provider names must match the provider ID shown in your model selection, such as `lmstudio/qwen3-coder`. A provider that points at a hosted API should not be in the set. The variable is read on every turn; set it in the environment that starts Pi or OMP.

The first successful read is cached until the host restarts, like the Windows policy. A missing or unreadable file is skipped silently and checked again on the next local-model turn, so creating the file mid-session takes effect without a restart. Editing an already loaded file requires a fresh session.

## Setup

- Keep `APPEND_WINDOWS.md` in the configured agent directory when Windows guidance is needed, and `APPEND_LOCAL_MODEL.md` there when local models should receive extra guidance. Defaults are `~/.pi/agent` for Pi and `~/.omp/agent` for OMP. Both honor `PI_CODING_AGENT_DIR`; OMP profiles use their profile's agent directory.
- Install and enable `subagent-governance` before using delegated agents.
- Start a fresh host session after changing the extension, skill selection, or Windows policy.

No separate delegation-policy prompt file is required.

## Privacy and safety

The extension reads the Windows policy locally, only on Windows, and the local-model guidance only for local providers. Their text becomes system guidance sent to your configured model provider. Treat it as trusted configuration and avoid putting secrets in it.

The delegation addition points the model to the installed governance skill instead of copying the entire policy into every conversation. The extension checks local governance files but does not append their bodies. The model's later skill reads can send those contents to its provider.

## Failure behavior

- A missing Windows policy causes a visible error on Windows but is ignored on other systems.
- Missing, empty, or unreadable local-model guidance is skipped without an error.
- Missing, empty or unreadable governance files produce a model-visible configuration error requiring delegation to stop. In Pi, the execution adapter must also be readable and non-empty.
- In OMP, check that the governance skill is enabled and `skills.enableSkillCommands` is true if you receive the configuration error.
- This package checks that required guidance is available. It does not block tool calls, replace runtime safety guards or manage host settings.
