# OMP package readiness

## Outcome and classification

Make every implemented, applicable package in this repository usable with OMP 19.2.1 while preserving Pi support. This is complex work: 96 top-level packages, five vendored packages, shared runtime dependencies, different extension APIs, and screenshot acceptance evidence.

The user requires one implementation subagent per package and Neon plus Sol as reviewers. The parent is the sole integration owner. No new goal is created. Integration branch: `feat/omp-package-readiness`, baseline `54ed2bac`.

## Scope and acceptance

- Inventory every top-level package and the five vendored lifecycle packages. Each applicable package gets its own isolated implementation worker, even if it only needs documentation and verification.
- Exclude private infrastructure, test fixtures and runtime patches for named hosts. `pi-extension-gui-testing` is an unfinished scaffold, to be verified and recorded rather than inventing its unrelated planned feature.
- Preserve existing Pi entry points, commands, safety controls and storage compatibility. Add OMP-specific entry points only when the hosts cannot share implementation. Do not disable advertised functionality merely to pass loading.
- Run real OMP in an isolated home and workspace. Do not change live Pi/OMP configuration, use live sessions, publish packages, dispatch CI or push branches.
- Every applicable package requires one or more PNG screenshots of actual OMP execution under `reports/omp-readiness/screenshots/<package>/`. Preserve raw terminal capture and command/results beside screenshots. A fabricated UI, static success card, registration-only claim or image of source code is insufficient.
- Skills require visible instruction delivery; prompts require expanded text; tools require a meaningful fixture operation; themes require rendered OMP UI; interactive features require their actual interaction. Credential-backed or destructive operations use documented safe fixtures and stop before real external effects. Disclose any unverified live-provider behavior.
- Shared libraries use a real OMP consumer demonstration and focused library tests. All package checks, meaningful Pi regression checks, packaging and first-party minimum dependency checks must pass where applicable.
- README/TECHNICAL/DEVELOPMENT retain their repository-defined audiences. Changed behavior and compatibility are documented in the same package change. Raise first-party dependency minimums and package versions when required; no publishing is authorized.
- Two fresh read-only reviews of each integrated implementation wave: Gemini Neon high on Antigravity and GPT Sol high on Codex. At most two rounds per wave, with round two limited to accepted round-one fixes. The parent verifies every finding and records accepted/rejected/deferred dispositions.
- Final integration checks cover all applicable packages together, duplicate commands, resource discovery and Pi regressions. Completion requires screenshots, review dispositions, current `omp.md`, a self-contained report and archived plan.

## Architecture and dependency order

1. Foundation: `pi-utils` worker establishes the smallest shared host compatibility support and reproducible headless terminal screenshot tooling. Parent checks the tools against real OMP. Independent prompt/skill packages may proceed without waiting for shared runtime changes.
2. Migrate packages in bounded waves, maximum three active children plus parent. Each implementation child owns exactly one package. Different packages use separate tool-created worktrees. Children cannot delegate.
3. Integrate completed package commits in dependency order. Foundation consumers start from the integrated foundation revision. Parent alone updates repository-wide docs, inventory, review ledger and report.
4. Neon and Sol review integrated waves. Resolve confirmed findings, rerun affected checks and retain screenshots matching the final candidate.
5. Run combined resource and regression verification, write the report, and move this plan to `plans/archive/` only after all acceptance gates pass.

## Worker boundaries and handoffs

Workers may change their assigned package, and only expressly assigned shared foundation tooling. They must not edit other packages, root lockfiles, repository-wide documents or the canonical plan. Worker-owned evidence and handoffs live in unique paths. Each handoff records package, task identity, baseline/result commit, exact changed files, commands and exit codes, screenshots, omissions, assumptions, remaining risks and integration guidance.

Foundation exception: the `pi-utils` worker also owns `dev/omp/` for common verification tooling. Its public additions must remain narrowly scoped to current consumers; importing Pi-only modules from an OMP entry point is forbidden.

## Integration and rollback

Inspect each worker's diff and evidence before accepting it. Integrate only task-owned commits on this branch. Resolve shared dependency ranges centrally after the corresponding versions are established. No data migration or live installation is planned. Rollback is reverting task commits, without resetting or overwriting unrelated work. Screenshot artifacts are local and ignored under `reports/`.

## Risks and decisions

- Initial `omp.md` is historical evidence, not proof that the final tree works.
- TUI and event APIs differ; require behavior checks instead of broad import rewriting.
- Web UI packages may depend on Pi RPC behavior. They remain in scope and need explicit OMP adapters where necessary.
- No visible desktop windows may be opened. Capture real PTY output and render with a terminal emulator headlessly, or use an existing headless capture mechanism. Do not mislabel rendered log summaries as live terminal screenshots.
- Claude usage was reported at its limit earlier in the thread. Follow the authorized Opus provider fallback on an actual provider limit; preserve the failed attempt and replacement identities.

