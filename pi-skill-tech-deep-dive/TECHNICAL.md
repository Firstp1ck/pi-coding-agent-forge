# Technical reference: Tech Deep Dive

> Deprecated: merged into `research-orchestration` (`@firstpick/pi-skill-research-orchestration`). Install that package and ask it for a technology comparison; the scoring rubric, source minimums, and templates are unchanged. This package is no longer maintained.

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

Use this skill in Pi or OMP to compare technologies against a specific decision, constraints, and current approach.

## Install

```bash
pi install npm:@firstpick/pi-skill-tech-deep-dive
```

Restart Pi after installation if necessary. Ask it to use `tech-deep-dive` and provide the decision, candidates, constraints, and depth.

For OMP, obtain a local copy of the package, then run:

```bash
omp plugin link /path/to/pi-skill-tech-deep-dive
```

Use the package directory, not its parent repository. OMP 19.2.1 stores this as a user-level link available from other projects. Keep the directory available at that path, including after updates. Start a fresh OMP session after linking or updating. If you move the directory, link its new path and check delivery again.

From a project directory, check that OMP can read the skill:

```bash
omp read skill://tech-deep-dive
```

The output should contain the source-depth requirements, the eight scoring criteria, and the five-step evaluation process. This checks instruction delivery without making a model request. It does not check a model's research or recommendations. Local linking and archive verification do not establish registry installation support in OMP.

## Configuration

The package has no required settings, dependencies, executable helpers, or bundled research sources. Your host supplies model access and any research tools. Loading the instructions does not grant tool access or delegation permission.

Choose standard or deep research in your request. Standard calls for at least three distinct sources per candidate; deep calls for at least eight. The instructions require explicit disclosure when sources fall short. Provide weights or deal-breakers when equal weighting would misrepresent your decision.

## Compatibility and limits

Delivery and discovery were checked on Linux with OMP 19.2.1 and Pi 1.6.0, using both the source directory and an extracted local npm archive. Other host versions and platforms are unverified.

The skill guides criteria scoring, candidate research, comparison, and recommendations. It preserves your requested output structure. Scores depend on the use case and evidence; they are not measured guarantees. Check version-sensitive claims, licenses, benchmark conditions, and uncertain estimates before acting.

Parallel research and optional delegation depend on the active runtime and existing authorization. Host instructions and permissions still apply. This package does not install tools, run research, or change project files by itself.

## Privacy and authorization

Share only the project context needed for the comparison. Do not include credentials, private customer data, or confidential source material in external searches. Decide what information your research tools may send before requesting research.

A recommendation does not authorize an installation, purchase, migration, external post, or configuration change. Give separate scope for any follow-up action. Instruction delivery alone does not prove model compliance or recommendation quality.

## Example view

```text
Request: Use tech-deep-dive at standard depth to compare SQLite and PostgreSQL for an offline desktop app. Report only and state evidence gaps.
Expected report structure: Decision and constraints, candidate scores with sources, comparison, recommendation, trade-offs, and uncertainty.
```

## Troubleshooting

- If OMP cannot read the URI, check that the linked package directory still exists. Link that directory again and start a fresh session.
- If Pi does not list the skill, check installation and restart Pi.
- If the host lacks research tools or access to sources, state the missing evidence rather than treating the source minimum as satisfied.
- If the skill loads but the report omits criteria or sources, request those sections explicitly and check the evidence yourself. Loading the skill cannot enforce the report's content.

See [DEVELOPMENT.md](DEVELOPMENT.md) for delivery and packaging verification.
