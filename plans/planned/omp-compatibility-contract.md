# OMP compatibility contract

Read this with [omp-current-contract.md](omp-current-contract.md) before a package-specific worker contract. The [JSON ledger](omp-package-readiness.json) owns package versions, review status and current evidence paths. The [readiness plan](omp-package-readiness.md) preserves integration history. This reference records host behavior and shared interfaces, not a second progress ledger.

## Host and package discovery

Verified runtime evidence covers Linux, Pi 1.6.0 and installed OMP 19.2.1. The matching OMP source tag is `v19.2.1`, commit `b55cd1bb664d8ab46ddc77f2a34eb47555dbf1ac`. Other platforms and live model compliance remain unverified unless a package's evidence establishes more.

Preserve Pi entry points. OMP uses a package's `omp` manifest when present, otherwise `pi`. Those objects do not merge. Repeat every required resource field when introducing `omp`, then verify actual extension, prompt and skill discovery from the final archive.

`omp plugin link /absolute/package` creates a user-level link available across projects. Even `--scope project` created a user link in the tested host. Retain the linked directory and dependencies and start a fresh session. OMP's `--no-extensions` also suppresses linked prompt discovery. A successful link/list, registration or zero exit status does not prove primary behavior.

## Native UI, commands and tools

OMP no longer provides Pi's Container/Input/SelectList widgets. Import aliases alone do not port a custom UI. Use native OMP components and preserve Pi's existing entry. Verify actual selection, save/cancel, scrolling, overlay input ownership, deadlines and shutdown.

Native `/tools`, `/skills`, `/btw`, `/stats`, `/goal` and `/review` have other owners. Confirm actual dispatch before renaming a package command. Integrated OMP names include `/firstpick-tools`, `/firstpick-skills`, `/firstpick-btw*` and the code-workflow prompt `/firstpick-review`. Preserve Pi names. OMP `/skills` opens its registry installer, not a loaded-skill enable chooser.

OMP native tools can use command/eval transports. Check the actual provider declarations and tool-call boundary; registration metadata alone does not establish enforcement. Keep host-owned ambient safety tools by built-in provenance. OMP uses `concurrency: "exclusive"` for exclusive tools; Pi's `executionMode: "sequential"` alone does not serialize OMP calls. Pass cancellation into native dialogs and recheck it after settlement. PATCH.md, DOCX, Workbook and Questionnaire demonstrate these boundaries in their package guides and retained checks.

## Shared utilities and storage

`pi-utils` 0.3.3 supplies OMP native selectors and scoped commands under `/omp`. See its [contributor guide](../../pi-utils/DEVELOPMENT.md) for exact exports and callbacks. Keep pure helper imports. OMP UI consumers use the explicit `/omp/scoped-resource-command` or corresponding `/omp/tui-*-selector` subpath; Pi retains existing UI imports.

Selector Back is `undefined`, Close is `null`, and `[]` is an intentional empty selection. Draft edits do not persist. Preserve explicit save, scope, search/bulk operations, unavailable names and locked settings writes. The separate Tools and Skills entries are inactive in OMP RPC/ACP/print. Model changes apply before the next prompt; Skills also refreshes before opening its selector. OMP has no extension-facing `model_select` event. Actual OMP tree navigation emits `session_tree`, and `/clear` emits `session_clear`; adapters must account for those boundaries as well as applicable `session_switch`, branch and shutdown events. A synthetic `session_branch` callback does not prove real tree-navigation cleanup.

Global/model defaults deliberately share Pi/WebUI settings. `PI_WEBUI_SETTINGS_FILE` isolates that file. Utility path helpers retain Pi defaults and honor `PI_CODING_AGENT_DIR`; they do not discover native OMP profiles. Under OMP, that environment variable also redirects the host agent directory, including config, models and sessions. Use a package's specific store override when only its storage should change. Do not migrate existing content silently.

The local utility version 0.3.3 is unpublished. Consumers using its added behavior require `^0.3.3`, and publication must wait for the utility. WebUI uses older pure helpers and validly retains `^0.3.2`; do not raise a dependency merely for visual consistency. No fresh registry-install claim follows from a local dependency graph.

## Prompt, skill and theme behavior

Preserve OMP `systemPrompt` arrays and their original block boundaries. Conditional guidance appends a separate block. Pi prompt options and subagent transport differ from OMP's native `task`. Integrated governance routing considers loaded skill metadata and active TUI scoped selection, including missing, disabled and unreadable governance. It is guidance delivery, not delegation enforcement.

