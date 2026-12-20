# Subagent Review Diversity for Pi and OMP

Guides Pi and OMP to use different reviewer providers when usable alternatives exist, without blocking reviews when they do not.

## What you can do

- Receive the same reviewer guidance with Pi delegation tools or OMP’s native task tool.
- Keep worker counts and normal sequential or parallel workflows unrestricted.
- Use different reviewer providers when suitable models are available and unblocked.
- Continue with the same provider or model when alternatives are unavailable, blocked, or fail.

## Install

Install it through Pi:

```bash
pi install npm:@firstpick/pi-extension-subagent-minimum-fanout
```

Restart Pi if the package does not appear in your current session.

For OMP, keep a local checkout of this package and link its directory:

```bash
omp plugin link /absolute/path/to/pi-extension-subagent-minimum-fanout
```

The link is user-level and available across projects. Retain the linked checkout and start a fresh OMP session.

## How to use it

There is no setup for everyday use. Ask your agent to review your change with independent reviewers. With a delegation tool active, it receives guidance to check which providers are usable and record why a fallback was needed.

Worker and workflow launch counts are not restricted. If your workflow requires two reviewers, keep two separate, read-only, fresh-context runs even when they use the same provider or model. Provider reuse needs no waiver.

## Before you start

This is guidance, not an availability detector or a hard review gate. Start a fresh OMP session or reload/restart Pi after updating from the previous blocking version.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, compatibility, security, and troubleshooting information.

## Related packages

[Subagent governance](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-subagent-governance/README.md) · [Model Research](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-model-research/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
