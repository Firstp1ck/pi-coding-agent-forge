# OMP compatibility and readiness

## Current readiness, 30 November 2026

All 100 declarations are accounted for: **86 supported packages, eleven stock-host exclusions and three user-scope exclusions**. Creator and Lifecycle have completed their remaining acceptance gates. The final source/archive integration passes for the recorded Linux scope on stock OMP 19.2.1 and Pi 1.6.0; no introduced Pi regression was demonstrated. Pi includes all 95 installation units, and OMP includes its 81 supported units. The five Lifecycle vendors load once inside their bundle.

The [final integration record](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/6408867f/dev/omp/readiness/omp-final-integration-lock.json) binds the current trees and archives and records the retained fixture failures, baseline suite limits and same-version module-location observation. PR [45](https://github.com/Firstp1ck/pi-coding-agent-forge/pull/45) merged the verified readiness branch into `main` at `bbe9c71d`. The [completion record](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/6408867f/dev/omp/readiness/omp-readiness-completion.json) preserves the final accounting and archived-plan identities. This is not a package-publication claim.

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