Native-excluded skills remain excluded. Use the host-admitted catalog, including `getActiveSkills()` where required, rather than filesystem rediscovery. Skills read-path enforcement must use the native URI/path parsing rules, including line selectors, mixed lists and scheme casing. Enable native-excluded roots through host configuration or enable controls, then reload/restart.

Portable skills require complete instruction and reference delivery. Bundled executables must work through the actual OMP-reported symlink path. Preserve policy bytes unless an actual incompatibility is reproduced and the fix is authorized. Delivery does not establish model obedience, generated output quality or operational task execution.

Prompt verification compares complete expanded bodies and arguments in actual host requests. Positional `$1`/`$2`, `$@` and `$ARGUMENTS` behavior matters. Fixed templates without placeholders receive trailing arguments in OMP and ignore them in Pi. The code-workflows package preserves Pi `/review` and provides OMP `/firstpick-review`; its generated alias must stay byte-equal to the canonical body. No memory, Git or release actions follow from scripted prompt delivery.

OMP 19.2.1 does not discover plugin theme resources. The theme bundle preserves all sixteen Pi palettes and supplies sixteen `firstpick-` OMP variants with an explicit safe installer. Plugin linking alone does not install palettes. See the [theme reference](../../pi-package-themes-bundle/TECHNICAL.md).

## Runtime and browser boundaries

In installed OMP, `process.execPath` is the compiled OMP executable, not Node. A real harmless `.mjs` probe timed out when run through that binary and succeeded through explicit Node. Packages running standalone scripts must verify the executable, arguments, timeout and cancellation at the real boundary.

Actual isolated SDK probes establish availability of `withFileMutationQueue`, `buildSessionContext`, `convertToLlm`, `SessionManager.create`, `SessionManager.forkFrom`, `createAgentSession` and `createExtensionRuntime`. They do not establish semantic equivalence. `ModelRuntime` and `createEventBus` were absent. Registry `complete` and `getProvider` were undefined, while `isUsingSubscription` and `getApiKey` were functions. Do not infer auth behavior from a missing method or resolve live credentials to probe availability. Probe evidence is under `reports/omp-readiness/baseline/`.

OMP RPC rejects Pi's `get_commands` and emits `available_commands_update`. WebUI owns the explicit Pi/OMP backend adapter. Preserve native OMP sessions, supported resource filtering, exact dialog ownership and explicit unsupported-operation errors. Backend failure never retries on Pi. Browser support for another package requires its own real integration check; native BTW overlays alone do not establish browser side-card routing. The [WebUI reference](../../pi-package-webui/TECHNICAL.md#omp-backend) defines supported browser controls and limitations.

## Unresolved host prerequisites

