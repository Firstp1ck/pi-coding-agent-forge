# Repository Explorer

Quickly understand an unfamiliar project without reading every file yourself.

## Helpful when

- You need to find where a feature is implemented.
- A change depends on unfamiliar parts of a project.
- You want a map before planning or editing.

## What to share with Pi or OMP

- The repository or folder
- What you need to understand
- Any areas that should be included or ignored

## Try asking

> Map how sign-in works in this repository. Show the key files, important connections, risks, and the evidence needed for a change.

## What you’ll get

- A focused map of relevant files
- Important names and relationships
- Risks, unknowns, and recommended next steps

## Keep in mind

The explorer keeps its output focused. If the request is too broad, a narrower follow-up may be needed. Each exploration also saves local index data and a small effectiveness report for later review.

## Install

```bash
pi install npm:@firstpick/pi-skill-repo-explorer
```

Restart Pi if the skill does not appear in your current session.

For OMP 19.2.1, link a retained local checkout of this package:

```bash
omp plugin link /path/to/pi-skill-repo-explorer
```

Keep that checkout available. The link belongs to your user and works across projects. Start a fresh OMP session in your target project, then ask for the sign-in map above. To inspect the installed instructions without a model call, run `omp read skill://repo-explorer`.

Both hosts need Python 3 on PATH and write access to the installed skill directory for effectiveness reports. Reports and indexes may contain repository paths and code snippets; keep them private.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.

## Related packages

[Architecture Review](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-architecture-review/README.md) · [Technical Debt Tracker](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-tech-debt-tracker/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
