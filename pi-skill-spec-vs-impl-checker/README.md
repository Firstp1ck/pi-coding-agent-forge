# Specification vs implementation checker

Check whether the software does what its specification, plan, or documentation promises.

## Helpful when

- A feature must match written requirements.
- Documentation may be out of date.
- You want to find missing or conflicting behavior before release.

## What to share with Pi

- The specification, plan, README, or issue
- The code or project to compare
- Which requirements matter most

## Try asking

> Compare the retry requirements in issue #42 with this worktree, including uncommitted changes. Trace each requirement to code and relevant checks. Separate implementation gaps from checks you could not run, and report findings without changing files.

## What you’ll get

- A requirement-by-requirement comparison
- Evidence from the implementation
- Missing, conflicting, or uncertain behavior

The result separates what code inspection shows from what relevant checks actually verified.

## Keep in mind

Comparison is read-only. It does not authorize fixes, tracker updates, or saving a report. If either the specification or the implementation is unclear, the result will identify the gap rather than inventing intent.

## Install

```bash
pi install npm:@firstpick/pi-skill-spec-vs-impl-checker
```

Restart Pi if the skill does not appear in your current session.

For Oh My Pi, link a local checkout of this package:

```bash
omp plugin link /path/to/pi-skill-spec-vs-impl-checker
```

The link is user-level and works across projects. Keep the checkout at that path and start a fresh OMP session after linking.

## First comparison

Open the project you want to compare. In Pi, invoke `/skill:spec-vs-impl-checker` with the requirement source and target revision or worktree. In OMP, ask it to read `skill://spec-vs-impl-checker` and compare the same inputs. Use the request above as a starting point, and state which checks it may run.

Review the requirement mapping, both evidence dimensions, and any unresolved decisions before authorizing follow-up changes. Loading the instructions does not prove that the implementation meets its requirements.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.

## Related packages

[Requirements engineering](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-requirements-engineering/README.md) · [Test Plan Generator](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-test-plan-generator/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
