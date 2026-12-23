# Technical reference: Codex Fast Mode for Pi and OMP

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

## Install and update

```bash
pi install npm:@firstpick/pi-extension-codex-fast-mode
```

Restart Pi or run `/reload` after updating. Update the Pi Web UI companion too if you use its speed selector. Older companion versions understand only Normal and Fast.

## OMP compatibility

Linux verification covers Pi 1.11.0 and OMP 19.2.1. The same `/fast-mode` command works in both hosts. Node.js 22.19.0 or newer is required for Pi; use the runtime supplied by OMP for OMP.

For OMP, link an absolute package directory with `omp plugin link /absolute/path/to/pi-extension-codex-fast-mode`. The link belongs to your OMP user profile, even if you request project scope. Keep the linked checkout or extracted directory available. Start a fresh session after linking or updating; a successful link alone does not prove the extension loaded.

Run `/fast-mode status` in that fresh session. If the command is unavailable, check OMP's extension loader errors and confirm the linked directory still exists. Starting OMP with `--no-extensions` suppresses linked extension discovery.

Pi and OMP share speed preferences for the same OS user. Both keep branch choices in their own session history.

Local verification exercised native commands and the serialized provider request hook without making an inference request. Model compliance, account eligibility, and upstream tier acceptance remain untested. The Pi Web UI companion described below is a separate Pi integration; this package does not provide an OMP Web UI speed selector.

## Commands

| Command | Result |
| --- | --- |
| `/fast-mode-setup` or `/fast-mode setup` | Open settings in an interactive Pi or OMP terminal |
| `/fast-mode` | Select Fast from Normal, or turn Fast/Ultrafast off |
| `/fast-mode on` | Select Fast, including when leaving Ultrafast |
| `/fast-mode fast` | Select Fast |
| `/fast-mode ultrafast` | Select Ultrafast on a supported subscription model |
| `/fast-mode off` | Remove the speed override |
| `/fast-mode normal` | Remove the speed override |
| `/fast-mode status` | Show the current branch preference and the starting speed before model exceptions |

Arguments are case-insensitive. Mode changes are refused while the host is working or has queued messages; `status` remains available.

### Change one setting from chat

Type `/fast-mode-` for command suggestions. Put a space before each argument. Where the host supports argument completion, `/fast-mode-model` suggests model IDs first, then speeds supported by that model.

| Command | Accepted values or effect |
| --- | --- |
| `/fast-mode-default <speed>` | `normal`, `fast`, `ultrafast` |
| `/fast-mode-remember <value>` | `on`, `off` |
| `/fast-mode-model <id> <speed>` | `normal`, `fast`, `ultrafast` where supported, or `inherit` to remove the override |
| `/fast-mode-models` | List supported speeds and saved choices for all models |
| `/fast-mode-activation <scope>` | `interactive`, `all` |
| `/fast-mode-confirmation <frequency>` | `always`, `once` per session, `never` |
| `/fast-mode-warnings <frequency>` | `always`, `first`, `never` |
| `/fast-mode-footer <visibility>` | `always`, `enabled` only, `hidden` |
| `/fast-mode-startup <value>` | `on`, `off` |
| `/fast-mode-settings` | Show saved settings and model overrides |
| `/fast-mode-reset` | Restore all defaults after confirmation |

Changes save immediately in terminal chat and the Pi Web UI. Resetting preferences and switching Ultrafast confirmation to `never` require approval. Print and JSON runs cannot save preferences with these commands. You can still inspect settings and models while the session is busy.

For example, `/fast-mode-model gpt-6-astra ultrafast` sets a preference for new sessions. Use `/fast-mode ultrafast` to change the current branch. Changing the default keeps your **Remember last used mode** setting. Run `/fast-mode-remember off` to use the fixed default.

## Settings

Run `/fast-mode-setup`. Select a row to edit it. **Save and close** writes your changes. Escape goes back from a submenu and discards the draft from the main menu.

