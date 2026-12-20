# Release AUR for Pi and OMP

Guides AUR setup, review, and publishing with explicit safety checks and confirmation.

## What you can do

- Guides initial AUR publishing setup.
- Checks package metadata and build readiness.
- Supports optional clean-build and reproducibility checks.
- Separates planning from publishing and always asks before release.
- Provides native OMP dialogs and a focused, scrollable output and log viewer.

## Install

Install it through Pi:

```bash
pi install npm:@firstpick/pi-extension-release-aur
```

Restart Pi if the package does not appear in your current session.

For OMP 19.2.1, link a local package checkout and start a fresh OMP session:

```bash
omp plugin link /path/to/pi-extension-release-aur
```

Keep that checkout available while linked. See the technical reference for requirements and local-build availability.

## How to use it

1. Run `/release-aur-setup` once to review your local AUR setup.
2. Run `/release-aur` to create a release plan and run checks.
3. Review the result and correct any failed checks.
4. Run `/release-aur publish` only when you are ready to publish.

Nothing is published without explicit confirmation. Advanced target, chroot, reproducibility, and package-creation options are in the technical reference.

In OMP, use the native output view to scroll, press Ctrl+O to expand or collapse, and Ctrl+C to abort. Escape closes the view; the workflow continues and `/release-aur abort` can still stop it. Run `/release-aur logs` to inspect saved output, then `/release-aur toggle` to return to a running workflow. Changing sessions or exiting OMP cancels active work and pending approvals.

## Before you start

Planning can update `PKGBUILD` and `.SRCINFO` from upstream releases and run local builds. Review packages before running them. SSH setup can edit your SSH configuration only after confirmation; publishing requires a separate explicit approval after the plan passes.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, configuration, compatibility, security, and troubleshooting information.

## Related packages

[Manual Git review](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-aur-review/README.md) · [Local ArchWiki search](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-archwiki-local/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
