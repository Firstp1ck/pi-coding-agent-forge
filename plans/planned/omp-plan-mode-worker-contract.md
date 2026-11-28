# OMP Plan Mode package contract

One isolated Sol implementation worker owns `pi-extension-plan-mode-toggle/**`, its ignored handoff `handoffs/omp/pi-extension-plan-mode-toggle.md` and its ignored evidence folder `reports/omp-readiness/screenshots/pi-extension-plan-mode-toggle/`. Parent owns shared plans, integration and Neon/Sol reviews. No children or other-package edits.

Preserve Pi's planning survey, explicit model selection, model restoration on cancellation and disabling, prompt transformation, plan quality reminders, archived plan copies and persisted state. OMP must run that workflow, including actual model changes and a written plan, rather than merely register the commands. Patch-bump, raise pi-utils minimum to `^0.3.3`, ship required entries/resources and all guides. Avoid a new runtime dependency or parallel copies of the planning policy.

## Boundaries to resolve before implementation

The actual installed OMP 19.2.1 RPC registration probe in `reports/omp-readiness/baseline/pending-runtime-registration/with-fixture-model/` loads the current entry and discovers `plan-mode` and `plan-model`, with `setModel`, native select and model registry find present. This proves registration only. Its private fixture model never receives a request. OMP reports `hasUI: true` in RPC, so that flag alone does not establish interactive TUI availability. Preserve supported browser/RPC behavior and make unavailable dialog behavior explicit.

The current implementation reads Pi `settings.json` for model scope and stores archive copies under the Pi agent directory. Establish OMP's supported native model catalog/scope API from actual host behavior. Preserve Pi's choices; OMP must use the host-admitted model scope rather than read unrelated Pi settings or assume all configured models are selected. If no equivalent public API exists, stop with the exact blocker before inventing scope. Keep the existing plan archive location intentionally unless a required host incompatibility forces escalation, and document shared storage. Test only private HOME directories.

OMP `before_agent_start.systemPrompt` is an array. Preserve every original block byte-for-byte and append the planning policy in a separate block. Pi keeps its string contract. Follow actual OMP `session_switch` and `session_branch` events so restored state comes from the active branch. Do not assume Pi `session_tree` covers OMP lifecycle boundaries. Check command and Ctrl+Q shortcut dispatch against native OMP before choosing any alias; preserve host commands when a collision is demonstrated.

## Required runtime evidence

Use a scripted loopback provider with two private fixture models and a synthetic registered Brave tool, or the integrated Brave package with a fixture-only API boundary. No actual search, key or inference is needed. Verify captured requests and stored files against independent expected answers.

- Exercise explicit model choice, arm/submit, the complete mandatory survey and transformed user request. Check selected model on the provider request, unchanged original system blocks, all survey answers and the existing plan requirements.
- Cancel at the goal and selection stages, restore the previous model and editor text, and avoid creating an enabled plan state. Check model absence, unavailable configured model, missing Brave tool/key and invalid commands with explicit outcomes.
- Have the fixture issue a real native write or edit to `PLAN.md`; inspect the saved plan and archive bytes. A plan with a Web Research Evidence URL passes the existing reminder condition; one without it retains the existing reminder. Preserve normal behavior for unrelated files and failed tools.
- Disable planning and confirm the previous model is restored and subsequent input stays untransformed. Persist/reopen a session and test switch/branch state using actual host events.
- Run real Pi regression for the same workflow. Verify source and a final extracted archive outside the repo with private dependencies, required guides/resources, minimum exports and no reliance on ancestor node_modules. State any unsupported frontend or platform rather than hiding it.

Add focused regressions for changed host behavior. Run available package checks and meaningful source/archive runtime assertions, Markdown links/fences/whitespace and archive byte comparisons. Capture and inspect actual OMP terminal PNGs showing the survey, enabled planning and written/archived plan. Scripted requests prove delivery and state transitions, not model planning quality or compliance.

Every build/test/install/pack/fixture-host/headless-render command runs through `~/.local/bin/t3-build`, with allowlisted disposable HOME/XDG/agent/workspaces, NVMe TMPDIR and `PYTHONDONTWRITEBYTECODE=1`. Disable implicit providers. No live credentials/configuration/history/sessions, foreground windows, external inference, global installs, publication, push or CI. Retain exact commands/environment/status, raw PTY, provider requests, source/tree/archive/artifact hashes and failed attempts. Commit package paths only. Return base/result, changed files, all checks/errors/omissions, limits and integration notes. Stop for unsupported required host APIs, changed policy, new storage formats or changes outside ownership.
