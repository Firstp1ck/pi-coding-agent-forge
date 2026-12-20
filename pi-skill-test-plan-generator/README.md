# Test Plan Generator

Turn requirements, changes, or a bug report into a practical test plan ordered by risk and value.

## Helpful when

- A feature needs test coverage.
- A bug fix could cause regressions.
- You need to decide what to test manually and automatically.

## What to share with Pi or OMP

- The canonical requirement, issue, diff, or plan you already have
- Relevant code, existing tests, and available execution evidence
- Important user journeys, risks, platforms, and time limits

## Try asking

> Plan tests for this cancellation fix using the issue, diff, and existing tests. Identify the outcome each test must detect, its priority, and any unverified behavior.

## What you’ll get

- Tests grouped by type and priority
- Expected results and important test data
- Coverage gaps and suggested order

You can start from a small diff or bug report; the result separates proposed checks from verified behavior.

## Keep in mind

The plan describes what should be tested; it does not prove the tests were run or passed.

## Install

```bash
pi install npm:@firstpick/pi-skill-test-plan-generator
```

Restart Pi if the skill does not appear in your current session.

For OMP, link a local checkout or an extracted copy of this package:

```bash
omp plugin link /path/to/pi-skill-test-plan-generator
```

The link is user-level and works across projects. Keep the linked directory available and start a fresh OMP session.

## First use in OMP

Open the project you want to plan tests for and ask:

> Use test-plan-generator to plan tests for this cancellation fix using the issue, diff, and existing tests. Map each requirement to an independent expected outcome and mark existing evidence separately from proposed checks. Produce a plan only; do not edit or run tests.

OMP instruction delivery is verified on Linux with OMP 19.2.1. It does not prove that the model follows the guidance or that any proposed test exists or passes.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.

## Related packages

[Acceptance Tester](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-acceptance-tester/README.md) · [Bug Reporter](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-bug-reporter/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
