# Research Orchestration

Research engineering questions, pick between technologies, or look up a fact with cited passages, and keep the evidence and its gaps visible.

## Helpful when

- A decision depends on several different topics and the sources need to fit together.
- You are choosing a library, framework, database, API, or tool and want the options scored against your needs.
- You need a quick, cited answer from documentation and want to know plainly whether the sources support it.

## What to share with Pi or OMP

- The main decision or final deliverable
- The questions that must be answered
- Required source quality, date range, and boundaries

## Try asking

> Research this platform decision across security, cost, ease of use, and operations. Combine the evidence and check the final citations.

> Compare SQLite and PostgreSQL for an offline desktop app at standard depth. Score both against our needs and recommend one; do not install or migrate anything.

> Does the current ripgrep documentation say `--json` output includes match offsets? Quote the passage and tell me if the answer is supported, partial, conflicting, or insufficient.

## What you’ll get

- A clear research breakdown, or a scored comparison with a recommendation and its trade-offs
- Combined findings without duplicated work
- Gap, source, and citation checks, and for quick lookups an explicit supported, partial, conflicting, or insufficient outcome

## Keep in mind

Broader research can still leave unanswered questions. A technology recommendation can change when your priorities change, so state important constraints. For scientific claims, use the Deep Research skill instead. Engineering claims use version-matched documentation, source code, and relevant observations. The skill also handles narrow engineering investigations without requiring a private workspace, background agents, or saved history. Saving a report follows your request and repository conventions.

## Install

```bash
pi install npm:@firstpick/pi-skill-research-orchestration
```

Restart Pi if the skill does not appear in your current session.

### Use with OMP

With OMP 19.2.1 installed, link a local checkout of this package:

```bash
omp plugin link /absolute/path/to/pi-skill-research-orchestration
```

Keep the checkout available. This user-level link makes the skill available across projects. Start a fresh OMP session, then ask:

> Load research-orchestration and compare the documented retry behavior in these two SDK versions. Use the supplied release notes and source files, mark evidence gaps, and answer in chat.

To check instruction delivery without starting research:

```bash
omp read skill://research-orchestration
```

## Replaces Tech Deep Dive

This skill now includes the scoring workflow from the retired Tech Deep Dive skill (`@firstpick/pi-skill-tech-deep-dive`) and the bounded lookup workflow from Small Model Reliability's retired `evidence-first-retrieval` skill. Ask for a technology comparison or a cited lookup here instead.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.

## Related packages

[Deep Research](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-deep-research/README.md) · [Competitor Analysis](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-competitor-analysis/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