CD 0.1.5 has an integrated package candidate and accepted branch/cwd/literal-path fixes under bounded round-two review. The private reviewed source-built host provides the missing cross-directory callback. Stock installed OMP still cancels cross-cwd extension session switches. Candidate behavior does not establish stock-host acceptance or authorize replacing the installed executable. Original blocker bytes and candidate evidence remain separate. See the [CD reference](../../pi-extension-cd/TECHNICAL.md#compatibility) and [round-two contract](omp-cd-round2-review-contract.md).

Plan Mode remains unchanged. Stock public registry queries include models excluded by the native session scope. Settings-only reconstruction cannot recover an explicit CLI scope or distinguish unrestricted from unmatched selection. A separate frozen source candidate adds a public active-session accessor and has completed both bounded review slots, including fixes for explicit empty scope and live settings-origin changes. Package adoption remains a separate unresolved decision; those reviews do not authorize replacing installed OMP. No worker may adopt the private host or fall back to unrestricted model queries without resolving that prerequisite. See [its contract](omp-plan-mode-host-scope-contract.md) and the current ledger for the frozen candidate and evidence.

Anthropic recovery's bundled patch supports Pi provider distribution files, not compiled OMP. Its read-only applicability preflight must establish an actual supported OMP target before package implementation. Neither a Pi patch status nor a loaded extension proves OMP repair. Never apply the Pi patch to OMP. See [the recovery contract](omp-auth-recovery-worker-contract.md).

## Evidence, integration and review

Each package has one isolated implementation worker. Parent owns integration, shared plans, dependency coordination, finding dispositions and completion. No child delegation. Workers read their package contract and open historical handoffs only when referenced. The former accumulated compatibility text is preserved at `handoffs/omp/compatibility-contract-before-consolidation-2026-11-28.md`.

Run build/test/install/pack/host/headless commands through `t3-build` before an allowlisted disposable environment. Keep HOME/XDG/agent/workspaces and scratch on NVMe, disable implicit providers and preserve failed attempts. No live auth/config/sessions/memory, operational scans, external inference, foreground windows, global installation, push, publishing or hosted CI.

Capture genuine OMP PTY bytes and render them through pinned xterm.js 6.0.0 with headless Chromium. Retain complete raw output, commands/env/status, requests/results, independent assertions, source/tree/archive/artifact hashes and inspected PNGs. Show actual operations, UI states or instruction delivery. Registration cards and generated success screens are insufficient. See [verification tooling](../../dev/omp/README.md).

Reviews use one fresh Neon high and one fresh Sol high context per integrated unit, at most two rounds. Round two checks accepted round-one findings and fix regressions, plus demonstrated data-loss/security/default-access defects. Parent independently confirms Neon hypotheses before requesting fixes. Keep pre-existing weaknesses, unexecuted platforms and model-compliance limits separate.

The full-inventory auditor verifies clean current package trees, versions, recorded hashes and PNG signatures. Strict mode remains incomplete until all applicable packages have evidence and completed reviews. The gallery reads review status from the saved audit. Runtime assertions, visual inspection, independent review and final combined loading remain separate gates. Use the ledger's current audit/coinstallation paths rather than old subset counts.

Skill Bank Manager 0.1.1 has completed both original R1 reviews with no runtime findings. Parent verified independent multi-package cancellation, actual OMP serialization/Pi scheduling and unchanged configured-bank semantics. Neon found one low-severity contributor fixture prerequisite: standalone archives lacked the parent policy and failed late. Parent accepted and fixed it at `e52d39f5`, tree `b85ac820b938d41afb303f24204cde75b15e08c6`: a missing policy now exits2 before output/provider/host setup, and the guide names `--policy`. Fresh seven tests and a complete27-request archive OMP flow pass. Only the fixture and guide differ in the repack; all11other members, product runtime, six PNGs and410historical artifacts remain unchanged. Local vendor acceptance is recorded at `waves/skill-bank-manager-parent/acceptance.json`; no extra review round was added for this small contributor correction. Configured Pi-bank scope, full native compilation, registry/non-Linux/model-compliance and enclosing-bundle gates remain open.


Skill Evaluator 0.1.1 is integrated at `5f7bdbad` (worker `00f986e3`), tree `c0f4db02ed0d5b42b52bdde77952a39856304eed`. Existing Pi registration works on stock OMP without another adapter; the runtime change supplies the caller project cwd to bank evaluation. Parent verified nine tests per source/archive form, 14 source hashes, 463 artifact hashes, 13 archive members and five unchanged policy/executable files. A fresh actual archive OMP flow passed 19 requests. Independent names, caller cwd, persisted JSON/Markdown and actual success/failure/timeout/cancel results agree; all eight genuine PNGs were inspected. Baseline and current Pi cancellation can leave a selected test child writing late bytes; the strict failed probe remains non-passing and the final Pi runs observe this limitation. The equivalent OMP fixture has no late write. Initial parent peer-graph and finalizer/metadata errors are retained separately. Sol original R1 passes with no findings; parent checked its ten independent boundary cases and57actual-host requests. Neon original R1 is running. Two unchanged Pi type diagnostics, full native compilation, registry installation, other platforms and enclosing-bundle delivery remain open.


Skill Creator 0.1.1 is integrated at `a5dedb65` (worker `22e75931`), tree `93d6bdffb5527bd3097a728d22cd4192a0f70569`. Native output protection covers configured/loaded/conventional roots, aliases, skeletons and existing file symlinks without enabling generated drafts. Parent14source/archive tests,23source/986artifact hashes,22archive members and eight protected instruction files pass. A fresh actual archive OMP workflow completed43requests. All three complete persisted output trees match the untouched baseline generator; eight refusals and catalog absence before explicit fixture installation pass. Eight genuine PNGs were inspected. Both original reviews run. No full native compiler, registry, adversarial filesystem sandbox, other-platform or enclosing-bundle acceptance is claimed.
