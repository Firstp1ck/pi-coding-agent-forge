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

CD has an isolated reviewed native callback candidate and a package candidate, with accepted package round-one fixes integrated and bounded round-two review pending. Stock OMP still rejects cross-directory transitions. The separate private native model-scope prerequisite has completed both requested reviewer slots within two rounds. Sol verified the explicit-empty-scope fix; recovered Antigravity Neon verified the populated settings-origin fix against live settings/catalog changes. Parent accepted the final bounded verdict after checking11source/114artifact hashes and the private binary. Plan Mode remains unchanged pending a separate package-adoption decision. Neither candidate authorizes replacing installed OMP, changing live settings or claiming stock-host readiness.

## Execution boundaries

Each implementation child owns one package in its own worktree. Read the assigned row in [omp-portable-skills-remaining-contract.md](omp-portable-skills-remaining-contract.md) and the [portable worker contract](omp-portable-skill-worker-contract.md), or the package-specific contract named in the task. Do not edit shared plans, other packages or parent tooling. No child delegation.

Use `t3-build` for tests, packaging, installs, host fixtures and headless rendering, before an allowlisted private environment. Keep HOME/XDG/agent/workspace and scratch isolated on NVMe; disable implicit providers. No live credentials, inference, operational scans, foreground windows, pushes, publication, CI or global host replacement.

The parent integrates package-only commits and ignored evidence separately. Reviews use fresh contexts, at most two rounds per unit. Round two verifies accepted round-one fixes and their regressions. Verify Neon findings independently before assigning a fix. The machine ledger and saved audit establish current coverage; no partial count establishes full completion.

Git Footer's stock native `setFooter` is a no-op despite its declared type. The parent positive-control probe confirms a native widget renders while no footer factory runs. A second actual-host probe confirms status rows update, clear and render colors, but collapse alignment padding and leave OMP's built-in bar visible. They do not satisfy the existing footer-replacement contract. The package remains unchanged pending supported rendering or an agreed presentation change. Stats 0.3.7 includes four parent-confirmed round-one fixes: actual tree events invalidate panels, unsaved calibration refuses before switching, literal context examples stay excluded, and chooser keywords ignore case. Fresh source/archive Pi/OMP flows and independent before/after proofs pass; Sol round two confirmed three fixes and reproduced the remaining fenced-context case. Both round-two reports are complete at848ef16b. Parent corrected the remaining fenced and unfenced balanced H-003 examples in8479b6ce and revalidated actual source/archive count1,25tests and typechecking. Original reviewer verdicts remain unchanged;final independent acceptance is pending at the two-round limit. No third round is added. Reverse Last 0.2.4 has completed both bounded fix reviews and is accepted for the recorded Linux scope. It preserves native tool exclusions and uses one-step undo in OMP RPC; the pre-existing Pi RPC picker limitation remains recorded. Portable wave ten has completed both requested review slots, including the contributor launcher-path correction; all four skill packages are accepted for the recorded Linux delivery scope.

Feature Prompt 0.1.8 is integrated with a selected-model native classifier and shared unchanged routing policy. Parent policy/export/test/archive checks pass; both independent round-one reviews passed for the recorded Linux scope. Parent rejected the unobserved defensive failure hypotheses and retained contributor helper portability as a known limitation. Cancellation uses the demonstrated native idle transition with a bounded deadline because before-agent-start exposes no abort signal. Current saved audit covers 65 packages and 517 current acceptance screenshots (older Stats captures remain retained as historical evidence), with 57 packages completing both reviewer slots; this remains partial evidence for the 100-package goal.

## Further runtime package boundaries

Workflows, manual Git review and Guided Git have separate contracts in `omp-workflows-worker-contract.md`, `omp-manual-git-review-worker-contract.md` and `omp-guided-git-worker-contract.md`. Workflows must verify its guarded child runtime and policy boundaries. Manual Git review remains a human decision tied to exact bytes. Guided Git retains explicit staging/commit/push gates and may use only disposable local Git remotes during verification. Model-selection ports wait for the reviewed native scope accessor rather than falling back to an unrestricted registry.


Hyprland Wiki Local0.1.10 is integrated atfbe55038. Shared six-tool results,Pi strings,OMP array routing and persistent missing-corpus guidance pass source/archive fixtures. Parent verified thirteen source/archive members,633 artifact digests and three native captures. Both63-package coexistence profiles pass with44 skills and16 themes;the private enabled profile requires the synthetic Hyprland corpus. The first missing-corpus timeout is retained. Hyprland Sol round one passed with no confirmed introduced findings;Antigravity Neon remains running.


ArchWiki Local0.1.10 and NixOS Wiki Local0.1.9 are integrated ate26d23f9/c8938eec. Parent13commands verify source/archive suites,packs,43archive members,19protected skill/reference files and545artifact hashes;four native frames inspected. Both65package/46skill/16theme profiles pass with synthetic corpus prerequisites. Arch fixed-path HTML is a private read-only bind over/usr/share/doc,with hostsentinel absent before/after. Fresh SolR1 and Antigravity NeonR1 reviews are running as separate units. Full native Arch graph typechecking remains limited by missing upstream dependencies;Nix has no standalone typecheck claim.
