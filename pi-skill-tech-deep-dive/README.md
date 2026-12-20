# Technology Deep Dive

> Deprecated: merged into `research-orchestration` (`@firstpick/pi-skill-research-orchestration`). This package is no longer maintained.

Compare technologies against your real needs and choose with evidence instead of hype.

## Helpful when

- You are choosing a library, framework, service, model, or database.
- Several options look similar.
- The long-term ecosystem and maintenance risk matter.

## What to share with Pi or OMP

- The decision and options being considered
- Must-have needs and deal-breakers
- Budget, team experience, and time horizon

## Try asking

> Compare these database options for our offline desktop app. Score them against our needs and recommend the best fit.

## What you’ll get

- Decision criteria and a scored comparison
- Ecosystem, maintenance, and adoption risks
- A recommendation with alternatives

## Keep in mind

A recommendation can change when priorities change. Make important constraints explicit so the comparison reflects your situation. Check sources and stated uncertainty before acting. Loading the skill does not authorize purchases, migrations, installations, or delegation beyond your runtime's permissions.

## Install

For Pi:

```bash
pi install npm:@firstpick/pi-skill-tech-deep-dive
```

Restart Pi if the skill does not appear in your current session.

For OMP, keep a local copy of this package and link its directory:

```bash
omp plugin link /path/to/pi-skill-tech-deep-dive
```

This creates a user-level link available across projects. Keep the linked directory in place and start a fresh OMP session. You can check that OMP can read the instructions without starting a research task:

```bash
omp read skill://tech-deep-dive
```

Then ask Pi or OMP to use `tech-deep-dive` with your candidates, constraints, and chosen depth. For example: "Use tech-deep-dive at standard depth to compare SQLite and PostgreSQL for an offline desktop app. State gaps in the evidence. Produce a report only; do not install or migrate anything."

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.

## Related packages

[Research Orchestration](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-research-orchestration/README.md) · [Competitor Analysis](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-competitor-analysis/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
