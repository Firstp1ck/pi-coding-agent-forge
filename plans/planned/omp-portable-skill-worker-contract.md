# Portable skill package worker contract

This contract implements the archived `../archive/omp-package-readiness-2026-11-30.md` for one assigned instruction-only package. The task message names the package. It does not authorize delegation or changes to any other package.

## Scope

Read `AGENTS.md`, the canonical plan, `omp-compatibility-contract.md`, assigned package manifest and documents. These packages already deliver portable skill instructions in OMP; this is mechanical documentation and verification, not a skill redesign. Preserve the Pi installation path, package name, instructions, safety controls and user changes. Add OMP local linking and practical first use in README, detailed compatibility in TECHNICAL, and contributor verification in DEVELOPMENT. Use the canonical command `omp plugin link /path/to/<package>`, without `--scope project`: OMP 19.2.1 stores these links at user level even when that flag is supplied. State that the checkout must remain available and the link works across projects. Bump the patch version from the current assigned checkout for publishable changes. A task that names the existing version does not waive this bump unless it explicitly says to keep that version. Do not add new dependencies or unnecessary tests for unchanged instructions. Read `/home/firstpick/.codex/skills/code-quality/SKILL.md` before editing any code or configuration.

Own only `<package>/**`, `handoffs/omp/<package>.md`, and ignored `reports/omp-readiness/screenshots/<package>/` in your assigned tool-created worktree. Other packages, shared plans, root docs and lockfiles are forbidden. Do not spawn children, use live host config/auth/sessions, open foreground windows, push, publish or dispatch CI.

## Required verification

After edits, run actual installed `/home/firstpick/.local/bin/omp` 19.2.1 with isolated HOME, XDG config and working directory. Keep inherited auth/provider variables out of the process. Use scratch under the launcher's NVMe TMPDIR, never hardcoded `/tmp`. Link the package and run `omp read skill://<actual-frontmatter-name>`. Assert two independently selected important instruction passages appear in delivered stdout. Save exact commands, stdout/stderr and exit codes. This proves delivery, not model compliance; describe that limit accurately.

Run the existing package suite when present, the final-version packaging dry-run and an actual archive inspection, Markdown whitespace and relative-link checks. Confirm every referenced resource and user guide is shipped, and compare archive bytes with source. Keep original policy hashes as the independent preservation check. If shipped tests need fixtures, either ship those fixtures or document and verify a deliberate source-only test contract. Do not report an archive suite as passing if required fixtures are absent. All build/test/check/packaging/install commands must run through `~/.local/bin/t3-build`. Do not bypass it after a failure. No live model credentials or network provider calls are required for skill delivery.

Screenshots must show actual OMP terminal execution. Proven PTY capture and xterm.js 6.0.0 rendering tools are described in `omp-compatibility-contract.md`. Adapt copies to the assigned worktree and unique evidence directory; do not edit parent helpers. Preserve raw runtime output and a precise capture recipe when parent capture is still needed. Explicitly leave the screenshot gate pending if you cannot capture one. Do not fabricate a UI or screenshot of a summary card and do not mark full readiness complete.

## Handoff

Commit only package implementation paths. Never force-add ignored handoff or evidence files; they stay local and the parent collects them separately. Return package identity, task identity, base and result commit, exact files changed, every command and exit code, evidence absolute paths, omissions, assumptions, risks and integration notes in your unique handoff. Return the actual commit and handoff location in the final answer. Stop and report if the package needs nonmechanical compatibility design, broader ownership or an unapproved interface/security decision.
