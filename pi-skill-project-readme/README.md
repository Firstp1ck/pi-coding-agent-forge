# Project README

Create or improve a project README that matches its audience, uses verified repository facts, and keeps optional sections relevant.

## Helpful when

- You are starting a README for an existing project.
- A README has grown inconsistent, incomplete, or hard to scan.
- You want to audit whether a README serves users without exposing contributor-only detail.

## What to share with Pi

- The repository and whether you want to create, update, harmonize, or review its README
- Whether you want advanced user or contributor documents alongside it
- The primary audience and any repository-specific documentation rules
- Important user workflows, safety constraints, and verified image paths

## Try asking

> Update this CLI project's README for end users. Preserve its verified usage and safety warnings, and ask me separately whether to create TECHNICAL.md for advanced users and DEVELOPMENT.md for contributors before moving detailed content.

## What you’ll get

- A README structure adapted to the project and its primary audience
- Evidence-based wording that does not invent commands, features, compatibility, or visuals
- Clear gaps, conditional-section decisions, and links to deeper documentation where appropriate
- Separate advanced user and contributor documents when useful, created only after you approve each file

## Keep in mind

Pi follows repository-local documentation rules first. A README request does not approve companion-file creation. You can approve either companion, both, or neither; existing documents are not overwritten without permission.

For apps with a visual interface, Pi looks for existing screenshots of the main window and common workflows. If any are missing, you can let the agent capture them, provide images or paths yourself, or skip them. You can make that choice in your first request.

> Update the README and capture screenshots of the main window and two common workflows using demo data.

Review proposed changes before applying them to important documentation.

This package is not installed automatically and is not enabled automatically. Installation requires explicit authorization. There are no runtime package dependencies.

## Install

```bash
pi install npm:@firstpick/pi-skill-project-readme
```

Restart Pi if the skill does not appear in your current session.

### OMP

With OMP 19.2.1 installed, keep a local checkout of this package and link it:

```bash
omp plugin link /path/to/pi-skill-project-readme
```

Start a fresh OMP session in the project you want to document, then try the request above. The link is user-wide and works across projects. Keep the checkout available while linked. OMP follows the same companion-document approval rules described above.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, compatibility, safety, and limitations.
