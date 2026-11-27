# Technical reference: Bug Reporter

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

A Pi skill for tasks involving defects, regressions, failed tests, unexpected behavior, or spec mismatches are found. Produces structured reproducible bug reports with severity, evidence, environment, and actionable next steps.

## Install

```bash
pi install npm:@firstpick/pi-skill-bug-reporter
```

## OMP compatibility

OMP 19.2.1 can load the skill from a locally linked checkout:

```bash
omp plugin link /path/to/pi-skill-bug-reporter
omp read skill://bug-reporter
```

The link is stored in your OMP user configuration and is available across projects. Keep the checkout at that path and start a fresh session after linking. Ask for the bug-reporter skill and provide reproduction details; instruction delivery does not guarantee the model follows every instruction.

## Configuration

No required configuration.

## Example view

```text
User: Turn this failing checkout flow into a reproducible bug report with severity, exact evidence, environment, likely cause, and any workaround.
Agent: Produces the required bug-report structure while separating confirmed facts from analysis.
```
