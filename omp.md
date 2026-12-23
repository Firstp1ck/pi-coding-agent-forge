# OMP compatibility and readiness

## Current readiness, 30 November 2026

All 100 declarations are accounted for: **86 supported packages, eleven stock-host exclusions and three user-scope exclusions**. Creator and Lifecycle have completed their remaining acceptance gates. The final source/archive integration passes for the recorded Linux scope on stock OMP 19.2.1 and Pi 1.6.0; no introduced Pi regression was demonstrated. Pi includes all 95 installation units, and OMP includes its 81 supported units. The five Lifecycle vendors load once inside their bundle.

The [final integration record](dev/omp/readiness/omp-final-integration-lock.json) binds the current trees and archives and records the retained fixture failures, baseline suite limits and same-version module-location observation. PR [45](https://github.com/Firstp1ck/pi-coding-agent-forge/pull/45) merged the verified readiness branch into `main` at `bbe9c71d`. The [completion record](dev/omp/readiness/omp-readiness-completion.json) preserves the final accounting and archived-plan identities. This is not a package-publication claim.

| Inventory disposition | Declarations | Status |
| --- | ---: | --- |
| Supported OMP packages | 86 | Local acceptance and scoped final integration complete |
| Stock-host exclusions | 11 | Unsupported on stock OMP 19.2.1 under the documented requirements |
| User-scope exclusions | 3 | Image Generation, Small Model Reliability and Workflows; unfinished OMP adaptations excluded by user choice |
| **Total** | **100** | **All remain included in Pi regression** |

## Prompt packages converted to skills, 7 December 2026

The four prompt bundles and the LEARNINGS package no longer ship prompt templates or OMP `commands/` copies. Each workflow is now a user-started Agent Skill, which OMP discovers through `pi.skills` (and `omp.skills` for LEARNINGS) and starts with `/skill:<name>`. OMP's native `/review` no longer competes with a package command, so `/skill:review` works alongside it; the five `-prompt` aliases remain as generated skills.

| Package | New version | Skills | Replaced OMP commands |
| --- | --- | ---: | --- |
| @firstpick/pi-prompts-agent-memory | 0.1.6 | 6 | `/memory-*`, `/update-memory` |
| @firstpick/pi-prompts-code-workflows | 0.2.0 | 13 | `/fix`, `/implement`, `/code-review-prompt` and the other code workflows; `/performance-boost` moved to @firstpick/pi-skill-performance-boost |
| @firstpick/pi-prompts-git-pr | 0.1.9 | 10 | `/pr`, `/git-staged-msg`, `/check-pr` and the other Git and PR workflows |
| @firstpick/pi-prompts-release-docs | 0.1.7 | 8 | `/release-new`, `/summary` and the other release workflows |
| @firstpick/pi-package-learnings | 0.1.9 | 2 new, plus `learnings` | `/ret-LEARNINGS` and `/sum-LEARNINGS`, now `ret-learnings` and `sum-learnings` |

Current evidence: each package's `npm test` validates its skills, and a live OMP session delivered `/skill:release-new 9.9.9` with its argument intact (the agent derived `dev/RELEASES/RELEASE_v9.9.9.md`). That run used the live host, not an isolated home or the loopback fixture. The prompt-expansion results recorded below for these packages, including the 30 November declarations and exact alias expansion, describe the 0.1.x prompt releases and are historical for them. The LEARNINGS host fixture now asserts `/skill:` delivery with arguments but has not been rerun.

## Overlapping skills merged, 9 December 2026

Overlapping skills were merged into one maintained skill each. The retired packages stay in the repository, marked deprecated, so existing installs keep working; their `skill://` names still resolve but describe themselves as deprecated. The OMP results recorded below for the retired packages are historical. The merged skills have not been re-verified on OMP.

| Retired skill | Package | Merged into |
| --- | --- | --- |
| `tech-deep-dive` | @firstpick/pi-skill-tech-deep-dive 0.1.7 | `research-orchestration` (@firstpick/pi-skill-research-orchestration 0.2.0) |
| `evidence-first-retrieval` | bundled in @firstpick/pi-extension-small-modal-reliability 0.2.1 | `research-orchestration` (@firstpick/pi-skill-research-orchestration 0.2.0) |
| `performance-optimizer` | @firstpick/pi-skill-performance-optimizer 0.1.7 | `performance-boost` (new package @firstpick/pi-skill-performance-boost 0.1.0) |
| `refactoring-advisor` | @firstpick/pi-skill-refactoring-advisor 0.1.7 | `code-quality` (@firstpick/pi-skill-code-quality 0.2.0, `references/refactoring.md`) |
| `design-patterns` | @firstpick/pi-skill-design-patterns 0.1.7 | `architecture-review` (@firstpick/pi-skill-architecture-review 0.1.8, `references/design-patterns.md`) |
| `code-review-prompt`, `git-pr-prompt`, `git-branch-name-prompt`, `git-staged-msg-prompt` | @firstpick/pi-prompts-code-workflows 0.2.0, @firstpick/pi-prompts-git-pr 0.1.9 | Still generated; descriptions now start "Deprecated alias of <name>; use <name>." |
| `performance-boost` (user-started) | moved out of @firstpick/pi-prompts-code-workflows before its first skill release, 0.2.0, which ships 13 skills | `performance-boost` (@firstpick/pi-skill-performance-boost 0.1.0, model-invocable) |

## Earlier dependency and registration checkpoints

The following sections preserve earlier results and open-gate descriptions. The current readiness above and final records at the end supersede those statuses.

Both host-pinned dependency graphs now install with strict peers and lifecycle scripts disabled. All 65,782 installed archive file copies match their pinned bytes; the Lifecycle vendors occur only inside their bundle. Native dependency behavior, combined host execution and the five remaining package gates are still open. [Installation proof](dev/omp/readiness/omp-host-pinned-installation-lock.json)

The combined registration check loads all intended units, but the integration gate remains incomplete. Missing local wiki corpora block enabled OMP and Pi turns before main provider delivery; six disabled-case requests receive fixture-cap errors. Parent verified the retained records and rejected three static registration false positives. [Current integration disposition](dev/omp/readiness/omp-supported-inventory-registration-lock.json)

## Earlier checkpoint before final user scope

**84 of 100 applicable packages have accepted current local evidence.** Eleven packages have documented stock-host exclusions; five packages and final integration remain open. The final target is stock OMP 19.2.1. The user permits documented exclusions for verified host blockers that require changing OMP itself. All 100 declarations remain accounted for; excluded packages are listed as unsupported rather than passed. The [exclusion evidence](dev/omp/readiness/omp-stock-host-exclusions-current.json) records the eleven dispositions and their limits. The supported OMP target is 89 packages; exclusions do not increase the 84 accepted count.

Safety Guard is now a documented stock-host exclusion; Workflows remains open. The user approved testing Pi-equivalent restrictions on OMP-only recovery, virtual and read/grep URL targets, together with a version-pinned child-discovery overlay. The [bounded preflight](plans/archive/omp-pi-equivalent-adaptation-preflight.md) preserves existing verification and review gates; no supported-package count changes.

Both bounded candidates were unsuitable for implementation: the Workflows overlay changes an authored model or leaves MCP active, and the Safety Guard wrapper permits recovery to a different target after its final check in a controlled test. The diagnostic-only audits preserve their unrun coverage. A later source assessment establishes Safety Guard’s exclusion under its native-state/writer requirements. The completed ACP diagnostic suppresses ambient MCP and preserves authored models, but lacks the live accounting and structured error signals Workflows requires. The parent rejects an ACP-only adapter. The completed private-channel diagnostic preserves exact recorded usage and structured errors, but four rows fail and five remain unrun. Parent verified its 118 retained files. The user approved conditional isolated ACP/private-telemetry implementation with Pi JSON and all existing gates preserved. The actual Node/Bun channel prerequisite comes first; Workflows remains open. The first implementation candidate has returned and remains outside integration. Parent verified its retained files and archive but reproduced missing-source edit admission and incomplete-usage acceptance. A [bounded completion pass](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/b9e7a74b20652652c248ee4d33d2a3a96f24c5db/plans/planned/omp-workflows-acp-port-completion.md) must correct both and finish native channel-fault verification before the original reviews.

The [package declarations](#package-declarations) cover every applicable manifest. The [historical strict artifact audit](reports/omp-readiness/waves/committed-declarations-1d3bbffb/current-strict-audit.json) verified 42,152 artifact hashes and 2,168 source hashes across 86 evidence groups with zero integrity errors. Fourteen packages lack a current evidence group. The [screenshot index](reports/omp-readiness/index.html) contains 542 selected captures.

The reconciliation at `c16418e8` matches that checkpoint's 100 package identities and binds its 84 accepted declarations to source. Two missing archives reproduce their original hashes; the absent review paths refer to unfinished slots with retained replacements, rather than missing completed verdicts. A [tracked evidence lock](dev/omp/readiness/omp-evidence-lock.json) pins 2,023 contained proof records and selected artifacts. The seven supplemental archives match all 805 packed files. No runtime or review was repeated; older consumer screenshots keep their original version labels. [Evidence disposition](reports/omp-readiness/waves/current-evidence-reconciliation-c16418e8/report.md)

Sol and Astra reviewed the seven committed instruction packages. Astra's bounded recheck confirmed the Code Quality and Unslop guide corrections. The current archives contain 67 verified members across the seven packages. [Current acceptance records](reports/omp-readiness/waves/committed-declarations-1d3bbffb/acceptance.json)

Grill Me's lock now installs the published Questionnaire 0.1.2. All 22 tests passed from source and archive. Pi and stock OMP each completed an interview from both forms. The historical checkout with the manually retained 0.1.1 dependency remains a separate environment failure. [Registry and host verification](reports/omp-readiness/waves/grill-published-questionnaire/verification.json)

WebUI 0.11.6 is published from PR 46’s verified package tree. Both full suites passed all 267 test files, and all 16 native cases passed. The public archive and clean installation matched all 595 files. The readiness branch includes the provider history from `main`. [Publication evidence](reports/omp-readiness/waves/committed-declarations-1d3bbffb/webui-pr46-publication.json)

Remote WebUI 0.1.12 is accepted for the recorded local scope at `f59f2680`. Both original R2 reviews verified A1/A2 and requested a correction to A3. The parent added one retry using the same authenticated cancellation handle. Source, archive and fresh installation each pass 64/64 on Node 22.19.0. Eight native ownership/preservation cases and normal installed startup/shutdown on stock Pi and OMP pass. A second rejected cancellation still reports unconfirmed cleanup. The original contended failure, failed Pi occupied-port observation and platform/LAN limits remain recorded. [Parent acceptance](reports/omp-readiness/waves/committed-declarations-1d3bbffb/remote-0112-parent-correction.json)

Qt WebUI 0.2.7 at `3708f70f` is accepted for the recorded Linux local scope. Source and exact archive each pass 326/326 on Node 22.19.0 with no skips or namespace survivors. All 123 packed and installed files match; fresh installed stock Pi 1.6.0 and OMP 19.2.1 restore the saved history and preserve the unsent edit after close. The smoke driver now checks sampling state after the model request settles; a controlled four-second reply fails before and passes after that correction. All original deadlines and assertions remain. Earlier untraced draft/recovery timeouts, scripts-disabled installation and virtual-display limits remain recorded. [Qt verification](reports/omp-readiness/waves/committed-declarations-1d3bbffb/qt-027-parent-final.json)

The all-100 preflight at `97e31dd3` failed the combined gate. Five then-open extensions failed to load on stock OMP; all five are now documented exclusions, including Safety Guard. Correcting the fixture to install Lifecycle through its parent removes the Pi archive tool conflicts; both Pi forms register 79 skills, 31 prompts, 133 extension commands and 120 tools. Five extension/prompt slash names still collide, and `/review` is consumed by the extension. Seven dependency edges remain unresolved in the reused private graph; tool execution and remaining prompt delivery are unverified. [Parent disposition](reports/omp-readiness/waves/current100-coinstallation-preflight-97e31dd3/report.md) · [Tracked proof lock](dev/omp/readiness/omp-coinstallation-preflight-lock.json)

The five general prompt aliases are implemented at `09fa092d`: `/code-review-prompt`, `/git-pr-prompt`, `/git-branch-name-prompt`, `/git-staged-msg-prompt` and `/summary-prompt`. The previous personal-name review alias is removed under the user naming decision. All 23 original templates and extension commands remain unchanged; 47 archive files and 21 recorded complete-body deliveries pass parent integrity checks. Both fresh Sol/Astra R1 reviews found no introduced defect, and parent accepted these versions for the recorded local scope. Astra’s native revalidation is incomplete; Sol’s final transport-verifier failure remains recorded. [Review checkpoint](dev/omp/readiness/omp-prompt-aliases-review-checkpoint.json)

## Documented stock-host exclusions

These eleven packages remain in the 100-package inventory but are unsupported on unmodified OMP 19.2.1 under their existing requirements. The user authorized documented exclusions when the required behavior needs a host change. The supported target is 89 packages; 84 have accepted local evidence and five remain open. Exclusions are not passes, and combined supported-inventory verification is still required.

| Package | Unsupported behavior and host limitation | Compatibility details |
| --- | --- | --- |
| Anthropic Auth Recovery | Recovery is unsupported on OMP 19.2.1: its packaged host has no supported repair target, and extensions cannot obtain the session’s allowed model choices. | [Reference](pi-extension-anthropic-auth-recovery/TECHNICAL.md#omp-1921-compatibility) |
| Git Guided Workflow | Guided Git generation is unsupported on OMP 19.2.1 because extensions cannot obtain the session’s allowed model choices. | [Reference](pi-extension-git-guided-workflow/TECHNICAL.md#omp-1921-compatibility) |
| Model Research | Research-worker selection is unsupported on OMP 19.2.1 because extensions cannot obtain the session’s allowed model choices. | [Reference](pi-extension-model-research/TECHNICAL.md#omp-1921-compatibility) |
| Plan Mode Toggle | Planning-model selection is unsupported on OMP 19.2.1 because extensions cannot obtain the session’s allowed model choices. | [Reference](pi-extension-plan-mode-toggle/TECHNICAL.md#omp-1921-compatibility) |
| Review | Reviewer-model setup is unsupported on OMP 19.2.1 because extensions cannot obtain the session’s allowed model choices. | [Reference](pi-extension-review/TECHNICAL.md#omp-1921-compatibility) |
| CD | Changing directories with this extension is unsupported on stock OMP 19.2.1: the host refuses an extension session switch into another working directory. | [Reference](pi-extension-cd/TECHNICAL.md#omp-1921-compatibility) |
| Fish User Bash | This shell override is unsupported on OMP 19.2.1: extensions cannot select the shell for each user command while preserving live output and cancellation. | [Reference](pi-extension-fish-user-bash/TECHNICAL.md#omp-1921-compatibility) |
| Git Footer Status | Footer replacement is unsupported on OMP 19.2.1: the host ignores custom footer registrations. | [Reference](pi-extension-git-footer-status/TECHNICAL.md#omp-1921-compatibility) |
| Writer | Writer is unsupported on OMP 19.2.1 because the host always treats workspaces as trusted and supplies no real workspace-trust decision. | [Reference](pi-package-writer/TECHNICAL.md#omp-1921-compatibility) |
| Natural Conversation | Safe conversation mode is unsupported on OMP 19.2.1: leaving it does not restore native tool commands correctly, and refusing a delegated task can crash the interface. | [Reference](pi-package-natural-conversation/TECHNICAL.md#omp-1921-compatibility) |
| Safety Guard | Native edit protection is unsupported on OMP 19.2.1: extensions cannot refuse the actual recovered write while preserving the host’s edit state and native writer. | [Reference](pi-extension-safety-guard/TECHNICAL.md#omp-1921-compatibility) |

Git Footer could be redesigned around status rows, and Writer could gain a package-owned trust policy. Those alternatives do not preserve the required footer replacement or host-owned trust decision and have not been selected or implemented. The exclusions are scoped to the existing contracts; they do not establish that every redesign or later OMP release needs a host patch.

The [tracked exclusion record](dev/omp/readiness/omp-stock-host-exclusions-current.json) binds each requirement, current documentation tree, unchanged runtime files, retained native observations and stock source hashes. No runtime probe was rerun for this documentation update. Pi runtime and manifests remain unchanged. Private host candidates are diagnostic only. Safety Guard’s public native callback exists, but no supported composition exposes the owning host edit state and writer. Workflows remains open because ACP offers a concrete package-only alternative. Cancelled work, provider rejection and incomplete reviews remain open gates.

## Earlier package checkpoints

All 17 original replacements for unfinished Neon slots have returned. The current lineup is Sol and Astra through Codex at high effort, following the user's decision. Manual Git Review 0.1.6, Governance 0.1.5, Stop Slop 0.1.1 and Notes 0.2.6 now join Quickshell, Refinement Loop and Reviewer Diversity with accepted local evidence. Notes passed both bounded documentation reviews. Completed historical reviews remain recorded; the model change does not waive a gate or add a third round.

Tech News 0.2.4 prevents cancelled setup answers from reaching the settings commit and isolates contributor tests from caller storage. All 63 tests pass from source and archive; five commit regressions fail against the old runtime. Two actual OMP ordering cases per form preserve absent settings, and all four ordinary Pi/OMP source/archive flows pass. Both Sol and Astra bounded R2 pass on the final source and archive. Tech News is accepted for the recorded local scope; broader compiler, security-fallback and registry limits remain explicit. Plan Executor 0.2.7 is accepted for local evidence after parent correction of Astra R2’s replacement-run regression; the original request-changes verdict remains recorded without a third round. Cursor Composer 0.2.3 is accepted for local evidence after parent correction of Astra R2’s late SDK-error remainder. Both original review verdicts remain recorded without a third round. Todo Progress 0.3.9 is accepted for local evidence after parent correction of Astra R2’s remaining A3 ownership finding. Original failed review verdicts remain recorded without a third round. Remote WebUI 0.1.11 A1/A2 is integrated and parent-verified; A3 remains blocked at its startup ownership prerequisite. Tauri 0.2.4 is accepted after correcting its ignored verifier and passing a fresh 75-command replay. Shipped bytes and all historical artifacts remain preserved. Creator 0.1.4 passes parent corrections for the output refusal and contributor preflight findings; the required Sol review remains incomplete. The refreshed Lifecycle 0.1.10 passes combined checks but cannot be accepted while Creator remains open.

Qt WebUI 0.2.6 passes both complete 323-test checks; stale lock and dependency/release gates remain open. CD passes its bounded fixes on the reviewed private candidate; the fresh stock OMP 19.2.1 control still rejects the directory switch. No candidate host has been adopted.

The full artifact audit at `dda6de25` and later increments are retained. The latest increment verifies Creator 0.1.4 and Lifecycle 0.1.10 while preserving all 2,349 prior artifact digests for those two groups. All 2,074 source hashes across 79 clean evidence groups were rechecked. Seven user-edited packages remain excluded from clean acceptance. The dashboard selects 528 screenshots, reports 75 clean accepted packages and retains seven source errors. Runtime assertions remain scoped to their recorded runs.

Cursor Composer 0.2.3 at `461c6182`, tree `5dd9a9703ec996c819b491a142978dfaf17adab8`, suppresses errors from native commands cancelled by session reset while preserving current-command errors. Source and exact archive suites pass 23/23; the added regression fails on 0.2.2. Four fresh stock OMP/Pi host cases pass with 10 loopback requests, 15 disposed SDK agents and no owned survivors. Both real OMP `/clear` controls keep the terminal, saved transcript and fresh SDK input clean. Six new genuine captures replace the six older selections; all 1,160 historical artifact hashes remain preserved. Sol R2’s qualified pass and Astra R2’s request-changes verdict remain unchanged. The small parent correction is verified separately, with no third review round. Acceptance covers the recorded Linux synthetic scope; real SDK, compiler, registry and final inventory gates remain open.

Todo Progress 0.3.9 at `10c59f8c`, tree `14e677d58ed442249618a3b39518375105188c9c`, corrects the remaining A3 finding. OMP captures tool ownership at its awaited pre-execution boundary, so late start and end notifications cannot credit a newer goal. Final execution arguments and once-only progress credit remain intact. Source and exact archive suites pass 103/103; the new ownership regression fails on 0.3.8. Five fresh stock OMP/Pi cases use 18 loopback requests. Both two-old-read cases preserve the new goal’s entire snapshot, while same-owner work advances progress exactly once. All nine archive members match source; 5,603 historical artifact hashes and 39 unrelated user-file hashes remain unchanged. Three current genuine terminal frames were inspected. Original Sol and Astra R2 request-changes verdicts are preserved with this separate parent correction; no third review round. Acceptance covers the recorded Linux synthetic scope. Full native compilation, registry installation, T3 Tasks, other platforms, live model compliance and final inventory remain open.

Remote WebUI’s package-only fix stopped without source changes. Parent checked 783 source/dependency/recipe hashes and three default-supervised startup records: populated timeout leaves its supervisor/RPC alive, empty startup cleans itself up, and the pre-existing-session control preserves retained work. Safe per-start ownership/cancellation remains a shared WebUI prerequisite; existing scope shutdown can affect pre-existing sessions. That stopped attempt remains diagnostic evidence. The separate A1/A2 delivery is integrated as 0.1.11 at `7de0ce57`, tree `da64441c0afae52a5b7e141c54d6c2e1855a0a80`. Fresh parent source/archive checks pass 54/54, both startup-oracle cases pass per form, and an actual isolated occupied-port launch returns within the production deadline with no readiness, detach or remaining HTTP PID. Parent audited four native Pi/OMP flows and 40 awaited-consent cases, 19 source hashes, 18 archive members and 1,306 worker artifacts. Seven genuine captures were inspected. A3 remains blocked; both original bounded R2 slots remain reserved. No readiness acceptance is added.

Qt WebUI 0.2.6 at `aeb33c93`, tree `ec56b478a297d26fa58dbba463bc023abb728378`, passes both complete source and archive checks: 323/323 with no skips or cancellations. Explicit scrollbar hover restores the documented theme feedback on platforms that default it off. The worktree fixture now preserves its private state directory when inheriting Git settings. All 122 archive members match source bytes and modes. Native runtime files are unchanged from 0.2.5, so its earlier host evidence remains separate. Fresh offscreen Qt input checks cover dark/light themes at 100% and 200% scaling; four current frames were inspected. The first 322/323 full run, earlier failed suites and capture-helper failures remain recorded. No third review round was added, and Astra R2's original verdict is unchanged. The stale lock, recorded dependency publication and other release/runtime gates still prevent acceptance.

## Verified combined behavior

| Configuration | Observed result | Evidence |
| --- | --- | --- |
| 80 clean source packages on OMP 19.2.1 | Two profile cases pass: 50 skills, 105 tools, 154 commands, 16 themes, exact prompt expansion and enabled/disabled scoped routing | [Source audit](reports/omp-readiness/waves/current-80-checkout-coexistence/audit.json) |
| Same source checkout on Pi 1.6.0 | Fails Grill Me loading because its nested Questionnaire is 0.1.1; the manifest requires 0.1.2 | [Checkout failure](reports/omp-readiness/waves/current-80-checkout-coexistence/pi-attempt-03/state/assessment.json) |
| Private Pi source setup with the declared Questionnaire 0.1.2 | Passes 50-skill/183-command discovery, full prompt delivery, and a default catalog of 104 configured tools and 98 provider-visible tools | [Private dependency audit](reports/omp-readiness/waves/current-80-checkout-coexistence/pi/audit.json) |
| 80 extracted current archives on OMP and Pi | Both OMP profiles and Pi discovery/prompt/catalog checks pass. All 1,804 packed files retain their bytes and modes. The catalog contains one Questionnaire and the Grill tools | [Archive audit](reports/omp-readiness/waves/current-80-archive-coexistence/audit.json) |

The archive run uses 57 retained archives and 23 fresh offline packs from tracked copies, with packaging scripts disabled. All first-party runtime dependencies point to extracted archives; installed external dependencies are reused. Grill Me's archive bundles Questionnaire 0.1.2. The original checkout dependency remains unchanged.

These combined runs check loading, discovery and instruction delivery. They execute no package tools. The archive run made 100 OMP loopback requests, including 98 native skill-description compressions, and two Pi foreground requests. All 2,120 tracked package files and 31 unrelated user-file hashes remain unchanged. One fixture-owned OMP daemon required cleanup; no owned processes remained after verification. The enclosing lifecycle bundle and five user-edited skills are excluded. Package-specific operation evidence remains separate, and final 100-package integration is still required.

Workflows remains open after two bounded prerequisite attempts on unchanged stock OMP19.2.1. The scratch candidate blocks tested outside reads but fails network redirect restrictions and model-preserving MCP suppression, and rejects some normal search forms. All 291 final artifact hashes verify; the redirect-loop fixture defect and request-accounting gaps are retained. No package port or third attempt is accepted. [Final parent disposition](reports/omp-readiness/waves/workflows-preflight-parent/pinned-controls-parent-audit.json)

## Historical readiness gates before final user scope

The rows below partition all 100 applicable packages.

| Current disposition | Packages | What remains |
| --- | ---: | --- |
| Clean accepted local source | 84 | Final supported-inventory integration and applicable release prerequisites |
| Creator candidate with unresolved review gates | 1 | Parent verified the two Astra corrections. The required Sol slot remains incomplete. |
| Enclosing Lifecycle vendor gate | 1 | Its own bounded reviews pass; Creator remains open |
| Safety Guard unresolved | 1 | Actual-target authorization binding; package-only impossibility is not established |
| Documented stock-host exclusions | 10 | Unsupported on stock 19.2.1 under the required behavior; not passes |
| Image Generation pending | 1 | Required trust preflight and authorized worker resumption |
| Small Model Reliability incomplete | 1 | Continuation ended with provider rejection; no automatic retry or substitute |
| Workflows preflight blocked | 1 | Preserve network restrictions through native redirects, suppress MCP without disabling authored models, and preserve normal search |
| **Total applicable** | **100** | **Supported-package gates and verified documented host exclusions must account for every entry** |

The approved [lifecycle path exception](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/b9e7a74b20652652c248ee4d33d2a3a96f24c5db/plans/planned/omp-lifecycle-generated-path-decision.md) is implemented. Lifecycle 0.1.9 delivers four complete skills and includes Refinement 0.1.2. Both bounded reviewers independently verified the four → four → five catalog transition after separate explicit draft installation. The old Pi fixture falsely passed when a readable draft was excluded from the catalog; the corrected fixture fails that control and also rejects an advertised draft at the wrong location. All 102 archive members match recorded bytes and modes. Vendor bytes and policy bodies are preserved. Creator's two remaining findings, incomplete Sol slot and release checks still prevent enclosing acceptance.

The reviewed private model-scope candidate is not installed-host adoption. No live OMP binary or configuration has been replaced. Safety Guard's approved fresh-human delete/move policy remains required, but actual-target binding is still unestablished. The Workflows and Reliability diagnostic results do not prove a general native API impossibility or a completed port.

Historical quota and provider failures remain recorded after all 17 original Astra replacements returned. Creator's required Sol R2 attempt also failed and remains unresolved; the Neon-to-Astra change does not retry that rejected Sol attempt. No prohibited-route recovery or third review round is counted. Qt's previous failed suites and peer-dependency warning remain recorded; its current full checks pass, while lock and release gates remain open. Compilation, minimum runtime, registry installation, real credentials/publication and platform limits are recorded per package rather than waived globally.

## Using this checkout

Follow the [local OMP installation guide](README.md#use-this-checkout-with-omp) and each package's README for supported commands and limitations. Local linking is the verified installation route. Utils 0.3.3, Questionnaire 0.1.2 and Patch MD 0.1.8 are published. The required OMP WebUI provider release is still pending. Provider distribution checks do not establish every consumer installation or publication gate. The [current contract](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/b9e7a74b20652652c248ee4d33d2a3a96f24c5db/plans/planned/omp-current-contract.md) describes implementation and review boundaries. The plan stays under `plans/planned/` until all acceptance gates pass.

Current working-file verification covers Bug Reporter, Code Quality, Feature Workflow, Frontend Design, Unslop, Git PR Prompts and PR Writing without changing any package files. Seven fresh archives match 67 source members; 38 OMP body reads, 24 Pi catalog/path assertions, 30 prompt expansions and both linked scanner cases pass. Code Quality passes 80 tests per form with eight platform skips; the other declared checks pass. Two existing Git PR documentation links require repository layout. The [working-file report](reports/omp-readiness/waves/user-source-revalidation-32f36fa3/report.md) retains exact 94-file snapshots, failures and two inspected native prompt captures. These checks do not replace historical review targets or finalize the edited source. The strict audit remains at 75 clean accepted packages, seven source errors and 25 open declarations.

Creator 0.1.4 corrects the two remaining Astra R2 cases. An intermediate directory alias is followed before a later parent component, preserving legitimate safe output; the contributor fixture rejects unrelated or unusable TypeBox selections before setup. Source and archive each pass 25 tests; the four new failure cases reproduce on 0.1.3. Four fresh Pi/OMP runs use 202 requests and pass 16 complete original-generator comparisons. The enclosing Lifecycle 0.1.10 refreshes the generated copies through the unchanged synchronizer: three tests per form, all 102 archive members and four complete host runs with 348 requests pass. Policy and instruction bytes and the six approved generated-only substitutions remain unchanged. Four Creator and two bundle captures were inspected. The missing-oracle host attempts and capture-label error remain failed records. These are bounded parent corrections, not another review round. Astra R2’s original verdict is retained, and the separate provider-rejected Sol R2 remains incomplete. Creator and bundle acceptance remain withheld.

PR [43](https://github.com/Firstp1ck/pi-coding-agent-forge/pull/43) merged as `71d2b1e0`; Utils 0.3.3, Questionnaire 0.1.2 and Patch MD 0.1.8 are published. Registry integrity, downloaded tarballs and all 68 anonymously installed files match the reviewed bytes and modes. Fresh public checks cover all 100 current manifests and 44 first-party dependency edges. Only two ranges remain unavailable, both for WebUI in Qt WebUI and Remote WebUI. WebUI 0.11.6 implementation is complete at `77dce89f` using published Utils and refreshed locks. It remains isolated, unintegrated, independently unreviewed and unpublished at the user’s stop boundary. The earlier Qt ETARGET and 35-edge failure remain historical evidence. Local acceptance stays at 75 clean packages, with 25 declarations open. See the [publication and remaining dependency report](reports/omp-readiness/waves/provider-release-71d2b1e0/readiness-refresh/report.md). The user authorized these four provider releases; consumer publication remains outside this pass.

A fresh full inventory audit at `e229f670` rechecked 42,019 artifact digests and 2,074 source hashes across 79 evidence groups and 528 selected frames. It initially rejected Remote’s A1/A2 evidence directory because it was an external symlink. A contained snapshot preserves all 1,307 affected digests and modes; the original link and target remain retained. The unchanged strict auditor now reports only the seven existing user-source errors. All 141 selected manifest paths exist. Two stock OMP startup checks with the Lifecycle bundle and its five vendors in opposite orders expose all 16 expected tools once, 22 unique commands and eight skill names after native disambiguation. These are source discovery checks, with no model turn or tool execution; each required cleanup of one fixture-owned process. Local acceptance remains 75 packages with 25 open declarations. See the [full inventory report](reports/omp-readiness/waves/full-inventory-e229f670/report.md) for the raw audits, repair, failed fixture attempts and remaining gates.

Remote’s A3 startup cleanup now has a separate [shared WebUI prerequisite contract](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/b9e7a74b20652652c248ee4d33d2a3a96f24c5db/plans/planned/omp-webui-startup-ownership-contract.md). It requires receipts for resources created by one startup, cancellation without controller attachment, preservation after adoption and normal detached success. The parent authorizes this bounded local implementation under the accepted A3 requirement; no broader shutdown, live host change or publication is authorized. One isolated Sol writer owns WebUI; Remote integration follows only after the shared capability is verified. Existing accepted source and all readiness counts remain unchanged until an inspected candidate is integrated. The original Remote Sol/Astra R2 slots remain reserved.

## Package declarations

The full merge into shared `main` is scheduled after all 100 packages pass their readiness gates and final integration on stock OMP 19.2.1. The model-selection and directory-change host patches remain diagnostic.

At `422434d3`, the declarations record the exact names, versions and package trees of all 100 applicable manifests. The GUI Testing scaffold is excluded because it has no implementation. [Machine-readable declarations](reports/omp-readiness/waves/committed-declarations-1d3bbffb/consumer-integration-declarations.json)

| Package | Version | OMP declaration |
| --- | --- | --- |
| @firstpick/pi-extension-anthropic-auth-recovery | 0.3.1 | excluded-stock-host |
| @firstpick/pi-extension-archwiki-local | 0.1.11 | accepted-local-evidence |
| @firstpick/pi-extension-aur-review | 0.1.6 | accepted-local-evidence |
| @firstpick/pi-extension-bang-command-autocomplete | 0.2.4 | accepted-local-evidence |
| @firstpick/pi-extension-brave-search | 0.2.5 | accepted-local-evidence |
| @firstpick/pi-extension-btw | 0.1.8 | accepted-local-evidence |
| @firstpick/pi-extension-cd | 0.1.5 | excluded-stock-host |
| @firstpick/pi-extension-codex-fast-mode | 0.1.3 | accepted-local-evidence |
| @firstpick/pi-extension-conditional-system-prompts | 0.1.5 | accepted-local-evidence |
| @firstpick/pi-extension-cursor-composer | 0.2.3 | accepted-local-evidence |
| @firstpick/pi-extension-docx | 0.1.7 | accepted-local-evidence |
| @firstpick/pi-extension-feature-system-prompt | 0.1.8 | accepted-local-evidence |
| @firstpick/pi-extension-fish-user-bash | 0.2.4 | excluded-stock-host |
| @firstpick/pi-extension-git-footer-status | 0.5.5 | excluded-stock-host |
| @firstpick/pi-extension-git-guided-workflow | 0.1.8 | excluded-stock-host |
| @firstpick/pi-extension-grill-me | 0.1.9 | accepted-local-evidence |
| @firstpick/pi-extension-hyprland-wiki-local | 0.1.11 | accepted-local-evidence |
| @firstpick/pi-extension-image-generation | 0.1.0 | pending |
| @firstpick/pi-extension-model-research | 0.1.0 | excluded-stock-host |
| @firstpick/pi-extension-nixos-wiki-local | 0.1.10 | accepted-local-evidence |
| @firstpick/pi-extension-notes | 0.2.6 | accepted-local-evidence |
| @firstpick/pi-extension-plan-executor | 0.2.7 | accepted-local-evidence |
| @firstpick/pi-extension-plan-mode-toggle | 0.2.1 | excluded-stock-host |
| @firstpick/pi-extension-quickshell-wiki-local | 0.2.2 | accepted-local-evidence |
| @firstpick/pi-extension-raspberrypi-wiki-local | 0.1.9 | accepted-local-evidence |
| @firstpick/pi-extension-release-aur | 0.1.11 | accepted-local-evidence |
| @firstpick/pi-extension-release-npm | 0.5.5 | accepted-local-evidence |
| @firstpick/pi-extension-reverse-last | 0.2.4 | accepted-local-evidence |
| @firstpick/pi-extension-review | 0.1.3 | excluded-stock-host |
| @firstpick/pi-extension-safety-guard | 0.3.3 | excluded-stock-host |
| @firstpick/pi-extension-setup-skills | 0.3.2 | accepted-local-evidence |
| @firstpick/pi-extension-small-modal-reliability | 0.1.8 | implementation-incomplete-provider-rejected |
| @firstpick/pi-extension-stats | 0.3.7 | accepted-local-evidence |
| @firstpick/pi-extension-subagent-minimum-fanout | 0.1.7 | accepted-local-evidence |
| @firstpick/pi-extension-tech-news | 0.2.4 | accepted-local-evidence |
| @firstpick/pi-extension-todo-progress | 0.3.9 | accepted-local-evidence |
| @firstpick/pi-extension-tools | 0.2.9 | accepted-local-evidence |
| @firstpick/pi-extension-upgrade-extensions | 0.1.11 | accepted-local-evidence |
| @firstpick/pi-extension-wiki-tools | 0.1.8 | accepted-local-evidence |
| @firstpick/pi-extension-workbook | 0.1.9 | accepted-local-evidence |
| @firstpick/pi-extension-workflows | 0.2.1 | implementation-review-pending |
| @firstpick/pi-package-learnings | 0.1.9 | accepted-local-evidence |
| @firstpick/pi-package-natural-conversation | 0.1.5 | excluded-stock-host |
| @firstpick/pi-prompts-agent-memory | 0.1.6 | accepted-local-evidence |
| @firstpick/pi-prompts-code-workflows | 0.1.10 | accepted-local-evidence |
| @firstpick/pi-prompts-git-pr | 0.1.10 | accepted-local-evidence |
| @firstpick/pi-prompts-release-docs | 0.1.8 | accepted-local-evidence |
| @firstpick/pi-package-qt-webui | 0.2.7 | integrated-candidate-source-draft-timeout-open |
| @firstpick/pi-package-questionnaire | 0.1.2 | accepted-local-evidence |
| @firstpick/pi-package-remote-webui | 0.1.12 | accepted-local-evidence |
| @firstpick/pi-package-skill-lifecycle | 0.1.10 | reviews-passed-vendor-gate-pending |
| @firstpick/pi-themes-bundle | 0.1.8 | accepted-local-evidence |

The agent-memory, code-workflows, Git PR, release-docs and LEARNINGS rows describe their prompt-template releases. Their 0.2.0 skill releases are covered in [Prompt packages converted to skills](#prompt-packages-converted-to-skills-7-december-2026) and have not been through these declaration gates.
| @firstpick/pi-package-webui | 0.11.5 | accepted-local-evidence |
| @firstpick/pi-package-writer | 0.1.0 | excluded-stock-host |
| @firstpick/pi-skill-acceptance-tester | 0.1.6 | accepted-local-evidence |
| @firstpick/pi-skill-architecture-review | 0.1.6 | accepted-local-evidence |
| @firstpick/pi-skill-backup-manager | 0.1.6 | accepted-local-evidence |
| @firstpick/pi-skill-bug-reporter | 0.1.6 | accepted-local-evidence |
| @firstpick/pi-skill-code-quality | 0.1.9 | accepted-local-evidence |
| @firstpick/pi-skill-code-security | 0.1.6 | accepted-local-evidence |
| @firstpick/pi-skill-competitor-analysis | 0.1.6 | accepted-local-evidence |
| @firstpick/pi-skill-deep-research | 0.1.10 | accepted-local-evidence |
| @firstpick/pi-skill-deployment-automation | 0.1.6 | accepted-local-evidence |
| @firstpick/pi-skill-design-patterns | 0.1.6 | accepted-local-evidence |
| @firstpick/pi-skill-desktop-visual-design | 0.1.2 | accepted-local-evidence |
| @firstpick/pi-skill-dolt-database-version-control | 0.1.5 | accepted-local-evidence |
| @firstpick/pi-skill-explainer-video | 0.2.1 | accepted-local-evidence |
| @firstpick/pi-skill-feature-development-workflow | 0.1.4 | accepted-local-evidence |
| @firstpick/pi-skill-frontend-design | 0.1.2 | accepted-local-evidence |
| @firstpick/pi-skill-html-report | 0.1.4 | accepted-local-evidence |
| @firstpick/pi-skill-lab-qc-presentation-theme | 0.1.10 | accepted-local-evidence |
| @firstpick/pi-skill-network-diagnostics | 0.1.6 | accepted-local-evidence |
| @firstpick/pi-skill-paper-summarizer | 0.1.6 | accepted-local-evidence |
| @firstpick/pi-skill-patch-md | 0.1.8 | accepted-local-evidence |
| @firstpick/pi-skill-performance-optimizer | 0.1.6 | accepted-local-evidence |
| @firstpick/pi-skill-pr-writing | 0.1.1 | accepted-local-evidence |
| @firstpick/pi-skill-project-readme | 0.1.3 | accepted-local-evidence |
| @firstpick/pi-skill-refactoring-advisor | 0.1.6 | accepted-local-evidence |
| @firstpick/pi-skill-repo-explorer | 0.2.3 | accepted-local-evidence |
| @firstpick/pi-skill-requirements-engineering | 0.1.2 | accepted-local-evidence |
| @firstpick/pi-skill-research-orchestration | 0.1.9 | accepted-local-evidence |
| @firstpick/pi-skill-rust-rewrite | 0.2.1 | accepted-local-evidence |
| @firstpick/pi-skill-sailfishos | 0.1.1 | accepted-local-evidence |
| @firstpick/pi-skill-server-audit | 0.1.6 | accepted-local-evidence |
| @firstpick/pi-skill-shoo-auth | 0.1.5 | accepted-local-evidence |
| @firstpick/pi-skill-spec-vs-impl-checker | 0.1.6 | accepted-local-evidence |
| @firstpick/pi-skill-stop-slop | 0.1.1 | accepted-local-evidence |
| @firstpick/pi-skill-subagent-governance | 0.1.5 | accepted-local-evidence |
| @firstpick/pi-skill-tauri-django-react | 0.2.4 | accepted-local-evidence |
| @firstpick/pi-skill-tech-debt-tracker | 0.1.6 | accepted-local-evidence |
| @firstpick/pi-skill-tech-deep-dive | 0.1.6 | accepted-local-evidence |
| @firstpick/pi-skill-test-plan-generator | 0.1.6 | accepted-local-evidence |
| @firstpick/pi-skill-unslop | 0.1.3 | accepted-local-evidence |
| @firstpick/pi-skill-vulnerability-scanner | 0.1.6 | accepted-local-evidence |
| @firstpick/pi-utils | 0.3.3 | accepted-local-evidence |
| @firstpick/pi-extension-memory-helper | 0.1.10 | accepted-local-evidence |
| @firstpick/pi-skill-skill-bank-manager | 0.1.1 | accepted-local-evidence |
| @firstpick/pi-skill-skill-creator | 0.1.4 | screenshots-verified-review-pending |
| @firstpick/pi-skill-skill-evaluator | 0.1.1 | accepted-local-evidence |
| @firstpick/pi-skill-skill-refinement-loop | 0.1.2 | accepted-local-evidence |

## Historical compatibility probe, 27 November 2026

The following tables preserve the starting probe. Their versions, catalog badges and runtime results are historical. They do not describe the current migration branch or override the checkpoint above. The original probe text is otherwise retained.

Tested 96 top-level packages with the installed Linux standalone build of OMP 19.2.1 on 2026-11-27. The checkout was at `2cb90ceb` with local edits. Five vendored packages were also linked and tested individually. The four prompt bundles were retested after the compatibility edits described below. [OMP upstream](https://github.com/can1357/oh-my-pi/tree/v19.2.1)

All 40 top-level skill packages delivered their instructions through OMP’s read tool. Two also ship extension tools, so their overall status is “Registered” pending checks of those tools. Extensions need individual checks. For example, OMP can read the DOCX skill while rejecting the extension that supplies its editing tools. The ArchWiki smoke test succeeded on the host’s installed corpus.

The **omp packages catalog** column records the public badge for each npm package name on 2026-11-27. The catalog returned **Untested on omp** for 54 packages and **Not listed** for 47. Listed packages get their category from publisher tags and compatibility reports. The adjacent **Status** column records the local runtime tests. [How the independent catalog assigns badges](https://omppackages.com/about)

| Top-level status | Packages | What the result establishes |
|---|---:|---|
| Blocked | 19 | The loader, a required hook, or the format validator rejected the package. |
| Unavailable | 1 | The checkout lacks an implemented entry point for the advertised feature. |
| Partial | 7 | Some features worked and another documented surface failed or was absent. |
| Needs setup | 4 | The command ran and reported a missing local prerequisite. |
| Inactive by default | 1 | The entry point loads but its trigger does not match the default tools. |
| Registered | 14 | Commands or tools appeared. Their primary workflow remains unverified. |
| Library | 1 | Compatibility depends on the imported utility. |
| Works on OMP | 28 | These unlisted packages passed a live OMP 19.2.1 check: skill delivery, command execution or template expansion, or wiki template discovery. Each row identifies the behavior tested. |
| Command tested | 5 | The named command returned the recorded result or delivered the expected template to the model. |
| Workflow tested | 1 | A local operation returned usable data. |
| Skill verified | 15 | The skill body reached the model in a scripted tool round trip. |

### Blockers and setup requirements

| Local package | Version | Status | omp packages catalog | Observed behavior |
|---|---|---|---|---|
| [pi-extension-brave-search](pi-extension-brave-search/) | 0.2.4 | Blocked | [Not listed](https://omppackages.com/badge/@firstpick/pi-extension-brave-search.svg) | `index.ts` failed to load. OMP rejects the legacy `@earendil-works/pi-tui` import. |
| [pi-extension-btw](pi-extension-btw/) | 0.1.6 | Blocked | [Not listed](https://omppackages.com/badge/@firstpick/pi-extension-btw.svg) | `index.ts` failed to load. OMP rejects the legacy `@earendil-works/pi-tui` import. |
| [pi-extension-cd](pi-extension-cd/) | 0.1.3 | Blocked | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-cd) | `index.ts` failed to load. OMP rejects the legacy `@earendil-works/pi-tui` import. |
| [pi-extension-conditional-system-prompts](pi-extension-conditional-system-prompts/) | 0.1.3 | Blocked | [Not listed](https://omppackages.com/badge/@firstpick/pi-extension-conditional-system-prompts.svg) | A local model turn triggered the hook and OMP logged an exception reading event.systemPromptOptions.selectedTools. |
| [pi-extension-cursor-composer](pi-extension-cursor-composer/) | 0.2.0 | Blocked | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-cursor-composer) | `index.ts` failed to load. OMP rejects the legacy `@earendil-works/pi-tui` import. |
| [pi-extension-feature-system-prompt](pi-extension-feature-system-prompt/) | 0.1.7 | Blocked | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-feature-system-prompt) | `feature-system-prompt.ts` failed to load. Missing export `ModelRuntime`. |
| [pi-extension-fish-user-bash](pi-extension-fish-user-bash/) | 0.2.4 | Blocked | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-fish-user-bash) | `index.ts` failed to load. Missing export `createLocalBashOperations`. |
| [pi-extension-git-footer-status](pi-extension-git-footer-status/) | 0.5.5 | Blocked | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-git-footer-status) | `index.ts` failed to load. OMP rejects the legacy `@earendil-works/pi-tui` import. |
| [pi-extension-git-guided-workflow](pi-extension-git-guided-workflow/) | 0.1.8 | Blocked | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-git-guided-workflow) | `index.ts` failed to load. OMP rejects the legacy `@earendil-works/pi-tui` import. |
| [pi-extension-notes](pi-extension-notes/) | 0.2.4 | Blocked | [Not listed](https://omppackages.com/badge/@firstpick/pi-extension-notes.svg) | `index.ts` failed to load. OMP rejects the legacy `@earendil-works/pi-tui` import. |
| [pi-extension-plan-executor](pi-extension-plan-executor/) | 0.2.3 | Blocked | [Not listed](https://omppackages.com/badge/@firstpick/pi-extension-plan-executor.svg) | `index.ts` failed to load. OMP rejects the legacy `@earendil-works/pi-tui` import. |
| [pi-extension-release-npm](pi-extension-release-npm/) | 0.5.3 | Blocked | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-release-npm) | `index.ts` failed to load. OMP rejects the legacy `@earendil-works/pi-tui` import. |
| [pi-extension-reverse-last](pi-extension-reverse-last/) | 0.2.2 | Blocked | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-reverse-last) | `index.ts` failed to load. OMP rejects the legacy `@earendil-works/pi-tui` import. |
| [pi-extension-review](pi-extension-review/) | 0.1.3 | Blocked | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-review) | `index.ts` failed to load. OMP rejects the legacy `@earendil-works/pi-tui` import. |
| [pi-extension-safety-guard](pi-extension-safety-guard/) | 0.3.3 | Blocked | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-safety-guard) | `index.ts` failed to load. OMP rejects the legacy `@earendil-works/pi-tui` import. |
| [pi-extension-setup-skills](pi-extension-setup-skills/) | 0.3.0 | Blocked | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-setup-skills) | `index.ts` failed to load. OMP rejects the legacy `@earendil-works/pi-tui` import. |
| [pi-extension-tech-news](pi-extension-tech-news/) | 0.2.2 | Blocked | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-tech-news) | `index.ts` failed to load. OMP rejects the legacy `@earendil-works/pi-tui` import. |
| [pi-extension-tools](pi-extension-tools/) | 0.2.7 | Blocked | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-tools) | `index.ts` failed to load. OMP rejects the legacy `@earendil-works/pi-tui` import. |
| [pi-package-themes-bundle](pi-package-themes-bundle/) | 0.1.7 | Blocked | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-themes-bundle) | All 16 palette files failed the OMP 19.2.1 validator. Missing required colors include pythonMode, btwMode and statusLineSep. |
| [pi-extension-gui-testing](pi-extension-gui-testing/) | 0.1.0 | Unavailable | [Not listed](https://omppackages.com/badge/@firstpick/pi-extension-gui-testing.svg) | The entry point is empty and the declared skills directory is absent. |
| [pi-extension-docx](pi-extension-docx/) | 0.1.6 | Partial | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-docx) | `index.ts` failed to load. OMP rejects the legacy `@earendil-works/pi-tui` import. Read `skill://docx-editor`. |
| [pi-extension-stats](pi-extension-stats/) | 0.3.4 | Partial | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-stats) | Registered `/stats-tokens`, `/stats-most-expense` and 7 more. `/stats-last` — No sessions found for this workspace yet. Built-in /stats takes precedence. OMP skipped the extension command. |
| [pi-extension-workbook](pi-extension-workbook/) | 0.1.7 | Partial | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-workbook) | Read `skill://workbook-editor`. Registered `/workbook-doctor`, `/workbook-vba`. 8 added tools, including `workbook_inspect`. `/workbook-doctor` — Doctor reported missing fflate and xmldom. A separate workbook_inspect tool call read the XLSX fixture with the OOXML engine. |
| [pi-package-prompts-code-workflows](pi-package-prompts-code-workflows/) | 0.1.8 | Partial | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-prompts-code-workflows) | OMP discovered and expanded 8/9 package commands directly from the packed bundle. Pi discovered all 9. OMP keeps its own `/review`. |
| [pi-package-learnings](pi-package-learnings/) | 0.1.7 | Partial | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-package-learnings) | `index.ts` failed to load. OMP rejects the legacy `@earendil-works/pi-tui` import. Read `skill://learnings`. The link exposed 0/2 package templates. Copying the Markdown files into `.omp/commands/` exposed 2/2. |
| [pi-package-skill-lifecycle](pi-package-skill-lifecycle/) | 0.1.7 | Partial | [Not listed](https://omppackages.com/badge/@firstpick/pi-package-skill-lifecycle.svg) | Registered `/remember`, `/memory-search` and 8 more. 16 added tools, including `remember_note`. `/memory-helper-status` — Memory helper reported its storage directory. A skill_memory_list call returned an empty store. None of the four bundled skills appeared through the parent link. |
| [pi-package-webui](pi-package-webui/) | 0.11.3 | Partial | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-package-webui) | `session-summary.ts` failed to load. OMP rejects the legacy `@earendil-works/pi-tui` import. Registered `/git-workflow-setup`, `/webui-start` and 2 more. 1 added tool, including `subagent_gate`. `/webui-status` — Status reported no Web UI server running. |
| [pi-extension-hyprland-wiki-local](pi-extension-hyprland-wiki-local/) | 0.1.9 | Needs setup | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-hyprland-wiki-local) | Read `skill://hyprland-local`. Registered `/hyprwiki-status`, `/hyprwiki-local-setup` and 1 more. 6 added tools, including `hyprwiki_search`. `/hyprwiki-smoke-test` — Smoke test found no local corpus in the fresh home. |
| [pi-extension-nixos-wiki-local](pi-extension-nixos-wiki-local/) | 0.1.8 | Needs setup | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-nixos-wiki-local) | Read `skill://nixos-local`. Registered `/nixoswiki-status`, `/nixoswiki-local-setup` and 1 more. 6 added tools, including `nixoswiki_search`. `/nixoswiki-smoke-test` — Smoke test found no local corpus in the fresh home. |
| [pi-extension-quickshell-wiki-local](pi-extension-quickshell-wiki-local/) | 0.2.1 | Needs setup | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-quickshell-wiki-local) | Read `skill://quickshell-local`. Registered `/quickshell-wiki-status`, `/quickshell-wiki-local-setup` and 1 more. 6 added tools, including `quickshell_wiki_search`. `/quickshell-wiki-smoke-test` — Smoke test found no local corpus in the fresh home. |
| [pi-extension-raspberrypi-wiki-local](pi-extension-raspberrypi-wiki-local/) | 0.1.8 | Needs setup | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-raspberrypi-wiki-local) | Read `skill://raspberrypi-local`. Registered `/raspberrypi_wiki-status`, `/raspberrypi-wiki-local-setup` and 1 more. 6 added tools, including `raspberrypi_wiki_search`. `/raspberrypi_wiki-smoke-test` — Smoke test found no local corpus in the fresh home. |
| [pi-extension-subagent-minimum-fanout](pi-extension-subagent-minimum-fanout/) | 0.1.6 | Inactive by default | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-subagent-minimum-fanout) | A local model turn completed. The hook requires an active subagent or subagent_gate tool. The OMP control provides task. |