| Setting | Choices and behavior |
| --- | --- |
| Default mode | Normal (default), Fast or Ultrafast. Turn off remembering to use this fixed mode. Normal leaves the provider's existing speed alone. |
| Remember last used mode | No (default) or Yes. Yes starts with the current preference and remembers subsequent manual terminal choices, including Normal. |
| Per-model preferences | No exceptions by default. Select a model, then Inherit, Normal, Fast or Ultrafast where supported. Inherit removes the exception. |
| Automatic activation | Interactive only (default) covers terminal sessions. All sessions also includes RPC, print and JSON runs. |
| Ultrafast confirmation | Always (default) asks on each activation in the terminal. Once per session asks until you approve. Never allows activation without asking. |
| Usage warnings | First time (default) warns once per speed. Always warns on each activation. Never suppresses these notices. Confirmation is separate. |
| Footer indicator | When enabled (default), Always or Hidden. The Web UI can still read the selected speed. |
| Startup notification | Off (default) or On to show the selected speed when the terminal opens a session. |
| Reset to defaults | Clears model exceptions, remembered speed and warning history when you save. Existing branch selections stay in place. |

Settings live in `$XDG_CONFIG_HOME/codex-fast-mode/settings.json` or `~/.config/codex-fast-mode/settings.json` when the environment variable is unset. Project files do not control these preferences.

### Which speed applies?

A new session uses the model exception first, then the remembered speed if enabled, then the fixed default. A model without the requested speed stays in Normal. Switching models in a new session uses the preferences it started with until you choose a speed manually. A manual choice applies to the branch. Resuming, reloading or navigating history restores the saved branch choice. Old sessions without a choice stay in Normal.

An automatic selection applies only to its model. A manual Ultrafast selection also stays tied to its model. If you change models, check `/fast-mode status` for an inactive preference. Manual Fast continues to apply across subscription-backed Codex models.

Non-terminal sessions skip automatic Ultrafast when confirmation is required. The Pi Web UI has its own confirmation for explicit Ultrafast selection and reads the supported models from the extension. Older Web UI versions only offer GPT-6 Astra. Disabling its integration clears active overrides in live tabs. Web UI commands never change the remembered terminal speed.

## Eligibility and credit use

The model list follows [OpenAI's subscription speed table](https://learn.chatgpt.com/docs/pricing#speed-multipliers). You can set a preference before configuring a model in Pi or OMP. The extension only changes requests through the subscription-backed `openai-codex` provider. API-key billing and other providers, including Anthropic, are unaffected.

| Supported speeds | Models |
| --- | --- |
| Fast and Ultrafast | GPT-6.2 Astra, GPT-6.2 Sol, GPT-6.1 Sol, GPT-6 Astra |
| Fast | GPT-6.3 Astra, GPT-6.1 Terra, GPT-6 Sol, GPT-6 Luna |

Fast can use up to 2.5× Standard included usage. Ultrafast uses 6× or 8× included usage and can cost up to 6× in purchased credits or pay-as-you-go usage. Rates depend on the model, plan and billing agreement. These figures describe cost, not a guaranteed speed increase.

Check [plan, workspace and residency requirements](https://learn.chatgpt.com/docs/agent-configuration/speed) before choosing Ultrafast. Pro eligibility varies by model. Enterprise and Edu workspaces may need an eligible billing agreement and administrator approval. Spend controls still apply.

The footer and status command report your preference. Only OpenAI can confirm which tier served the request.

## Migration and rollback

Old on/off session preferences restore as Fast/Normal. Existing `on`, `off`, and bare-toggle commands keep working.

Before downgrading to an older extension, run `/fast-mode off` on branches where you selected Ultrafast. Versions without setup ignore the settings file and model bindings. Boolean-only versions restore Ultrafast as Fast. An older Web UI cannot accurately display the new mode; update it or use the command directly and inspect `/fast-mode status`.

## Privacy and troubleshooting

The extension does not inspect credentials or account plans, change authentication, select or register models, or make a separate network request.

- **A model is missing in the host.** Update Pi or configure the model through Pi's supported model setup. This extension does not add it.
- **Ultrafast cannot be selected.** Check that you selected a supported model through the subscription-backed Codex provider and that Pi is idle.
- **OpenAI rejects the request.** Verify plan eligibility, workspace access, spend controls, and inference residency. Use `/fast-mode fast` or `/fast-mode off` if Ultrafast is unavailable.
- **A selected mode is inactive.** Inspect `/fast-mode status` and the current model. The preference may have been restored from another branch.

If settings cannot be read, the extension uses safe defaults. Check file permissions and repair or move the invalid file before saving again. If a save was interrupted, close other sessions and move any leftover `settings.json.pending` aside before retrying.

No automatic downgrade is attempted after an upstream rejection. Changing modes is an explicit user choice.
