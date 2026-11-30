# Technical reference: Codex Fast Mode for Pi and OMP

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

## Install and update

```bash
pi install npm:@firstpick/pi-extension-codex-fast-mode
```

Restart Pi or run `/reload` after updating. Update the Pi Web UI companion too if you use its speed selector. Older companion versions understand only Normal and Fast.

## OMP compatibility

Linux verification covers Pi 1.6.0 and OMP 19.2.1. The same `/fast-mode` command works in both hosts. Node.js 22.19.0 or newer is required for Pi; use the runtime supplied by OMP for OMP.

For OMP, link an absolute package directory with `omp plugin link /absolute/path/to/pi-extension-codex-fast-mode`. The link belongs to your OMP user profile, even if you request project scope. Keep the linked checkout or extracted directory available. Start a fresh session after linking or updating; a successful link alone does not prove the extension loaded.

Run `/fast-mode status` in that fresh session. If the command is unavailable, check OMP's extension loader errors and confirm the linked directory still exists. Starting OMP with `--no-extensions` suppresses linked extension discovery.

The preference stays with the active branch across session switches, new sessions, branch creation, and tree navigation. New empty sessions start in Normal. Old boolean-only preferences restore as Fast or Normal. State lives in the host's session records; the extension adds no separate settings file.

Local verification exercised native commands and the serialized provider request hook without making an inference request. Model compliance, account eligibility, and upstream tier acceptance remain untested. The Pi Web UI companion described below is a separate Pi integration; this package does not provide an OMP Web UI speed selector.

## Commands

| Command | Result |
| --- | --- |
| `/fast-mode` | Select Fast from Normal, or turn Fast/Ultrafast off |
| `/fast-mode on` | Select Fast, including when leaving Ultrafast |
| `/fast-mode fast` | Select Fast |
| `/fast-mode ultrafast` | Select Ultrafast for subscription-backed GPT-6 Astra |
| `/fast-mode off` | Remove the speed override |
| `/fast-mode normal` | Remove the speed override |
| `/fast-mode status` | Report the current branch's preference |

Arguments are case-insensitive. Mode changes are refused while the host is working or has queued messages; `status` remains available.

Normal is the default. The preference belongs to the active session branch and is restored when that branch is resumed or navigated. Normal leaves any existing provider request tier unchanged rather than forcing Standard processing.

## Eligibility and credit use

Both enabled modes apply only to subscription-backed Codex requests through the `openai-codex` provider. API-key billing and other providers are unchanged.

### Fast

Fast processing depends on model and account support. Current Codex documentation lists 2.5× Standard included subscription usage and 2× Standard purchased-credit or Enterprise pay-as-you-go usage for supported models. GPT-5.5 and GPT-5.6 have a documented 1.5× speed increase; other supported models have different speed characteristics.

### Ultrafast

This extension limits Ultrafast to the exact GPT-6 Astra model. Select it yourself before running `/fast-mode ultrafast`; selecting Ultrafast with another model is rejected without changing your preference.

Current OpenAI requirements and charges are:

- Pro $500 or eligible Enterprise/Edu plans. Other self-serve plans do not qualify at launch, even with purchased credits.
- 8× Standard included subscription usage or 6× purchased-credit/pay-as-you-go usage. Enterprise billing follows the workspace agreement.
- Enterprise owners must enable the appropriate workspace access; per-user spend controls still apply.
- Eligible Enterprise agreements are credit-based or USD usage-based, and eligible Edu plans use credits. Legacy rate-limit-based Enterprise plans are unsupported.
- Workspaces requiring inference residency outside the United States are unsupported. Workspace location alone does not determine eligibility.

These usage multipliers are charges, not promised speedups or task-completion times. Provider terms can change. See [Codex speed and billing](https://developers.openai.com/codex/speed) for current requirements.

## Status and model changes

The footer and `/fast-mode status` report your preference, not confirmation that OpenAI served that tier. Account eligibility and upstream acceptance remain authoritative.

If you switch models or restore an Ultrafast branch while another model is selected, the preference stays Ultrafast but requests for that model are unchanged. `/fast-mode status` identifies it as inactive. Switch back to subscription-backed GPT-6 Astra or select another mode explicitly.

The updated Web UI disables the Ultrafast option for other models and asks for cost confirmation before selecting it. Turning off the optional integration removes either enabled override from live tabs before hiding the control.

## Migration and rollback

Old on/off session preferences restore as Fast/Normal. Existing `on`, `off`, and bare-toggle commands keep working.

Before downgrading to an older extension, run `/fast-mode off` on branches where you selected Ultrafast. Older versions restore a saved Ultrafast preference as Fast, not Ultrafast. An older Web UI cannot accurately display the new mode; update it or use the command directly and inspect `/fast-mode status`.

## Privacy and troubleshooting

The extension does not inspect credentials or account plans, change authentication, select or register models, or make a separate network request.

- **GPT-6 Astra is missing:** update Pi or configure the model through Pi's supported model setup. This extension does not add it.
- **Ultrafast cannot be selected:** check that the selected model is GPT-6 Astra through the subscription-backed Codex provider and that Pi is idle.
- **OpenAI rejects the request:** verify plan eligibility, workspace access, spend controls, and inference residency. Use `/fast-mode fast` or `/fast-mode off` if Ultrafast is unavailable.
- **A selected mode is inactive:** inspect `/fast-mode status` and the current model. The preference may have been restored from another branch.

No automatic downgrade is attempted after an upstream rejection. Changing modes is an explicit user choice.
