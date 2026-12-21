# Stats for Pi and OMP

See where your Pi or OMP tokens and model costs are going over time.

![Token stats dashboard](https://unpkg.com/@firstpick/pi-extension-stats/images/stats_v0.1.2.png)

## What you can do

- Shows daily token and cost history.
- Compares model usage and expensive sessions.
- Explains how much of the initial prompt comes from Pi, tools, and context.
- Shows cache use, trends, and projected cost.
- Marks incomplete Ollama Cloud cost data instead of presenting missing prices as free usage.

## Install

Install it through Pi:

```bash
pi install npm:@firstpick/pi-extension-stats
```

Restart Pi if the package does not appear in your current session.

The OMP checkout needs `@firstpick/pi-utils` 0.3.3 or later in the 0.3 series. For OMP 19.2.1, link the package with `omp plugin link /absolute/path/to/pi-extension-stats`. Keep the checkout in place and start a fresh OMP session. Use `/firstpick-stats` because OMP has its own `/stats` command. See the [development guide](DEVELOPMENT.md#isolated-local-setup) for local verification.

## How to use it

Start with:

```text
/stats
```

This shows the most recent 14 days. Use `/stats 30` for a longer period or `/stats all` for everything available.

In OMP, open `/firstpick-stats`. Native `/stats` remains OMP's own dashboard. Use `/firstpick-stats views` to choose a focused view. Arrow keys and Page Up/Down scroll the package dashboard; Ctrl+D opens prompt details, Ctrl+V opens the view chooser, and Escape closes it.

Focused views:

- `/stats tokens` — show what is using the current conversation space.
- `/stats-pi` — estimate how much space Pi’s starting instructions and tools use.
- `/stats-model-compare` — compare model usage and cost.
- `/stats-most-expense` — find the most expensive sessions.
- `/stats-cost-trend` — view recent spending direction and projections.
- `/stats-cache` — show Cached-input share (cache-read tokens as a share of prompt-side input and cache tokens), cache reads and writes, and the token mix.

The focused command names are the same in both hosts. OMP analyzes its native prompt blocks and active tools; Pi keeps its export-backed estimate. These are estimates, separate from recorded provider usage.

`/calibrate` sends one probe to improve the starting-prompt estimate. If the current branch has no conversation messages or summaries, it uses that session and keeps your selected model. Otherwise, it opens a separate session using OMP's selected model or Pi's configured session default; your original conversation stays available. OMP requires a saved session for a separate probe, but can calibrate an unused session under `--no-session`. This can incur a model charge. `/calibrate current` uses existing suitable usage without sending a new probe.

## Cost estimates

The extension displays the cost saved in each session. For Ollama Cloud, that value is an estimate based on the rates supplied by the provider package when the request ran. Historical totals may not match current Ollama pricing or your billed amount.

When an Ollama Cloud message has token usage but no recorded cost, `/stats` reports its cost as unavailable and marks the total as partial.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, configuration, compatibility, security, and troubleshooting information.

## Related packages

[Git and token status](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-git-footer-status/README.md) · [Codex Fast Mode](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-codex-fast-mode/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
