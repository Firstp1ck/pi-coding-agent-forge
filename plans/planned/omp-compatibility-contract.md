# Current OMP compatibility contract

Worker context for the repository-wide [readiness plan](omp-package-readiness.md). Read this summary before an individual handoff. The JSON ledger records package and review status. This file records verified host differences and current integration decisions; it does not declare the migration complete.

## Host boundary

- Supported runtime evidence is Linux, Pi 1.6.0 and OMP 19.2.1. OMP source tag `v19.2.1` is commit `b55cd1bb664d8ab46ddc77f2a34eb47555dbf1ac`. One local copy is `/mnt/SSD_NVME_4TB/Build/tmp/themes-omp-C1Ct/omp-src`.
- Preserve each existing Pi entry. OMP supports a package `omp` manifest, falling back to `pi`; native plugin manager and installer use `pkg.omp || pkg.pi`. Verify all bundled resources when adding an OMP manifest, rather than assuming fields merge.
- OMP no longer supplies Pi's Container/Input/SelectList component API. An alias-only import rewrite cannot port those widgets.
- `omp plugin link /absolute/package` makes a user-level link under the isolated HOME, including when `--scope project` is supplied. Keep the source checkout available and start a fresh session. Do not claim project-only scope.
- `--no-extensions` suppresses linked prompt discovery in OMP. A successful link/list or exit zero does not prove extension loading, prompt expansion, or command dispatch. Check the actual result and full loader logs.

## Shared selectors

`pi-utils` 0.3.3 is integrated at `8b517762`, with parent Pi and real OMP behavior checks passing. Both foundation review rounds are complete. Utility and themes have no package findings; accepted conditional prompt-block and verifier stale-result fixes passed both scoped rechecks. Its [contributor contract](../../pi-utils/DEVELOPMENT.md) is authoritative for exported factories and callback shapes.

- Keep pure helper imports. OMP UI consumers use the explicit `@firstpick/pi-utils/omp/scoped-resource-command` or corresponding `/omp/tui-*-selector` subpath. Pi retains existing UI imports.
- Current direct shared scoped-selector consumers are `pi-extension-tools` and `pi-extension-setup-skills`. Tools0.2.9 and setup-skills0.3.2 require `^0.3.3`. Accepted selector fixes are integrated at `efb5c675`;67tooltests,53skilltests andfourrealCorepreflight cases pass. Both selectors have fresh screenshots and both scoped round-two reviews passed without unresolved findings. OMP tool model changes apply before the next prompt; skill policy also refreshes before opening the selector.
- Back is `undefined`, Close is `null`, and `[]` is an intentional empty saved selection. Draft edits never persist. Keep explicit save, search/bulk scope, unavailable-name preservation and locked settings writes.
- Global/model resource defaults deliberately remain the shared Pi/WebUI settings file. `PI_WEBUI_SETTINGS_FILE` isolates it. Agent path helpers retain Pi defaults and honor `PI_CODING_AGENT_DIR`; they do not discover OMP profiles or convert JSON settings into YAML.
- The copied real-consumer demonstration saved only `read`; OMP retained its ambient `report_issue` tool by host design. Do not remove host safety behavior to make a tool-list assertion pass.
- Optional OMP peer packages at version 19.2.1 were verified on npm. The new pi-utils 0.3.3 is not published. Local fixtures may link it; release ordering must publish the utility before dependent consumers when publication is separately authorized.

## Command ownership

OMP's built-in `/tools` wins over extension registration, confirmed by actual interaction and loader logs. Tools now provides OMP `/firstpick-tools` while preserving Pi's `/tools`.

The native registry also contains `/btw`, `/skills`, `/stats` and `/goal`, colliding with static registrations in this repository. Source evidence is `reports/omp-readiness/baseline/command-collisions.json`. Workers must verify actual dispatch before changing names. Prefer `firstpick-` names where a separate OMP name is needed. Dynamic registrations and native file-based commands require runtime discovery; the static audit is incomplete.

## Other integrated host differences

- Themes preserve all sixteen Pi files. OMP does not discover plugin theme resources in 19.2.1 and prioritizes built-in names. The bundle ships sixteen `firstpick-` variants and an explicit destination-based installer. See its [technical reference](../../pi-package-themes-bundle/TECHNICAL.md). Plugin link alone is insufficient.
- Conditional prompts retain OMP's original `systemPrompt` array blocks and append a separate conditional block, absent Pi prompt options, and native `task`. Loaded governance skill metadata is obtained through skill commands. Disabled/missing/unreadable governance yields stop-delegation guidance. This is instruction routing, not tool-call enforcement. Pi's subagent adapter and Windows ordering remain separate. See the package [contributor guide](../../pi-extension-conditional-system-prompts/DEVELOPMENT.md).
- Portable skills prove complete instruction delivery and resource access, not model compliance. Optional bundled executables must also work through OMP's reported symlink path. The code-quality scanner needed canonical entrypoint paths; its regression and actual linked snapshot now pass.
- All six memory prompts were verified at a scripted loopback provider in both hosts with complete expanded bodies and multiword arguments. No memory operation or model compliance was tested.