## Progress and evidence

- 2026-11-27: baseline clean on `main`; installed OMP 19.2.1. 96 top-level packages inventoried. Implementation and review provider models discovered. Existing `omp.md` lists five vendored packages.
- Inventory total: 101 package directories, 100 applicable. The excluded scaffold has no implemented entry point; other host-specific patches and private fixtures are outside this package inventory.
- First wave launched in separate tool-created worktrees: `pi-utils` plus `dev/omp/` foundation, `pi-package-themes-bundle`, and `pi-package-prompts-agent-memory`. Exact task identities are in the JSON ledger. No package implementation is accepted yet.
- Claude Opus task `omp-utils-implementation-v1` ended immediately with the weekly usage limit resetting November 29. Same Opus slot restarted on Antigravity as `omp-utils-implementation-antigravity-v1`. No reviewer substitution occurred.
- Memory prompt docs inspected and provisionally integrated at `bde58ec3`; final version 0.1.6 passes Markdown diff and package dry-run checks. Worker omitted command expansion, arguments, Pi regression and screenshots, so readiness remains unverified. Parent will run those checks with the common harness before acceptance.
- `pi-extension-conditional-system-prompts` was launched on Antigravity Opus and ended on third-party quota. Claude is also quota-blocked. User clarification is pending on allowing Sol implementation workers; no unauthorized implementation-model substitution has been made. Mechanical portable-skill work continues on Terra, starting with `pi-skill-acceptance-tester`.
- npm registry checked: published utility 0.3.2, Web UI 0.11.3, questionnaire 0.1.1, patch-md 0.1.6. Published pi-utils 0.3.2 archive inspected: all 28 exported targets exist. The first inspection probe expected array-shaped npm JSON and failed; corrected probe accepts the observed object shape and passed. No repository defect was inferred from the probe error.
- Both remaining Antigravity Opus attempts (`pi-utils` foundation and themes) also ended on third-party quota. Their slots remain blocked awaiting the pending user-approved implementation model or quota reset. No work from those failed attempts has been accepted.
- User approved GPT Sol at high effort for implementation workers that need judgment, retaining Neon and Sol reviews. This replaces the blocked Opus implementation default for this task. The terminal failed attempts will not be retried on quota-blocked providers. Foundation resumes first on Sol; mechanical work may continue on Terra.
- Before resuming the quota-failed writer slots, the parent inspected the failed utility, theme and conditional-prompt worktrees: each clean at its pre-worker baseline with no implementation commit. The user's explicit Sol implementation approval authorizes one additional bounded attempt per failed package slot, including utility attempt three after its two provider quota failures. `omp-utils-implementation-sol-v1` and `omp-themes-implementation-sol-v1` are running; conditional-prompts will resume as capacity opens.
- Portable wave 1 integrated four distinct package workers: acceptance-tester, architecture-review, backup-manager and bug-reporter. Parent captured actual OMP PTY output with two inspected PNGs per package, reran all four linked together in one isolated OMP home, and verified all four through real Pi RPC `get_commands`. Skill instructions are unchanged from baseline. Evidence includes exact package Git trees and instruction SHA-256 hashes.
- OMP 19.2.1 `plugin link --scope project` created a user package symlink and no project configuration. Parent corrected the affected scope instructions and standardized `omp plugin link` at `d0e2ef0d`, then repeated captures. This is recorded in `reports/omp-readiness/findings/omp-local-link-scope.md`; upstream behavior is not changed here.
- Screenshot proof tooling was exercised directly by the integration owner without modifying packages. Source/provenance is saved under ignored `reports/omp-readiness/tooling/`; pinned xterm.js 6.0.0 renders actual preserved PTY bytes through headless Chromium. No generated UI or model/provider credentials are involved.
- Code-security worker integrated at `2b816692`, awaiting parent capture and a later wave review. Competitor-analysis worker launched on Terra under the mechanical contract.
- Portable wave 1: Sol returned no findings. Neon returned two low-severity documentation findings, both independently confirmed and accepted. Parent added the bug-reporter command reference and backup-manager fresh-session step, and corrected acceptance-tester's pack command to name its package. Commit `1be800bb`; corrected pack invocation passed from an empty workspace and affected screenshots were recaptured. No blocking findings remain in this wave.
- Portable wave 2 integrated seven workers: code-security, code-quality, competitor-analysis, deep-research, design-patterns, deployment-automation and desktop-visual-design. All have two real terminal PNGs. Parent's combined runner verified complete OMP instruction bodies, unchanged instruction source, actual Pi RPC skill discovery, and final-version packaging for all seven. Exact commands and isolated home paths are recorded under `reports/omp-readiness/waves/portable-2/`. Existing package suites ran in worker worktrees and passed where present.
- Desktop-visual-design's worker accidentally committed its ignored handoff. Parent removed only that handoff from the Git index at `539c52f4`, preserved the local artifact, and confirmed it is ignored. No user file was deleted. Package implementation remains integrated.
- Dolt worker integrated at `92b96ed3` with five passing package tests and delivery checks; parent screenshot is pending. Explainer-video worker is running. The first-party utility and extension-design slots remain blocked on the previously reported Opus quota/model decision, not on these portable-skill checks.
- Dolt now has two captured terminal PNGs matching its final package tree. Explainer-video worker integrated at `5c1b36ba`, with 80 passing tests, no failures/skips, example validation and delivery checks; parent captured two matching PNGs. Thirteen package directories now contain real OMP screenshots. These two packages await their wave review and combined checks.
- Portable wave 2 Sol review returned no findings and verified all seven packages, complete instruction delivery, Pi discovery, packaging and all 14 PNGs. Neon review remains running. The Sol model approval has removed the implementation model blocker; the remaining package slots are scheduled rather than abandoned.
- The conditional-system-prompts implementation slot resumed on user-approved Sol high. All three active implementation slots now use Sol. The utility worker independently confirmed OMP reserves `/tools`; the tools package must choose a reachable OMP command while preserving Pi behavior.
- Parent completed all six memory-prompt expansions in real OMP and Pi using a scripted loopback provider. Twelve complete-body assertions passed with multiword arguments preserved. The initial probe disabled extension discovery and therefore suppressed OMP package prompts; removing that harness flag resolved the probe. Real OMP PTY screenshots show the provider echoing the expanded text. No memory tools ran, and model compliance is not claimed. Fourteen packages now have inspected screenshot pairs. Memory prompts, Dolt and explainer-video await their next review wave; combined Dolt/explainer delivery, Pi discovery and packaging passed under `reports/omp-readiness/waves/portable-3/`.
- Themes worker integrated at `f5e2047f`, preparing version 0.1.8. All sixteen original Pi palettes remain unchanged; sixteen OMP palettes and an explicit safe installer are added because OMP 19.2.1 does not discover plugin themes. Parent reran the five-test suite, checked all 43 source hashes against evidence and visually inspected light, Matrix and settings captures. Seventeen real OMP terminal PNGs are retained. Fifteen packages now have screenshots; themes await Neon/Sol round-one review.
- Wave-two Neon round-two fix verification is running under `omp-portable-wave2-neon-review-r2`. Sol round two is queued for the next available child slot.
- Conditional-system-prompts worker integrated at `9cc35646`, version0.1.4. Parent inspected source/evidence, reran all11 tests, and matched source/package-tree hashes to its two actual OMP PTY screenshots. The compatibility route preserves Pi subagent guidance and Windows appendices, adds OMP task guidance based on the actually loaded governance skill, and emits stop-delegation instructions when unavailable. This is instruction delivery, not a tool-call enforcement barrier or model compliance claim. Sixteen package directories now have inspected screenshots. Parent real OMP rerun uses `reports/omp-readiness/waves/conditional-parent/`; Neon/Sol round-one review remains pending.
- Both Neon and Sol wave-two round-two checks are running, limited to the accepted scanner and contributor-doc fixes.
- Canonical machine-readable status: `plans/planned/omp-package-readiness.json`.
- Final report: `reports/omp-readiness/index.html`.

## Review ledger

Portable wave 1 round 1 completed against `d0e2ef0d`: Neon high on Antigravity (`omp-portable-wave1-neon-review-r1`) and Sol high on Codex (`omp-portable-wave1-sol-review-r1`). Sol found no defects. Neon's criteria-8 command-reference gap and criteria-10 packaging-cwd gap were accepted, fixed at `1be800bb` and revalidated by the parent. Existing archive omissions and unrelated skill weaknesses were recorded as preexisting, not new findings. Delivery is verified; model compliance is not claimed.

Portable wave 2 round 1 completed against `539c52f4`. Sol found no defects. Neon identified a scanner entrypoint defect through the OMP package symlink and a missing desktop contributor command. Parent independently reproduced the scanner exit-zero/no-output defect, confirmed the new child-process regression fails before the fix, and fixed both findings at `4d813c03`. The scanner suite passes 82 tests with eight Windows-only skips; desktop tests pass all five. Real OMP-linked snapshot output and invalid-argument exit 2 pass. Final combined OMP delivery, Pi discovery, packaging and updated screenshots are under `reports/omp-readiness/waves/portable-2-final/` and the package screenshot directories. Fresh round-two reviews are queued and limited to these fixes and their regressions.
