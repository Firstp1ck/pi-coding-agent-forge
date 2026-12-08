# Technical reference: Performance optimizer

> Deprecated: merged into `performance-boost` (`@firstpick/pi-skill-performance-boost`). Install that package instead; its profiling reference keeps this skill's profiler tables, patterns, and trade-off template. This package is no longer maintained.

Advanced user setup, compatibility, safety, and troubleshooting information.

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Requirements and compatibility

This instruction-only skill provides a profiling workflow, language-specific tool suggestions, complexity guidance, and optimization trade-offs. It adds no executable runtime, dependencies, or required configuration.

Verified locally on Linux with Pi 1.6.0 and OMP 19.2.1. Other platforms and host versions are unverified. Profilers mentioned in the instructions must be installed separately for your language and operating system. Loading the skill does not install those tools or establish that its suggested commands fit your project.

## Pi installation and first use

```bash
pi install npm:@firstpick/pi-skill-performance-optimizer
```

Start a fresh Pi session. Invoke `/skill:performance-optimizer` with the slow operation, input size, baseline timings, and acceptable latency or memory limit. A concrete request might be:

> This import takes 40 seconds and peaks at 3 GB on 500,000 rows. Design a repeatable profiling plan before proposing changes.

## OMP local linking and first use

Keep a local repository checkout and link this package using its absolute path:

```bash
omp plugin link /absolute/path/to/npm-packages/pi-skill-performance-optimizer
```

OMP 19.2.1 stores the link at user level. It remains available when you start OMP in another project. The checkout must stay at the linked path; moving or deleting it breaks the link. This is local linking, not an npm install command for OMP.

Start a fresh OMP session in the project you want to investigate. Ask it to use `performance-optimizer`, provide the slow operation and workload, and request measurements before changes. To inspect the complete instructions without sending a model request, run:

```bash
omp read skill://performance-optimizer
```

A successful read verifies instruction delivery. It does not prove that a model follows the workflow or that an optimization improves your application.

## Safety and operational limits

Profile before optimizing, compare trade-offs, and remeasure after changes. Preserve correctness and use a repeatable workload. Profilers and load tests can consume substantial resources or affect live traffic; use a controlled environment and follow your project's execution policy.

The instructions mention recording findings in `MEMORY.md` and using related skills. This package neither creates that file nor installs related skills. Choose what to retain under your project's privacy and memory rules. Do not put credentials or sensitive profile data into prompts or reports.

## Updates and troubleshooting

- If the skill is missing in Pi, check that the package installation succeeded and start a fresh session.
- In OMP, use `omp plugin list` to inspect linked packages, then `omp read skill://performance-optimizer` to check delivery. If the path moved, link the retained checkout again and start a fresh session.
- If a profiler command is unavailable, select a tool supported by your project and platform. The skill's examples are guidance, not bundled tools.
- For an OMP update, review the changes in your retained checkout and start a fresh session after updating it. To return to an earlier version, use a separate retained checkout at the desired revision and link its package path.

Contributor packaging and preservation checks are in [DEVELOPMENT.md](DEVELOPMENT.md).
