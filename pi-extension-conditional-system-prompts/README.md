# Conditional system prompts for Pi and OMP

Loads only the extra system guidance that matches the current platform and enabled tools.

## What you can do

- Loads Windows-specific guidance only on Windows.
- Loads delegation safety guidance only when delegation is available.
- Keeps unrelated sessions free of extra instructions.
- Requires delegation to stop if governance guidance is missing.

## Install

Install it through Pi:

```bash
pi install npm:@firstpick/pi-extension-conditional-system-prompts
```

Restart Pi if the package does not appear in your current session.

For OMP 19.2.1, link a local checkout and start a fresh session:

```bash
omp plugin link /path/to/pi-extension-conditional-system-prompts
omp
```

## How to use it

There is no normal command to learn. The extension adds matching guidance before each turn. Enable delegation in your host to receive governance instructions; sessions without delegation tools receive no delegation addition.

## Before you start

The Windows prompt requires `APPEND_WINDOWS.md` in your host's configured agent directory; it is not bundled with this package. Delegation guidance requires the `subagent-governance` skill to be enabled and readable. Pi also requires that skill's Pi execution adapter. OMP requires skill commands to remain enabled.

When you also use OMP's `/firstpick-skills` selector in the interactive terminal, keep governance enabled in its effective global, model or session selection. Missing or excluded governance produces system guidance requiring delegation to stop. This is an instruction to the model, not a tool-call blocker.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, configuration, compatibility, security, and troubleshooting information.
