# Research Orchestration

Organize a broad research project so separate questions, sources, and conclusions fit together.

## Helpful when

- A decision depends on several different topics.
- Multiple researchers or passes need coordination.
- You need a final check for gaps and weak citations.

## What to share with Pi or OMP

- The main decision or final deliverable
- The questions that must be answered
- Required source quality, date range, and boundaries

## Try asking

> Research this platform decision across security, cost, ease of use, and operations. Combine the evidence and check the final citations.

## What you’ll get

- A clear research breakdown
- Combined findings without duplicated work
- Gap, source, and citation checks

## Keep in mind

Broader research can still leave unanswered questions. Engineering claims use version-matched documentation, source code, and relevant observations. The skill also handles narrow engineering investigations without requiring a private workspace, background agents, or saved history. Saving a report follows your request and repository conventions.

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

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.