### Extensions, libraries and command checks

| Local package | Version | Status | omp packages catalog | Observed behavior |
|---|---|---|---|---|
| [pi-extension-anthropic-auth-recovery](pi-extension-anthropic-auth-recovery/) | 0.3.1 | Registered | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-anthropic-auth-recovery) | Registered `/anthropic-auth-status`. The status probe yielded no result in its observation window. Auth recovery remains unverified. |
| [pi-extension-aur-review](pi-extension-aur-review/) | 0.1.3 | Registered | [Not listed](https://omppackages.com/badge/@firstpick/pi-extension-aur-review.svg) | Registered `/aur-review`. 1 added tool, including `aur_review_request`. |
| [pi-extension-grill-me](pi-extension-grill-me/) | 0.1.8 | Registered | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-grill-me) | Registered `/grill-me`. 4 added tools, including `grill_record_turn`. The interview also needs questionnaire. Its tool registered in the separate questionnaire package test. |
| [pi-extension-image-generation](pi-extension-image-generation/) | 0.1.0 | Registered | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-image-generation) | Registered `/setup-image-generation`, `/generate-image`. 2 added tools, including `show_image_model_list`. The provider-backed image request was not exercised. |
| [pi-extension-model-research](pi-extension-model-research/) | 0.1.0 | Registered | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-model-research) | Registered `/model-research`. 2 added tools, including `model_research_fetch`. |
| [pi-extension-plan-mode-toggle](pi-extension-plan-mode-toggle/) | 0.2.1 | Registered | [Not listed](https://omppackages.com/badge/@firstpick/pi-extension-plan-mode-toggle.svg) | Registered `/plan-mode`, `/plan-model`. `/plan-model status` — Use /plan-model and pick from selector, or pass provider/model-id. The response was usage guidance. Model switching remains unverified. |
| [pi-extension-release-aur](pi-extension-release-aur/) | 0.1.9 | Registered | [Not listed](https://omppackages.com/badge/@firstpick/pi-extension-release-aur.svg) | Read `skill://release-aur`. Registered `/release-aur-setup`, `/release-aur`. Publishing was outside the probe. |
| [pi-extension-upgrade-extensions](pi-extension-upgrade-extensions/) | 0.1.9 | Registered | [Not listed](https://omppackages.com/badge/@firstpick/pi-extension-upgrade-extensions.svg) | Registered `/extensions-update`. |
| [pi-package-natural-conversation](pi-package-natural-conversation/) | 0.1.5 | Registered | [Not listed](https://omppackages.com/badge/@firstpick/pi-package-natural-conversation.svg) | Registered `/talk`, `/voice` and 1 more. |
| [pi-package-qt-webui](pi-package-qt-webui/) | 0.2.1 | Registered | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-package-qt-webui) | Registered `/qt-webui-start`. The desktop launcher and its client session were not exercised. |
| [pi-package-questionnaire](pi-package-questionnaire/) | 0.1.1 | Registered | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-package-questionnaire) | Read `skill://questionnaire`. 1 added tool, including `questionnaire`. |
| [pi-package-remote-webui](pi-package-remote-webui/) | 0.1.9 | Registered | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-package-remote-webui) | Registered `/remote`. Needs a running Pi Web UI for remote access. |
| [pi-skill-patch-md](pi-skill-patch-md/) | 0.1.6 | Registered | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-skill-patch-md) | Read `skill://patch-md`. 1 added tool, including `patch_apply_with_approval`. Package tests passed. |
| [pi-skill-repo-explorer](pi-skill-repo-explorer/) | 0.2.2 | Registered | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-repo-explorer.svg) | Read `skill://repo-explorer`. 1 added tool, including `repo_explorer_explore`. |
| [pi-utils](pi-utils/) | 0.3.2 | Library | [Not listed](https://omppackages.com/badge/@firstpick/pi-utils.svg) | The extension entry point intentionally does nothing. ArchWiki exercised shared wiki code. The TUI selector import blocked pi-extension-tools. |
| [pi-extension-bang-command-autocomplete](pi-extension-bang-command-autocomplete/) | 0.2.3 | Command tested | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-bang-command-autocomplete) | Registered `/bang-refresh`, `/bang-status`. `/bang-status` — Reported 43 commands with history disabled. Interactive completion remains unverified. |
| [pi-extension-codex-fast-mode](pi-extension-codex-fast-mode/) | 0.1.2 | Command tested | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-codex-fast-mode) | Registered `/fast-mode`. `/fast-mode status` — Fast mode: off. It only requests priority service for openai-codex/openai-codex-responses. |
| [pi-extension-small-modal-reliability](pi-extension-small-modal-reliability/) | 0.1.8 | Command tested | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-small-modal-reliability) | Read all 6 discovered skills. Registered `/reliability`. 10 added tools, including `reliability_status`. `/reliability status` — The harness was disabled. The `reliability_status` tool also returned the disabled harness state. |
| [pi-extension-todo-progress](pi-extension-todo-progress/) | 0.3.4 | Command tested | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-todo-progress) | Registered `/goal`, `/goal-status` and 3 more. 3 added tools, including `todo_update`. `/todo-progress-status` — todo-progress loaded · visible no · items 0 · goal no |
| [pi-extension-workflows](pi-extension-workflows/) | 0.2.0 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-extension-workflows.svg) | Registered `/workflow`, `/workflow-setup` and 2 more. 2 added tools, including `workflow_run`. `/workflows` — No workflow runs have been recorded in this session. The workflow_status tool also returned the expected empty session. |
| [pi-package-prompts-agent-memory](pi-package-prompts-agent-memory/) | 0.1.5 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-prompts-agent-memory.svg) | OMP discovered and expanded 6/6 package commands directly from the packed bundle. Pi discovered all 6. |
| [pi-package-prompts-git-pr](pi-package-prompts-git-pr/) | 0.1.8 | Command tested | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-prompts-git-pr) | OMP discovered and expanded 7/7 package commands directly from the packed bundle. Pi discovered all 7. |
| [pi-package-prompts-release-docs](pi-package-prompts-release-docs/) | 0.1.6 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-prompts-release-docs.svg) | OMP discovered and expanded 7/7 package commands directly from the packed bundle. Pi discovered all 7. |
| [pi-package-writer](pi-package-writer/) | 0.1.0 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-package-writer.svg) | Read all 18 discovered skills. Registered `/writer`. `/writer list` — No writing projects yet. |
| [pi-extension-archwiki-local](pi-extension-archwiki-local/) | 0.1.9 | Workflow tested | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-extension-archwiki-local) | Read `skill://arch-linux-local`. Registered `/archwiki-status`, `/archwiki-local-setup` and 1 more. 6 added tools, including `archwiki_search`. `/archwiki-smoke-test` — Passed all nine corpus, search, section, extract and read checks on 2,496 pages. |
| [pi-extension-wiki-tools](pi-extension-wiki-tools/) | 0.1.6 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-extension-wiki-tools.svg) | Read `skill://wiki-tools`. Registered `/wiki-templates`, `/wiki-create` and 2 more. 4 added tools, including `list_wiki_templates`. The list_wiki_templates tool returned the template roots and inventory in a model tool round trip. |

