# Design Patterns

> Deprecated: merged into `architecture-review` (`@firstpick/pi-skill-architecture-review`). This package is no longer maintained.

Choose a simple, proven way to organize code when the design choices are not obvious.

## Helpful when

- Several parts of the system need similar behavior.
- You are unsure where responsibilities should live.
- A design is becoming hard to test or extend.

## What to share with Pi

- The problem you are solving
- A small example of the current code or design
- Expected future changes and important constraints

## Try asking

> Help me choose a simple design for these interchangeable payment providers. Explain the options and avoid unnecessary complexity.

## What you’ll get

- A small set of suitable options
- Plain-language benefits and drawbacks
- A recommended approach with an example

## Keep in mind

A named pattern is not automatically better. The simplest design that meets the real need should win.

## Install

```bash
pi install npm:@firstpick/pi-skill-design-patterns
```

Restart Pi if the skill does not appear in your current session.

For OMP, link a local checkout:

```bash
omp plugin link /path/to/pi-skill-design-patterns
```

Keep the checkout available. The user-level link works across projects. In OMP, ask the payment-provider question above and include your language and constraints.

## Technical details

See [TECHNICAL.md](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-design-patterns/TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.

## Related packages

[Architecture Review](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-architecture-review/README.md) · [Code Quality](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-code-quality/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
