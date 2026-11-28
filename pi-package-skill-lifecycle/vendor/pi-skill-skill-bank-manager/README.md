# Skill Bank Manager

Audit your configured Pi skill bank from Pi or Oh My Pi (OMP), then review overlap, cleanup and test plans before taking action.

## Helpful when

- You need an inventory of installed skills and their configured enabled status.
- Several skills appear to cover the same work.
- You want to review missing tests and maintenance work before changing your bank.

## What to share with your agent

- The project directory and configured Pi bank you want to inspect.
- Where to save the audit report.
- Whether you want a test plan or explicitly authorize executing the selected package tests.

## Try asking

> Audit my configured Pi skill bank, save the report to ./skill-bank-audit.md, and propose overlap and prune plans. Do not run tests or change any skills.

## What you'll get

- A Markdown inventory with enabled status, package paths and maintenance signals.
- Likely scope overlaps and recommendations for human review.
- A test plan that executes nothing unless you explicitly set `run: true`.

## Install

This component is vendored in the Skill Lifecycle package. In Pi, install the parent:

```bash
pi install npm:@firstpick/pi-package-skill-lifecycle
```

For an existing local component checkout in OMP 19.2.1:

```bash
omp plugin link /absolute/path/to/pi-skill-skill-bank-manager
```

Keep the linked directory and start a fresh OMP session. See the [technical reference](TECHNICAL.md) for bank selection and compatibility limits.

## How to use it

Run `/skillbank-audit ./skill-bank-audit.md` to write your first report. Then use `/skillbank-overlap` and `/skillbank-prune-plan` to review recommendations. Ask your agent for `skillbank_run_tests` in its default plan mode before authorizing any execution.

## Keep in mind

Audit, overlap and prune operations read skills and write only reports. Recommendations never authorize editing or deleting skills. `run: true` executes discovered package code, including npm lifecycle scripts; use it only with trusted packages. Choose report destinations outside your skill files.

OMP audits the same configured Pi/Agent Skills bank; it does not enumerate OMP's entire native skill inventory or migrate your bank.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, bank configuration, requirements and troubleshooting, and [DEVELOPMENT.md](DEVELOPMENT.md) for contributor checks.
