# OMP telemetry package contracts

Each package below has its own isolated implementation worker. A worker owns only its assigned package, its ignored package handoff and its ignored screenshot directory. The parent owns shared utilities, plans, integration and reviews. No children or concurrent shared-tree writers. Read the current integration and compatibility contracts before starting.

## Common boundaries

Preserve existing Pi entry points, command behavior, stored formats and versioned WebUI payloads. Add a narrow OMP entry or package-local host adapter where required. OMP widgets use native rows and input APIs. An import rename cannot restore removed Pi TUI classes. Raise the touched utility range to `^0.3.3`, patch-bump, ship all guides and host files, and retain Pi discovery.

OMP system prompts are arrays. A joined copy may be used for analysis, but never replace the provider's original blocks. Existing shared prompt-estimate services assume Pi string prompts and may attempt a temporary Pi HTML export. Under OMP, derive a clearly labelled estimate from the actual native prompt and active tools. Do not feed OMP session managers to a Pi exporter or describe a heuristic as provider-measured input. Keep Pi export-backed behavior. Use existing pure estimation helpers; stop before changing shared utilities or adding a second rate table.

Use current native context for each refresh. OMP keeps extensions alive across session switches and branches and has no Pi `model_select` event. Verify model changes before the next prompt and branch/session lifecycle updates. Pending asynchronous work from an earlier session must not overwrite the new session's display or persisted state. Disposal must stop timers, polling and render subscriptions. Record noninteractive behavior explicitly.

Every fixture uses disposable HOME/XDG/agent/workspaces, private Git repositories and synthetic session records. All build, test, install, pack, fixture-host and headless-render commands run through `~/.local/bin/t3-build` before an allowlisted environment, with NVMe TMPDIR and `PYTHONDONTWRITEBYTECODE=1`. Disable implicit providers. No live configuration, credentials, history, sessions, provider account requests, external inference, foreground windows, global changes, push, publication or CI. Use loopback responses with independent expected usage and cost values.

## Git footer status

Own `pi-extension-git-footer-status/**`, ignored `handoffs/omp/pi-extension-git-footer-status.md` and ignored `reports/omp-readiness/screenshots/pi-extension-git-footer-status/` only. Preserve Git counts, branch/upstream display, visibility configuration, speed sampling and provider-usage interpretation. Preserve existing Pi and WebUI fields and behavior. Default shared Pi storage remains intentional; `PI_GIT_FOOTER_SETTINGS_FILE` isolates visibility state in fixtures.

Installed OMP 19.2.1 exposes `ctx.ui.setFooter` with a native factory returning rows. Verify actual rendered output and width handling rather than substituting a loader-only check or dropping the footer. Replace the settings chooser with a native equivalent that preserves explicit save/cancel and persistence. Pi's OAuth transport advisory must not read OMP YAML through Pi settings APIs or make unsupported authentication assumptions.

Use a private repository with independently chosen staged, unstaged, untracked and branch/upstream states. Any automatic fetch must use a private local remote with zero network access. Record exact Git commands, cwd and expected counts. Exercise detached HEAD, empty/non-Git directory, refresh, visibility restart persistence and session changes. Provider usage comes only from recorded synthetic response metadata, with model/provider changes hiding incompatible snapshots. Never fetch real quota/account endpoints to populate a screenshot.

Run all seven existing test files, meaningful regressions for the port, source/archive Pi and OMP lifecycles, real archive byte comparisons and documentation checks. Capture meaningful OMP footer states and chooser save/cancel, including a narrow terminal. Compare displayed usage/speed/cost with fixture records; distinguish measured values, estimates and unavailable data.

## Stats

Own `pi-extension-stats/**`, ignored `handoffs/omp/pi-extension-stats.md` and ignored `reports/omp-readiness/screenshots/pi-extension-stats/` only. Preserve daily aggregation, cache-share denominator, recorded-cost ownership, Ollama Cloud unavailable-cost distinction, model/session comparisons, calibration sanity bounds and version-one structured payloads. Keep all Pi commands. OMP owns native `/stats`; verify actual dispatch and use a separate `firstpick-` name for the package dashboard when needed. Document aliases without shadowing the host command.

Read native session history through supported APIs or its documented session directory. Do not reuse an assumed Pi storage path. Verify workspace isolation and the host's actual current-branch semantics with independent JSONL and provider-request expectations. Use several disposable sessions with fixed dates, token/cache counts, recorded costs, an unpriced Ollama Cloud message and a different workspace that must be excluded. Check totals, daily boundaries, date ranges, model grouping, cache denominator and partial-cost labels independently of the extension's own formatter. Retain the recorded cost values rather than recomputing historical prices.

Verify prompt-source analysis against actual OMP blocks and loaded resources. Do not claim Pi-specific prompt tags or export structure describe OMP. Initial-input estimates, current-context estimates and recorded post-call usage must remain distinct. Preserve provider prompt blocks byte-for-byte and ensure custom starts or images do not train an unsuitable calibration sample.

Exercise current-branch calibration and the isolated calibration command with loopback fixtures only. Confirm the command uses a supported native session API and does not silently discard the user's conversation. Stop and report if the essential isolated calibration behavior cannot be preserved safely. No real model call is authorized for compatibility evidence.

The parent public-API preflight in `reports/omp-readiness/baseline/stats-session-calibration/recorded-audit.json` verifies stock OMP session creation with `setup` and `parentSession`, followed by `pi.sendUserMessage` only after a non-cancelled result. Pi's `withSession` callback is ignored by OMP. All three recorded native hosts exited0; the independent audit preserves the source conversation and checks zero probe requests on veto. Read the adjacent README for retained verifier failures and exact evidence scope. This does not port Stats or replace its required source/archive lifecycle checks.

Run the existing payload test, meaningful arithmetic and lifecycle regressions, actual source/archive OMP and Pi command flows, archive byte checks and documentation checks. Capture actual OMP dashboard, detail and partial-cost states. Browser presentation is a separate boundary; preserve its data contract and state precisely whether browser integration was executed.

## Evidence and handoff

Keep raw PTY bytes, exact command/environment/cwd/status, independent expected and actual stored/displayed values, provider requests/results, source/tree/archive/artifact hashes, and every failed attempt. Archives stay outside the checkout and a verified copy is retained with the evidence. Render genuine PTY captures using pinned xterm.js 6.0.0 and headless Chromium, inspect the PNGs and show meaningful states. Do not invent measured values for the display.

Commit only the assigned package. Return task identity, base/result commits, exact files, checks and statuses, errors, omissions, residual limits and integration steps in the unique handoff. Stop before shared-package edits, new storage or payload formats, lost user behavior, unsupported required host APIs, new dependencies or material product/security decisions. Pre-existing weaknesses are separate from introduced defects. Independent Neon/Sol reviews remain parent-owned.
