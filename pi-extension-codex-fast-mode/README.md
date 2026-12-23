# Codex Fast Mode for Pi and OMP

Choose Normal, Fast, or Ultrafast processing for subscription-backed Codex sessions in Pi or Oh My Pi, also called OMP.

## What you can do

- Set a starting speed or remember your last choice from chat or the settings menu.
- Choose a different speed for each supported model in a separate model list.
- Switch between Normal, Fast and Ultrafast on the current branch.
- Check your selected mode with `/fast-mode status`.
- Leave other providers and API-key billing unchanged.

## Install

```bash
pi install npm:@firstpick/pi-extension-codex-fast-mode
```

Restart Pi or run `/reload` after installing or updating the extension.

For OMP 19.2.1, keep a local checkout or extracted package and link its absolute directory:

```bash
omp plugin link /absolute/path/to/pi-extension-codex-fast-mode
```

This creates a user-level link. Keep that directory available and start a fresh OMP session. Then select a subscription-backed Codex model and run `/fast-mode on`, followed by `/fast-mode status`.

## How to use it

Type `/fast-mode-` in chat to see the settings commands. For example, run these one at a time to start new sessions in Fast, keep GPT-6 Luna in Normal and check what you saved.

```text
/fast-mode-default fast
/fast-mode-model gpt-6-luna normal
/fast-mode-settings
```

Use `/fast-mode-models` to list supported speeds and exceptions. Run `/fast-mode-model gpt-6-luna inherit` to remove the exception.

If you prefer a menu, run `/fast-mode-setup` or `/fast-mode setup` in a Pi or OMP terminal. Choose **Default mode**, select **Fast**, then choose **Save and close**. New interactive sessions will start in Fast on supported models. The current session keeps its speed.

Open **Per-model preferences** to edit exceptions, then choose **Back** and **Save and close**.

To change only the current branch, select a subscription-backed Codex model and run `/fast-mode on` to request Fast processing. Run `/fast-mode status` to inspect the preference, or `/fast-mode off` to stop overriding the request tier.

For Ultrafast, select a supported model such as **GPT-6 Astra** through the `openai-codex` provider, check the requirements below, then run:

```text
/fast-mode ultrafast
/fast-mode status
```

- `/fast-mode` switches Normal to Fast, or turns either enabled mode off.
- `/fast-mode on` or `/fast-mode fast` selects Fast.
- `/fast-mode ultrafast` requests Ultrafast for the selected model.
- `/fast-mode off` or `/fast-mode normal` removes the override.
- `/fast-mode status` reports the branch preference and starting speed.

The updated Pi Web UI companion also offers Normal, Fast, and Ultrafast under Codex Usage. It asks you to confirm the higher cost before selecting Ultrafast.

## Before you start

**Fast and Ultrafast can use more of your allowance or credits.** Ultrafast can use up to 8× the included usage of Normal. Check [plan eligibility and rates](https://learn.chatgpt.com/docs/pricing#speed-multipliers) before enabling it. Choosing **All sessions** and **Never** for confirmation can apply Ultrafast to unattended jobs.

The extension starts in Normal unless you change the settings. It cannot verify plan access or whether OpenAI honored a request. Wait until the session is idle before changing speed.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for all commands, eligibility, credit use, migration, and troubleshooting.

## Related packages

[Token and cost statistics](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-stats/README.md) · [Model Research](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-model-research/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
