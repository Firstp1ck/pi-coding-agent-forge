# Technical reference: Tech Debt Tracker

Advanced user inputs, evidence, compatibility, and limitations.

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Installation and compatibility

This package contains portable instructions. Delivery and discovery were verified on Linux with Pi 1.6.0 and OMP 19.2.1. Other host versions and platforms are unverified. The skill does not install a tracker or provide an automated prioritization service.

For Pi:

```bash
pi install npm:@firstpick/pi-skill-tech-debt-tracker
```

Restart Pi if the skill is missing from the current session.

For OMP, use a retained local package checkout:

```bash
omp plugin link /path/to/pi-skill-tech-debt-tracker
```

OMP 19.2.1 stores this link at user level, so the skill is available across projects. The link points to the checkout rather than copying it. Keep that directory available, and start a fresh session after linking or updating it. No additional package dependencies or skill-specific settings are required.

To check instruction delivery without a model request:

```bash
omp read skill://tech-debt-tracker
```

This displays the instructions. Successful delivery does not establish that a model follows the policy or that a proposed debt priority is correct.

## Backlog ownership

Use the existing project tracker, debt record, or agreed repository location. Reviews return candidates in the conversation unless updates were requested. No automatic registry is created in global agent memory, and identifying a canonical tracker does not authorize changing it.

## Evidence and prioritization

A candidate needs a demonstrated maintenance cost, explicit trade-off, or supported upcoming risk. Useful evidence includes recurring cross-module changes, reproduction steps, measured verification costs, or affected supported consumers. Keep forecasts distinct from observed costs.

Severity alone does not produce a deadline. Consider recurrence, consequence, exposure, cost of delay, dependencies, and effort uncertainty. Priority remains a proposal unless the responsible user or project process has decided it. A small abstraction or duplicated expression is not automatically debt.

## Useful records

Preserve existing identifiers and link the evidence, affected area, remedy, contract to preserve, verification, ownership, and uncertainty. Accepted trade-offs retain their reason and a condition for revisiting them. Link a decision record rather than copying its rationale into another source of truth.

## Resolution and history

A closed ticket is not implementation evidence. Check the promised change and verification before marking debt resolved, and retain residual work. Report trends only when comparable historical records exist. Review cadence follows the project or user's choice rather than a universal debt-sprint schedule.

Registry edits preserve unrelated entries. External issue creation, code changes, and dependency installation remain separate actions requiring existing authorization.

## Privacy and troubleshooting

Share only project evidence you are authorized to provide. The skill adds guidance to your agent; your host and selected provider determine how conversation content is processed. Linking or reading the instructions does not require a provider account or inference call.

If OMP cannot find the skill, check that the linked directory still exists, repeat the link command with its absolute path, and start a fresh session. Run the read command from another project to check user-level availability. If Pi cannot find it, confirm installation and restart Pi. Missing repository evidence should remain an explicit uncertainty in the report.