### Skills with verified content delivery

| Local package | Version | Status | omp packages catalog | Observed behavior |
|---|---|---|---|---|
| [pi-skill-acceptance-tester](pi-skill-acceptance-tester/) | 0.1.5 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-acceptance-tester.svg) | Read `skill://acceptance-tester`. |
| [pi-skill-architecture-review](pi-skill-architecture-review/) | 0.1.5 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-architecture-review.svg) | Read `skill://architecture-review`. |
| [pi-skill-backup-manager](pi-skill-backup-manager/) | 0.1.5 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-backup-manager.svg) | Read `skill://backup-manager`. |
| [pi-skill-bug-reporter](pi-skill-bug-reporter/) | 0.1.5 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-bug-reporter.svg) | Read `skill://bug-reporter`. |
| [pi-skill-code-quality](pi-skill-code-quality/) | 0.1.8 | Skill verified | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-skill-code-quality) | Read `skill://code-quality`. Package tests passed. |
| [pi-skill-code-security](pi-skill-code-security/) | 0.1.5 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-code-security.svg) | Read `skill://code-security`. |
| [pi-skill-competitor-analysis](pi-skill-competitor-analysis/) | 0.1.5 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-competitor-analysis.svg) | Read `skill://competitor-analysis`. |
| [pi-skill-deep-research](pi-skill-deep-research/) | 0.1.9 | Skill verified | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-skill-deep-research) | Read `skill://deep-research`. |
| [pi-skill-deployment-automation](pi-skill-deployment-automation/) | 0.1.5 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-deployment-automation.svg) | Read `skill://deployment-automation`. |
| [pi-skill-design-patterns](pi-skill-design-patterns/) | 0.1.5 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-design-patterns.svg) | Read `skill://design-patterns`. |
| [pi-skill-desktop-visual-design](pi-skill-desktop-visual-design/) | 0.1.1 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-desktop-visual-design.svg) | Read `skill://desktop-visual-design`. Package tests passed. |
| [pi-skill-dolt-database-version-control](pi-skill-dolt-database-version-control/) | 0.1.4 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-dolt-database-version-control.svg) | Read `skill://dolt-database-version-control`. Package tests passed. |
| [pi-skill-explainer-video](pi-skill-explainer-video/) | 0.1.0 | Skill verified | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-skill-explainer-video) | Read `skill://explainer-video`. Package tests passed. The 66-test run used a snapshot containing local edits. |
| [pi-skill-feature-development-workflow](pi-skill-feature-development-workflow/) | 0.1.3 | Skill verified | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-skill-feature-development-workflow) | Read `skill://feature-development-workflow`. Package tests passed. |
| [pi-skill-frontend-design](pi-skill-frontend-design/) | 0.1.1 | Skill verified | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-skill-frontend-design) | Read `skill://frontend-design`. Package tests passed. |
| [pi-skill-html-report](pi-skill-html-report/) | 0.1.3 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-html-report.svg) | Read `skill://html-report`. Package tests passed. |
| [pi-skill-lab-qc-presentation-theme](pi-skill-lab-qc-presentation-theme/) | 0.1.9 | Skill verified | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-skill-lab-qc-presentation-theme) | Read `skill://lab-qc-presentation-theme`. Package tests passed. |
| [pi-skill-network-diagnostics](pi-skill-network-diagnostics/) | 0.1.5 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-network-diagnostics.svg) | Read `skill://network-diagnostics`. |
| [pi-skill-paper-summarizer](pi-skill-paper-summarizer/) | 0.1.5 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-paper-summarizer.svg) | Read `skill://paper-summarizer`. |
| [pi-skill-performance-optimizer](pi-skill-performance-optimizer/) | 0.1.5 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-performance-optimizer.svg) | Read `skill://performance-optimizer`. |
| [pi-skill-pr-writing](pi-skill-pr-writing/) | 0.1.0 | Skill verified | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-skill-pr-writing) | Read `skill://pr-writing`. |
| [pi-skill-project-readme](pi-skill-project-readme/) | 0.1.2 | Skill verified | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-skill-project-readme) | Read `skill://project-readme`. Package tests passed. |
| [pi-skill-refactoring-advisor](pi-skill-refactoring-advisor/) | 0.1.5 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-refactoring-advisor.svg) | Read `skill://refactoring-advisor`. |
| [pi-skill-requirements-engineering](pi-skill-requirements-engineering/) | 0.1.1 | Skill verified | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-skill-requirements-engineering) | Read `skill://requirements-engineering`. Package tests passed. |
| [pi-skill-research-orchestration](pi-skill-research-orchestration/) | 0.1.8 | Skill verified | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-skill-research-orchestration) | Read `skill://research-orchestration`. |
| [pi-skill-rust-rewrite](pi-skill-rust-rewrite/) | 0.2.0 | Skill verified | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-skill-rust-rewrite) | Read `skill://rewrite-in-rust`. Package tests passed. |
| [pi-skill-sailfishos](pi-skill-sailfishos/) | 0.1.0 | Skill verified | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-skill-sailfishos) | Read `skill://sailfishos`. Package tests passed. |
| [pi-skill-server-audit](pi-skill-server-audit/) | 0.1.5 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-server-audit.svg) | Read `skill://server-audit`. |
| [pi-skill-shoo-auth](pi-skill-shoo-auth/) | 0.1.4 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-shoo-auth.svg) | Read `skill://shoo-auth`. Package tests passed. |
| [pi-skill-spec-vs-impl-checker](pi-skill-spec-vs-impl-checker/) | 0.1.5 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-spec-vs-impl-checker.svg) | Read `skill://spec-vs-impl-checker`. |
| [pi-skill-stop-slop](pi-skill-stop-slop/) | 0.1.0 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-stop-slop.svg) | Read `skill://stop-slop`. Package tests passed. |
| [pi-skill-subagent-governance](pi-skill-subagent-governance/) | 0.1.4 | Skill verified | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-skill-subagent-governance) | Read `skill://subagent-governance`. Package tests passed. |
| [pi-skill-tauri-django-react](pi-skill-tauri-django-react/) | 0.2.3 | Skill verified | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-skill-tauri-django-react) | Read `skill://tauri-django-react`. |
| [pi-skill-tech-debt-tracker](pi-skill-tech-debt-tracker/) | 0.1.5 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-tech-debt-tracker.svg) | Read `skill://tech-debt-tracker`. |
| [pi-skill-tech-deep-dive](pi-skill-tech-deep-dive/) | 0.1.5 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-tech-deep-dive.svg) | Read `skill://tech-deep-dive`. |
| [pi-skill-test-plan-generator](pi-skill-test-plan-generator/) | 0.1.5 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-test-plan-generator.svg) | Read `skill://test-plan-generator`. |
| [pi-skill-unslop](pi-skill-unslop/) | 0.1.2 | Works on OMP | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-unslop.svg) | Read `skill://unslop`. |
| [pi-skill-vulnerability-scanner](pi-skill-vulnerability-scanner/) | 0.1.5 | Skill verified | [Untested on omp](https://omppackages.com/packages/@firstpick/pi-skill-vulnerability-scanner) | Read `skill://vulnerability-scanner`. |

### Vendored packages

These five rows describe direct links to the child directories. The parent bundle has its own result above.

| Local package | Version | Status | omp packages catalog | Observed behavior |
|---|---|---|---|---|
| [pi-extension-memory-helper](pi-package-skill-lifecycle/vendor/pi-extension-memory-helper/) | 0.1.9 | Registered | [Not listed](https://omppackages.com/badge/@firstpick/pi-extension-memory-helper.svg) | Registered `/remember`, `/memory-search` and 5 more. 6 added tools, including `remember_note`. |
| [pi-skill-skill-bank-manager](pi-package-skill-lifecycle/vendor/pi-skill-skill-bank-manager/) | 0.1.0 | Registered | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-skill-bank-manager.svg) | Read `skill://skill-bank-manager`. Registered `/skillbank-audit`, `/skillbank-overlap` and 1 more. 4 added tools, including `skillbank_audit`. |
| [pi-skill-skill-creator](pi-package-skill-lifecycle/vendor/pi-skill-skill-creator/) | 0.1.0 | Registered | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-skill-creator.svg) | Read `skill://skill-creator`. 3 added tools, including `skill_create_draft`. |
| [pi-skill-skill-evaluator](pi-package-skill-lifecycle/vendor/pi-skill-skill-evaluator/) | 0.1.0 | Registered | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-skill-evaluator.svg) | Read `skill://skill-evaluator`. 2 added tools, including `skill_eval_run`. |
| [pi-skill-skill-refinement-loop](pi-package-skill-lifecycle/vendor/pi-skill-skill-refinement-loop/) | 0.1.0 | Registered | [Not listed](https://omppackages.com/badge/@firstpick/pi-skill-skill-refinement-loop.svg) | Read `skill://skill-refinement-loop`. 1 added tool, including `skill_refinement_plan`. |

### Other manifests

These components have no OMP extension or skill contract. Their product-specific services, test applications and runtime patches were outside the compatibility runs.

| Manifest | omp packages catalog | Purpose |
|---|---|---|
| [package.json](package.json) | N/A | Private repository root |
| [patches/pi-anthropic-provider-dist-compat/package.json](patches/pi-anthropic-provider-dist-compat/package.json) | N/A | Runtime patch for its named host |
| [patches/pi-coding-agent-session-scoped-model-effort/package.json](patches/pi-coding-agent-session-scoped-model-effort/package.json) | N/A | Runtime patch for its named host |
| [patches/t3-pi-native-todo/package.json](patches/t3-pi-native-todo/package.json) | N/A | Runtime patch for its named host |
| [services/issue-bot-gateway/package.json](services/issue-bot-gateway/package.json) | N/A | Standalone gateway service |
| [pi-extension-gui-testing/testapps/electron/package.json](pi-extension-gui-testing/testapps/electron/package.json) | N/A | Electron GUI test app |
| [pi-skill-repo-explorer/skills/repo-explorer/tests/fixtures/bash-usage-corpus/repo/package.json](pi-skill-repo-explorer/skills/repo-explorer/tests/fixtures/bash-usage-corpus/repo/package.json) | N/A | Synthetic repository fixture |

### How the checks ran

Each local checkout was linked with `omp plugin link` in its own temporary home. A clean RPC control established the built-in commands and tools. The probes checked startup errors, `get_state`, `available_commands_update`, registered tool names, and command notifications. A linked manifest alone earned no readiness credit.

For skills, `omp read skill://NAME` checked URI resolution. For each standalone skill a scripted loopback provider asked the real OMP read tool for that URI and received its contents on the next request. This checks delivery. It does not measure whether a model follows the instructions or produces good work. All 16 top-level skill packages with an npm test script also passed their package suites.

For the four updated prompt packages, the tests extracted fresh npm archives and loaded them together in Pi 1.6.0 and OMP 19.2.1. A scripted local provider captured each of the 28 available OMP commands after expansion. These checks covered prompt delivery and caller arguments. They did not execute the tasks described by the templates.

A separate loopback tool call exercised ArchWiki, wiki template discovery, workflow status, reliability status, skill memory listing and workbook inspection. Only the specified commands and paths were exercised. Authenticated provider calls, interactive TUI behavior, publishing, live Web UI sessions, interactions between extensions installed together, and npm registry installs remain unverified.

The theme check ran all package JSON files through the validator from the matching upstream tag. [OMP 19.2.1 theme validator](https://github.com/can1357/oh-my-pi/blob/v19.2.1/packages/tui/src/theme/schema.ts)

To repeat a package discovery check, run this from the repository root. Replace the package and skill names as needed.

```bash
pkg="$PWD/pi-skill-architecture-review"
scratch=$(mktemp -d)
mkdir -p "$scratch/work" "$scratch/home"
(
  cd "$scratch/work" || exit 1
  isolated_omp() { env -i HOME="$scratch/home" PATH="$PATH" omp "$@"; }
  isolated_omp plugin link "$pkg"
  printf '%s\n' '{"type":"get_state"}' | isolated_omp --offline --no-session --mode rpc --no-ui
  isolated_omp read skill://architecture-review
)
```

## Return to all-100 readiness

The readiness branch now contains the exact published Utils 0.3.3, Questionnaire 0.1.2 and Patch MD 0.1.8 trees from release `71d2b1e0`, plus its corrected native utility verifier and contributor guide. Fresh seven-suite Utils, 35-test Questionnaire and 25-test Patch MD checks pass on this checkout; the actual private Pi/OMP utility verifier also passes. Canonical provenance preserves the original capture source, screenshots, failed attempts and artifact hashes, while binding the current source and registry archive to the completed release reviews. No screenshot or acceptance count is increased. All 39 modified user files and the untracked reference remain unchanged. WebUI release work remains isolated; its publication and the later Qt/Remote lock updates are still pending.

## WebUI candidate completed; work stopped, 29 November 2026

The isolated WebUI 0.11.6 worker finished at `77dce89ff1d5f6834a61bd710e70c9a5a29d1921`, package tree `33e7eeba3c709465a44f54a834b60a83073d197a`. Final source and archive suites each passed 266/266 with registry-backed Utils 0.3.3. All 16 native Pi/OMP case records passed. The parent inspected the package-only commit and independently compared all 594 archive members with Git bytes and modes.

An earlier archive suite remains failed at 265/266 with no established cause. The archive native matrix’s outer wrapper exited 143 without its final summary despite eight passing inner records. Both gaps remain visible. These observations do not approve the new startup API or close Remote A3.

The candidate remains in its isolated worker checkout, unintegrated, independently unreviewed and unpublished. The user requested documentation updates followed by a stop, so no further reviews, PR, merge, publication or package work started. Readiness remains 75 clean accepted packages and 25 open declarations. Qt and Remote still require the unpublished WebUI release; consumer ranges and locks remain unchanged. All 39 modified user files and the untracked reference retain their bytes. A new user instruction is required to resume.

[Detailed checkpoint](reports/omp-readiness/waves/provider-release-71d2b1e0/webui-stop-checkpoint/report.md).

## Integrated Workflows candidate, 30 November 2026

Workflows 0.2.1 is integrated on `feat/omp-package-readiness` at `00d88b5a`, package tree `d2a78e067da221075e04c37250d32fcfb0663517`, for the original Sol/Astra reviews. Missing-source edits and incomplete usage fail closed. A parent native check exposed a detached external child surviving the task-only kill; the correction passes fail-before/after verification and final stock OMP checks from Node and OMP/Bun. Source and archive product bytes pass all 27 test files on Node 22.19 and 26; the canonical source suite also passes. The completion worker's 99/96 native-start overrun stays a failed process gate, and its Pi matrix remains partial. Host-owned deleted-session pointers and empty locks are disclosed. The [parent lock](dev/omp/readiness/omp-workflows-acp-port-parent-lock.json) binds the scoped evidence and remaining limits. Workflows remains open; counts stay 84 accepted locally, eleven exclusions and five open packages. No publication or main merge is authorized by this integration.

## Workflows round-one corrections, 30 November 2026

Both original reviews found introduced defects. Parent reproduced and corrected split UTF-8 corruption, escaped-output frame overflow, missing www. grep URL refusal and false literal-@ edit rejection in `2a3a33b5` (tree `0c7801287ec8c28b253330222be355b5e34f1c63`). Original reproducers and all 27 source/archive test files pass on Node 22.19 and 26; all 55 packed/installed files match Git. The [disposition record](dev/omp/readiness/omp-workflows-acp-review-r1-disposition.json) preserves fail-before evidence and external-harness corrections. The worker's 99/96 process-budget failure and partial Pi evidence remain unchanged. Round two and acceptance remain open; inventory counts do not change.

## Workflows final review disposition, 30 November 2026

Both original review slots have completed their two rounds. Astra resolved its two findings. Sol resolved both original reproductions but found a regression in literal/list grep paths. Parent reproduced and corrected SOL-R2-1 in `069ebc71`, package tree `3c4e09964bfe71a49cd7552e9713b4e8b06c3da8`. All13 independent regression cases and all 27 source/archive test files pass on Node 22.19 and 26; all 55 archive and clean-installed files match Git. Sol's final **CHANGES** verdict remains tied to the earlier reviewed tree. The correction has parent verification; no third review ran.

The [parent lock](dev/omp/readiness/omp-workflows-acp-port-parent-lock.json) binds the corrected candidate and retained evidence. Acceptance remains **FAIL / No-Go** because the worker's 99/96 native-start gate failed; current-tree native/Pi acceptance and final combined supported-inventory gates also remain incomplete. Counts stay 84 accepted locally, eleven exclusions and five open packages. Workflows remains open, with no publication or main merge.

## Final user scope and Pi regression, 30 November 2026

The user excluded the unfinished Image Generation, Small Model Reliability and Workflows adaptations from this OMP release. These are explicit scope exclusions, separate from the eleven host-capability exclusions. Their cancelled/rejected runs, failed budgets and review findings stay retained. All three remain available to Pi and included in its final regression inventory. The [scope record](dev/omp/readiness/omp-user-scope-exclusions.json) binds their current trees and unchanged runtime bytes.

Counts are 84 accepted locally, eleven stock-host exclusions, three user-scope exclusions and two open acceptances. The supported OMP target is 86 declarations; Pi regression covers all 100. Skill Creator's missing Sol R2 slot is explicitly authorized for one fresh completion. Lifecycle's own reviews passed; its acceptance still depends on the Creator result and current vendor binding.

The [archived final plan](plans/archive/omp-final-readiness-and-pi-regression-2026-11-30.md) requires successful source/archive Pi regression and supported OMP integration on the final trees, with introduced regressions fixed before merging. The earlier incomplete registration diagnostic remains historical. The user authorized pushing all finished work; no main merge or publication occurs before the applicable gates pass.

## Final Creator and Lifecycle local acceptance, 30 November 2026

The explicitly renewed Sol R2 review passes on unchanged Creator 0.1.4 and Lifecycle 0.1.10 trees. Parent audited both current archives, all 124 packed files and modes, the 15 generated Creator resources and the exact approved policy-link substitution. Source and archive each pass 25 tests; the reviewer used two fresh stock OMP sessions with 27 requests, ten refusals, three complete generator-output oracles and zero owned survivors. The original four findings and later parent corrections are resolved. Earlier failed review attempts and Astra's original request-changes verdict remain preserved. No third review round or additional enclosing review ran.

The [acceptance lock](dev/omp/readiness/omp-creator-final-acceptance-lock.json) records the review evidence, parent-verifier corrections and scoped limits. Creator and Lifecycle are accepted for local evidence. Inventory accounting is now 86 accepted locally, eleven stock-host exclusions and three user-scope exclusions, with no remaining package-local open gate. The final user-requested all-package Pi regression and supported OMP integration are still running. These results must pass on the final trees before push/main merge; no publication is claimed.

## Final Pi regression and supported OMP integration, 30 November 2026

Parent accepted the scoped final integration on the unchanged package trees. All 100 declarations are accounted for: 86 supported OMP declarations, eleven stock-host exclusions and three explicit user-scope exclusions. Pi loads all 95 installation units; OMP loads its 81 supported units. The five Lifecycle vendors load only inside the bundle.

Stock Pi 1.6.0 passes ordinary prompts, all five exact prompt aliases and arguments, unchanged extension command ownership, real read/edit/write results, stored-session round trips, cancellation and cleanup in source and archive forms. Stock OMP 19.2.1 passes successful delivery with governance enabled and disabled, all 55 expected skills and all 16 themes. Configured wiki corpora are required; their missing-corpus refusal remains unchanged. No introduced Pi regression was demonstrated.

The [final integration lock](dev/omp/readiness/omp-final-integration-lock.json) binds all 100 current trees, 95 archives and 2,209 packed files to the independently audited evidence. The worker's selected audit remains 120/122: two later synthetic reload-script failures are preserved. Correctly paired earlier observations on the same trees prove exact post-reload replies and stored-message preservation in all three Pi forms; no extra native run was needed. Pi's nested Pi AI 1.6.0 and TypeBox 1.3.27 copies match the stock libraries byte for byte, and Pi AI 1.7.0 did not load. The duplicate location's original importer remains unknown; no behavior mismatch or required single-instance contract was demonstrated.

Baseline-matched suite failures, developer-layout requirements and headless display timeouts remain documented. This is a Linux synthetic-provider regression result, not an all-tests-green or other-platform claim. Install scripts were disabled. All runs stayed within their bounds and left no owned processes. Package-local and scoped integration gates are complete; current remote PR checks and applicable review dispositions still gate the main merge. No publication is claimed.

The required repository-wide publishing check completed with its unchanged GUI Testing scaffold failure (`skills` directory missing). That package has the same tree as `origin/main` and is outside the 100 declared inventory. The check is retained as failed; it does not establish an all-repository-green result. The final integration lock pins the full output and baseline identity.
