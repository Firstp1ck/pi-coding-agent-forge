# Performance optimizer

> Deprecated: merged into `performance-boost` (`@firstpick/pi-skill-performance-boost`). This package is no longer maintained.

Find what is actually making software slow or resource-heavy before changing it.

## Helpful when

- An app, page, or task feels slow.
- CPU, memory, or cost is unexpectedly high.
- You need to compare possible improvements.

## What to share with Pi

- What feels slow and how it is measured
- The relevant code or system
- Typical workload and acceptable performance

## Try asking

> Find why this endpoint is slow under normal load. Start with measurements, identify the main cause, and compare the safest fixes.

## What you'll get

- A measurement and profiling plan
- The most likely bottlenecks with evidence
- Fix options and expected trade-offs

## Keep in mind

Optimization without measurement often makes code harder without making it faster. Results should be checked with a repeatable test.

## Install

```bash
pi install npm:@firstpick/pi-skill-performance-optimizer
```

Start a fresh Pi session, then use the example request above or invoke `/skill:performance-optimizer` with your workload and timing target.

### OMP local install

With OMP installed, keep a local checkout of this repository and link the package by its absolute path:

```bash
omp plugin link /absolute/path/to/npm-packages/pi-skill-performance-optimizer
```

The link is user-level and works across projects. Keep the checkout available at that path. Start a fresh OMP session in your project, then ask:

> Use performance-optimizer to investigate this endpoint's 2-second response time. Plan measurements first and compare fixes before changing code.

You can inspect the installed instructions without a model request:

```bash
omp read skill://performance-optimizer
```

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.

## Related packages

[Performance Boost](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-performance-boost/README.md) · [Code Quality](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-code-quality/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
