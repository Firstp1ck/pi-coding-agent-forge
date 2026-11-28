# Current OMP integration contract

The outcome is readiness for all 100 applicable packages, with real package screenshots and independent Neon and Sol reviews. The canonical package status and run identities are in [omp-package-readiness.json](omp-package-readiness.json); the full plan is [omp-package-readiness.md](omp-package-readiness.md). Historical implementation handoffs are not prerequisites unless a package contract points to one.

## Allowed subagent providers

The user restricts subagents to Claude Code, Codex and Antigravity. Never route Neon through Pi, OpenRouter via Pi, or another provider. Neon uses Antigravity only; if unavailable, leave its review slot incomplete. GPT Sol high remains the user-approved implementation model for this goal. Three Pi review attempts were interrupted after this change; preserve completed historical reviews and partial evidence without counting interrupted runs as passes.

## Built interfaces

- `pi-utils` 0.3.3 provides separate OMP native selector and scoped-command exports under `/omp`. OMP consumers require at least `^0.3.3`. It is not published, so fresh registry installation is not verified and dependent publication must wait.
- OMP 19.2.1 uses user-level local plugin links across projects. Use `omp plugin link /path/to/package`, retain that checkout, and start a fresh OMP session. Preserve Pi installation and discovery.
- OMP owns several native slash names. Tools and skills selectors use `/firstpick-tools` and `/firstpick-skills`; side questions use `/firstpick-btw*`; the workflow prompt alias is `/firstpick-review`. Verify actual dispatch before choosing another alias.
- Conditional prompts preserve OMP system-prompt arrays and consult loaded governance plus active TUI scoped selection. Selectors remain inactive in OMP RPC/ACP/print. Preserve those host boundaries.
- Genuine package captures are actual PTY bytes rendered headlessly with pinned xterm.js 6.0.0. Keep complete raw output, commands, environment, status, source/archive/artifact hashes and failures. Instruction delivery does not prove model compliance.

## Open host prerequisites

CD has an isolated reviewed native callback candidate and a package candidate, with accepted package round-one fixes integrated and bounded round-two review pending. Stock OMP still rejects cross-directory transitions. Plan Mode is unchanged until a separate native session model-scope accessor passes both reviews. Sol round two passed its explicit-empty-scope fix. The recovered Antigravity Neon round one then found stale populated settings-origin scope after catalog/settings changes. Parent reproduced and fixed it in another private copy;18focused tests,10compiled RPC controls and2TUI cases pass. Neon's bounded round-two gate remains incomplete. Neither candidate authorizes package adoption, replacing installed OMP, changing live settings or claiming stock-host readiness.

## Execution boundaries

Each implementation child owns one package in its own worktree. Read the assigned row in [omp-portable-skills-remaining-contract.md](omp-portable-skills-remaining-contract.md) and the [portable worker contract](omp-portable-skill-worker-contract.md), or the package-specific contract named in the task. Do not edit shared plans, other packages or parent tooling. No child delegation.

Use `t3-build` for tests, packaging, installs, host fixtures and headless rendering, before an allowlisted private environment. Keep HOME/XDG/agent/workspace and scratch isolated on NVMe; disable implicit providers. No live credentials, inference, operational scans, foreground windows, pushes, publication, CI or global host replacement.

The parent integrates package-only commits and ignored evidence separately. Reviews use fresh contexts, at most two rounds per unit. Round two verifies accepted round-one fixes and their regressions. Verify Neon findings independently before assigning a fix. The machine ledger and saved audit establish current coverage; no partial count establishes full completion.

Git Footer's stock native `setFooter` is a no-op despite its declared type; the parent positive-control probe confirms a native widget renders while no footer factory runs. Its package is unchanged until an equivalent supported display or separate host prerequisite is established. Stats now has an isolated worker using the verified native calibration-session boundary. Reverse Last's native text-file undo candidate is integrated with source/archive byte evidence; its review gates remain open.

## Further runtime package boundaries

Workflows, manual Git review and Guided Git have separate contracts in `omp-workflows-worker-contract.md`, `omp-manual-git-review-worker-contract.md` and `omp-guided-git-worker-contract.md`. Workflows must verify its guarded child runtime and policy boundaries. Manual Git review remains a human decision tied to exact bytes. Guided Git retains explicit staging/commit/push gates and may use only disposable local Git remotes during verification. Model-selection ports wait for the reviewed native scope accessor rather than falling back to an unrestricted registry.