## Evidence and worker ownership

Each package has one isolated implementation worker. Parent owns integration, shared plans, dependency coordination, review dispositions and completion. No child delegation. Keep package changes scoped, preserve safety behavior and follow the existing documentation layers.

Run checks through `t3-build`, with disposable HOME/XDG/workspace and an environment allowlist. Never load live auth, sessions, settings or memory. Use NVMe scratch. Never open foreground windows, publish, push or dispatch hosted CI.

Real OMP PTY captures are replayed through pinned xterm.js 6.0.0 in headless Chromium. Retain raw bytes, commands, source hashes, assertions, exit codes and PNG hashes. Show actual operations or instruction delivery. Registration cards and generated success screens are insufficient. The reusable renderer is [dev/omp/render-terminal.mjs](../../dev/omp/render-terminal.mjs); its input contract is documented in [dev/omp/README.md](../../dev/omp/README.md). Existing parent-only portable capture helpers are under `/home/firstpick/npm-packages/reports/omp-readiness/tooling/`; adapt copies to the worker's own evidence directory.

Review units use one fresh Neon high and one fresh Sol high run, maximum two rounds. Round 2 only checks accepted round 1 fixes and their regressions. The parent verifies findings before fixing them. Keep unverified, preexisting and platform-limited observations distinct from confirmed regressions.

## Integrated selector policy

The setup-skills worker reports that its OMP enforcement activates only after TUI `session_start` and clears on shutdown. Command metadata exists in other modes too, so registration alone does not prove active enforcement. Parent reproduced the mismatch in both orders and fixed conditional prompts at `7ef3dfac`, version0.1.5 with utility minimum `^0.3.3`. Twelve tests and twenty actual OMP scope cases pass against the committed selector in both requested extension orders. Two additional cases loaded tools, setup-skills and conditional prompts through their real linked manifests and confirmed enabled/disabled guidance. Both fresh round-two reviews passed at `606b80a9`. The accepted fixes also cover enabled internal URL line selectors, uppercase/mixed read paths, immediate model-switch selection, task guidance after tool changes, and session-branch refresh. OMP `/skills` opens its registry installer; native-excluded skills need host configuration or extension enable controls and restart/reload.

## Integrated prompt bundles

Parent baseline provider probes cover all commands in code-workflows, Git/PR and release/docs: 45 of 46 Pi/OMP full-body comparisons pass. OMP `/review` dispatches the native review request. The package worker must preserve Pi `/review` and expose OMP `/firstpick-review`, verifying interactive dispatch and full expanded content. Other names remain unchanged absent a demonstrated collision. Positional `$@`, `$1` and `$2` substitution is part of the verification oracle. See the [prompt worker contract](omp-prompt-worker-contract.md).

Tools retains native OMP ambient tools by built-in provenance. Model changes apply by the next prompt because OMP has no extension-facing model-change event. The package prunes active tools, filters supported provider declaration payloads and blocks excluded direct calls; arbitrary transports bypassing the payload hook cannot promise declaration filtering. Existing Pi/T3 behavior remains covered.

Code-workflows is integrated at `abc0c28d`, version 0.1.9. Pi retains nine canonical names; OMP uses `/firstpick-review` for the package review body and retains native `/review`. A generated alias is checked against the original body. Git/PR prompts is integrated at `ae36ebc7`, version 0.1.9, and release/docs at `1bf50bc3`, version 0.1.7. Their original policies and names are unchanged. Parent checks cover full expanded bodies, actual interactive dispatch and packaged guides. Combined checks passed eight actual OMP/Pi expansions with all four bundles and both new skill catalogs linked together. Both prompt-wave reviews completed with only a minor Git/PR fixed-template argument note, now corrected and rechecked. Fixed templates without placeholders receive trailing arguments in OMP and ignore them in Pi; user references document this.

Frontend-design is integrated at `e833f82c`, version 0.1.2, with unchanged skill/reference text. HTML-report is integrated at `8bf4addd`, version 0.1.4, with unchanged policy/validator and complete archive resources. Their source suites, real archives, OMP resource delivery and Pi discovery pass; HTML validator also passes a valid linked fixture and rejects an unfinished template. PR-writing is integrated at `012ff5ca`, version 0.1.1. Parent repeated all 34 assertions, checked source and artifact hashes, and inspected all three PNGs. Combined OMP instruction delivery, Pi discovery and packaging for these three skills pass together. Their Neon and Sol reviews passed runtime behavior; a minor HTML contributor working-directory omission is corrected and rechecked. PATCH.md0.1.8 includes fix `7ae8f4fe`. OMP uses Node on PATH and exclusive tool scheduling; Pi retains process.execPath and sequential execution. Confirmation receives the tool cancellation signal and checks it after settling. Parent before/after and both fresh round-two reviewers confirm scheduling and deadline fixes through actual OMP/Pi archive runs. No findings remain in that unit. Current27PNGs and341artifact digests match its committed source. Paper-summarizer0.1.6, project-readme0.1.3, laboratory QC theme0.1.10, network diagnostics0.1.6 and performance optimizer0.1.6 have complete instruction/resource/archive evidence and combined OMP/Pi checks, both portable wave-six package reviews pass. Auditor malformed-source-map fix a2556718 passes five tests and both scoped round-two reviews. Legacy optional scalar skill hashes and artifact shape diagnostics retain separately recorded limits.

