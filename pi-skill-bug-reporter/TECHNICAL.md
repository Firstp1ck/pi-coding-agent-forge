# Technical reference: Bug Reporter

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

Use for requested bug reports or tracked QA findings. Routine debugging and intermediate test failures do not require a formal report. Prefer the repository or issue tracker template; omit fields that do not apply.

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

## Format and severity

Your project's issue template and severity names take precedence. Fields without content are left out. When several bugs are reported in one pass and there is no tracker, they are numbered `BUG-001`, `BUG-002` and keep that number after a fix.

For a retest, name the version that contains the fix. The skill does not pull or switch branches in your checkout.

## Example view

```text
User: Turn this failing checkout flow into a bug report for our tracker.
Agent: Reads your issue template, checks for an existing issue, reproduces the failure and returns a draft with the shortest steps.
```
