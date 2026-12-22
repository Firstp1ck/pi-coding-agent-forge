# OMP prompt package worker contract

Applies to one isolated implementation worker per remaining prompt bundle. The parent owns integration, shared plans and review disposition. Read the [readiness plan](../archive/omp-package-readiness-2026-11-30.md) and [compatibility summary](omp-compatibility-contract.md) first. Do not delegate.

## Scope and expected result

Own only the assigned package directory plus ignored `handoffs/omp/<package>.md` and `reports/omp-readiness/screenshots/<package>/` in your own worktree. Preserve existing Pi command names and all prompt policies. Make every package function available in OMP 19.2.1, with correct installation, first use, argument handling, packaging and genuine screenshots. Bump the patch version. Keep README, TECHNICAL and DEVELOPMENT information in their repository-defined layers. Add contributor documentation when verification or compatibility implementation needs it.

Baseline evidence is under `reports/omp-readiness/baseline/prompts/<package>/` in the parent checkout. It records actual OMP and Pi loopback-provider requests with isolated HOME/XDG/workspaces and no tool calls. Of 46 complete-body checks across the three remaining bundles, 45 pass. The sole confirmed mismatch is OMP `/review` in code-workflows, which expands a native headless review request with task instructions instead of the package template. These are baseline observations, not readiness screenshots or model-compliance proof.

Argument checks must handle `$ARGUMENTS`, `$@`, `$1` and `$2`. The initial parent checker only understood `$ARGUMENTS`; its failed comparisons are preserved as `checks-before-positional-oracle.json` and must not be reported as product defects. Corrected `checks.json` compares the full expected body with positional substitution against the retained actual request. Preserve literal shell variables inside git-staged-msg.

## OMP command collisions

For code-workflows, preserve Pi `/review` and provide OMP `/firstpick-review`. Verify actual dispatch; link/list output and exit zero are insufficient. Keep one canonical policy body. A packaged alternate filename generated from the canonical review template is acceptable when a contributor check prevents drift. Do not introduce a runtime framework or dependency for this alias. If adding an `omp` manifest, include every required resource because `omp` replaces the `pi` manifest rather than merging it.

No other alias is authorized without a demonstrated collision. Verify all package commands, including those without placeholders. Native command precedence can differ between print and interactive modes; explicitly exercise the collision and alias in the interactive terminal as well as at the provider boundary.

## Verification and evidence

- Run installed OMP 19.2.1 in disposable HOME, XDG and workspace directories with an environment allowlist. Run commands through the host's resource limiter, using NVMe TMPDIR. Do not copy live auth, settings, sessions, memory or context files.
- Use a scripted local SSE provider, no live model inference. Assert each complete expanded prompt body and arguments in actual OMP requests; verify Pi regression for every command. Test quoted multiword positional arguments where the bundle uses numbered arguments. Do not execute requested Git, memory, publication, issue, deployment or project work.
- Verify package tests where present, all shipped resources in the npm dry-run archive, Markdown whitespace, relative links and fences. Raise current first-party dependency minima only when used, with evidence that imports exist.
- Capture actual OMP PTY output and render it with pinned xterm.js 6.0.0 in headless Chromium. Inspect PNGs. The reusable renderer and input contract are in `dev/omp/`. Parent-only baseline helpers may be adapted to your own worktree; never overwrite another package's evidence.
- Retain exact commands, exit codes, actual request bodies, source/package-tree hashes, raw terminal bytes and PNG hashes. Label scripted echo output clearly. This proves prompt delivery, not model obedience or successful requested work.

## Handoff and stop conditions

Commit only your assigned package files. Leave evidence and handoff ignored. Report base/result commit, changed files, commands/results, source hashes, screenshots, policy preservation, deviations and unverified platform behavior. Do not push, publish, modify live installations, change shared plans, touch another package or spawn children. Escalate material scope, ownership, security or interface departures instead of deciding silently. Routine package implementation choices remain authorized within this contract.