## Extension subprocess runtime

In installed OMP 19.2.1, `process.execPath` is the compiled OMP executable. A parent real-extension probe passed a harmless `.mjs` file to `pi.exec(process.execPath, [script])`; it produced `Working...` and was killed at the 2.5-second timeout without executing the script. The same hook using `pi.exec("node", [script])` exited zero with the expected sentinel. Evidence and exact isolated commands are in `reports/omp-readiness/findings/compiled-runtime-exec/`. A source import or registration check cannot establish subprocess compatibility. Packages invoking standalone scripts must verify their actual execution path and preserve cancellation, timeouts, arguments and approval boundaries. This probe is not yet a reproduction of each package's tool behavior. No shared runtime helper is prescribed before inspecting actual callers.

## Browser companion RPC boundary

OMP rejects Pi's `get_commands` RPC and emits `available_commands_update`. WebUI owns the host-specific adapter rather than changing shared SDK behavior. Current WebUI 0.11.5 keeps explicit Pi/OMP backends, native OMP sessions and discovery, exact dialog ownership, resource policy filtering and explicit unsupported-operation errors. Its accepted round-one fixes are integrated at `862073b8`. All 265 test files, direct/supervised OMP browser checks, Pi regression and the 592-file archive runtime pass. Sol round two passes. Antigravity Neon reached its quota; the same bounded review slot is running through Pi/OpenRouter Neon.

## Upcoming package API preflight

An actual isolated installed OMP19.2.1 extension confirms `withFileMutationQueue`, `buildSessionContext`, `convertToLlm`, `SessionManager.create` and `SessionManager.forkFrom` are functions through both legacy Pi and native OMP coding-agent imports. Evidence is `reports/omp-readiness/baseline/pending-sdk-exports/`. This proves export availability only. DOCX, workbook, side-question and directory workers must exercise their actual operations before changing host adapters or claiming readiness. A text search of a single source barrel does not establish that an installed runtime export is absent. No real session or document was touched by this probe.

## Completion audit tooling

`dev/omp/audit-evidence.py` checks the full inventory, clean package trees, versions, source/artifact hashes and PNG signatures. Strict mode refuses completion while any applicable package lacks current evidence or verified-local review status. Its five isolated-repository tests cover missing evidence, pending review, tampering, changed source, escaping paths and malformed source hash maps. The latest audit covers 37 of 100 applicable packages and 239 terminal PNGs with zero integrity errors. Runtime assertions, visual inspection and independent reviews remain separate gates.

## Current runtime workstreams

- BTW 0.1.8 is integrated at `bc45b898`. OMP uses `/firstpick-btw`, `/firstpick-btw-status` and `/firstpick-btw-transfer`; Pi retains its names. Answering-model attribution, fresh branch capture after an initial failure and queued cancellation fixes pass both-host checks and Sol round two. Neon round two is running. Browser side-card command routing remains separate from native TUI support.
- DOCX 0.1.7 is integrated at `02a766f3`. Its OMP entry uses native rows and exclusive commit scheduling while Pi retains its entry. Parent checks, 23 unit tests, four real engine tests, corpus, Pi modes and packaging pass. Actual source/archive runs cover all seven tools, rendering, approvals, cancellation, drift and mutation queues. A private verified .NET 8 SDK, engine output and font cache remain in NVMe scratch. Sol round one is running; Neon remains required.
- Workbook 0.1.8 is integrated at `39c997dd`. Parent checks and 101 tests pass. Actual source/archive OMP/Pi tools cover read/render/edit/diff/validate, source/destination drift, cancellation, recovery copies and macro-byte preservation. Native Excel/VBA remains Windows-only and unverified here. New outputs require hard-link support; existing-output rename does not provide compare-and-swap against external applications. Both reviews remain required.
- CD remains applicable and incomplete. Installed OMP 19.2.1 rejects cross-cwd `ctx.switchSession(path)` for both valid empty sessions and awaited transcript-preserving forks. Matching controller source omits the required `onCwdChange` callback. Same-cwd switching succeeds and a subsequent built-in read remains at the original cwd. Parent traced public alternatives and found no supported safe replacement. Evidence is under `findings/cd-native-cwd/`; no host or package patch was made.

Current 37-package checkout coinstallation passes two isolated OMP sessions, all 26 packaged skills, the governance fixture, 16 themes, DOCX/workbook tool discovery, selectors, native commands and complete prompt alias delivery. This uses existing checkout dependencies, not a fresh dependency graph. All dependent packages using new utility behavior require `pi-utils ^0.3.3`, which remains unpublished. No publication is authorized by local readiness work.
