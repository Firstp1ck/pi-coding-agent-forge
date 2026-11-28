# OMP utility verification

## Readiness checkpoint, 28 November 2026

The all-100 goal is active. All 100 applicable packages have explicit current declarations: 65 have clean accepted local evidence, five previously accepted skill packages need revalidation after concurrent user edits, and 30 remain at implementation, review or host-prerequisite gates. The ledger preserves 70 accepted historical package versions. The strict audit validates 79 evidence sets and 547 current screenshots, but exits 1 on the five edited skills. User edits remain untouched; older snapshots remain historical. No release readiness is claimed.

Todo Progress 0.3.7 also corrects the whitespace-preservation defect left in P005 after bounded Sol R2. Parent verification passes 95 tests per form, two fail-before regressions and four fresh source/archive OMP/Pi flows; the original changes-requested review is preserved without R3. Plan Executor 0.2.5 fixes stale continuation after an overlapping user turn; its two regressions fail before, 19 tests per form pass after, and actual OMP/Pi checks pass. Plan Executor’s bounded Sol fix review passed. Todo’s required Neon review remains incomplete. Manual Git Review 0.1.5 passed bounded Sol fix verification; its required Neon slot remains incomplete. Other missing Neon slots stay incomplete at quota, with no Pi route or immediate retry. Stock-host blockers, five edited skills, unpublished utility 0.3.3, full integration and fresh registry installs remain open. The [interim declarations](../../reports/omp-readiness/waves/current-remote-webui-560215c2/readiness-declarations.md) list every package's current status.

Tech News0.2.3 is integrated with native source labels, expansion and cancellable setup. Parent57tests per form,9archive-member comparisons and two fresh packaged Pi/OMP flows pass. Its original Sol review passed; parent checked six fresh reviewer host records, both test outputs and exact note/serialization evidence. Neon remains pending at quota. Feed/auth/security/save policy stays unchanged, including the documented baseline security-fallback defect and six Pi type errors.

Release AUR 0.1.11 at `4991dafa` (tree `551566b9097dff15e8caaad70ab99169ef32605a`) has completed both bounded R2 reviews and is accepted for the recorded Linux fixture scope. Parent verified30tests per source/archive,15archive members, protected bytes and raw independent shutdown/cancellation/reopen records. The original parent timeout remains failed: a retained stock-host log shows5466ms UI-loop blocking at unchanged status rendering after aborted-plan was saved. The other parent retry failed reopening before Ctrl+C and remains a deferred fixture-dispatch timing limitation; six fresh Neon trials and the Sol complete replay pass. No third review round was added. Acceptance and raw evidence disposition are at `waves/release-aur-r2-acceptance/acceptance.json`. Full native compiler dependencies, four baseline shell warnings, unpublished utils0.3.3/registry installation, real release/authentication and non-Linux limits remain open.

See the [current contract](../../plans/planned/omp-current-contract.md) and [package ledger](../../plans/planned/omp-package-readiness.json) for current work, remaining host blockers, review gaps and candidate integration status.

## Utility checks

These contributor tools verify local shared utilities without installing them into live Pi or OMP state. They require Python 3, Node.js, npm, OMP 19.2.1, an existing Pi dependency tree, and the host build launcher. Scratch files use the launcher's NVMe-backed `TMPDIR`. No provider credentials are copied.

Run from the repository root:

```bash
t3-build python dev/omp/verify-utils.py \
  --pi-node-modules /path/to/existing/node_modules \
  --out reports/omp-readiness/screenshots/pi-utils/checks

t3-build python dev/omp/capture-utils.py \
  --out reports/omp-readiness/screenshots/pi-utils
```

The first command runs Pi regression tests and actual OMP bundled-widget behavior tests in temporary dependency graphs. It also records the original consumer load error and checks package contents. The second command captures an interactive copy of `pi-extension-tools`, with its shared-command import changed to the OMP entry and its command renamed `/fixture-tools`. OMP owns built-in `/tools`, so the original name would show the host's tool inspector. The actual consumer implementation saves the selection; a separate observer verifies active tools and branch data. OMP retains its ambient `report_issue` tool in addition to the configured `read` selection. All changes stay in the temporary graph.

Each captured frame contains cumulative, unmodified PTY output at a recorded interaction point. Render the frames with the same xterm.js 6.0.0 method used by the readiness screenshots:

```bash
t3-build node dev/omp/render-terminal.mjs \
  reports/omp-readiness/screenshots/pi-utils \
  /path/to/extracted/xterm-package \
  /path/to/existing/playwright
```

The renderer checks xterm's package version and uses headless `/usr/bin/chromium`. An optional fourth argument selects another Chromium executable. It writes PNGs, extracted terminal text, renderer arguments and artifact hashes beside the raw captures. No terminal rows are synthesized. The required xterm archive is `@xterm/xterm@6.0.0`; neither script installs permanent dependencies or modifies shared `node_modules`.

Verification logs include commands, exit codes and isolated paths. Failed runs retain their terminal bytes and error information. Scripts enforce time limits and stop the OMP process group on failure. Temporary graphs remain available for inspection; they can be removed after the parent accepts the evidence. No publishing, CI dispatch or live configuration changes are performed.

## Full inventory audit

`audit-evidence.py` compares the tracked package directories with the readiness inventory, then checks current clean package trees, manifest versions, recorded source/artifact hashes and PNG signatures. It reports missing package evidence and incomplete review status explicitly.

```bash
t3-build python dev/omp/audit-evidence.py
t3-build python dev/omp/audit-evidence.py --require-complete
```

The ordinary command accepts a valid partial inventory. The completion gate exits 2 while any applicable package lacks evidence or completed review, and exits 1 for invalid artifacts or source mismatches. It does not run the packages or prove that a screenshot shows the required behavior. Runtime assertions, visual inspection and independent review remain required.

Recorded source-hash fields must be file-to-digest maps. Normalize older scalar records to an explicit source path after checking their digest, preserving the original record alongside them. Present null, string or list fields are invalid evidence.

The audit regression suite uses disposable Git repositories to check missing evidence, pending reviews, malformed source-hash fields, artifact tampering, dirty or changed package source, and paths escaping their recorded roots:

```bash
t3-build python -m unittest discover -s dev/omp/tests -p 'test_*.py'
```

## Screenshot index

Generate the browsable HTML gallery from a saved audit and the readiness ledger:

```bash
t3-build python dev/omp/build-screenshot-index.py \
  --audit reports/omp-readiness/evidence-audit.json
```

The default output is `reports/omp-readiness/index.html`. It lists each package's accepted captures and provenance, saved review status, missing evidence and audit errors. Review results come from the audit, so a later review cannot upgrade an older package version in the gallery. The current ledger supplies the applicable inventory; missing evidence or reviews keep the page incomplete. If the audit contains duplicate or no-longer-applicable packages, regenerate it before building the gallery.

The page is a saved snapshot and does not run packages or replace runtime checks and independent reviews. Regenerate the audit after package or evidence changes. Keep the page beside the retained screenshot folders when sharing it. Run the gallery regressions with `t3-build python3 -B -m unittest discover -s dev/omp/tests -p 'test_build_screenshot_index.py' -v`.

Release npm 0.5.5 has completed both bounded R2 reviews with no eligible remaining findings. Parent accepted the recorded Linux fixture scope after checking raw process absence at the 753 ms shutdown-handler return, exact upload/workspace bytes and the 32-member archive. The reviewed runtime remains `fad0a5c2`. A separate unshipped test correction at `c661c37a` (tree `5f5f1ff275825633cd7ee3f040da358f156e569c`) checks restored metadata before its own read changes access time; every assertion remains, and omitting production timestamp restoration still fails. Correctly laid-out source and extracted-archive suites now pass 145/145 each. Historical non-green runs remain failed: the earlier source 143/145 second error was cleanup ENOENT, while the baseline cleanup diagnostic was EACCES; they were not identical failures. Runtime and archive SHA-256 `91d558de...` are unchanged. Acceptance is recorded at `waves/release-npm-r2-disposition/acceptance.json`. Full native compilation, unpublished utils0.3.3/fresh registry installation, real authentication/publication and non-Linux gates remain open.

The HTML gallery and saved audit now use `current-remote-webui-560215c2`: 79 packages, 547 current captures and 65 accepted local packages. Five user-edited skill packages still fail source revalidation. All100packages have explicit current declarations; this is not complete release readiness. Older captures and failed attempts remain retained. Local image/provenance references are checked after regeneration; the existing layout is unchanged.

Guided Git and Model Research remain blocked on the unchanged stock host’s missing session-scoped model accessor. Memory Helper 0.1.10 has completed both original reviews. Parent verified the independent fixed-clock bytes and clean seven-member cross-workspace OMP 24-request/Pi 26-request results. Neon identified one minor guide mismatch: the slash list command displays counts and sizes, while the tool also displays the latest timestamp. Parent corrected only the guide at `01698a2f` (tree `aa789cd6e0a393ce59e1f542db3e0bd4ef4690d2`) and verified the repack; all runtime and six other archive members are unchanged, and all 298 earlier artifacts and the original archive remain intact. Vendor acceptance is recorded at `waves/memory-helper-parent/neon-r1/acceptance.json`. Existing Pi diagnostics/concurrent behavior, native compilation, registry installation and enclosing-bundle acceptance remain separate limits. Skill Bank Manager is accepted for the recorded local vendor scope; Skill Evaluator is also accepted for the local vendor scope. Skill Creator has a parent-verified correction but two failed required R2 attempts; Refinement Loop has passed original Sol R1 and awaits its required Neon review. Enclosing-bundle acceptance remains pending.

Skill Bank Manager 0.1.1 has completed both original R1 reviews with no runtime findings. Parent verified independent multi-package cancellation, actual OMP serialization/Pi scheduling and unchanged configured-bank semantics. Neon found one low-severity contributor fixture prerequisite: standalone archives lacked the parent policy and failed late. Parent accepted and fixed it at `e52d39f5`, tree `b85ac820b938d41afb303f24204cde75b15e08c6`: a missing policy now exits2 before output/provider/host setup, and the guide names `--policy`. Fresh seven tests and a complete27-request archive OMP flow pass. Only the fixture and guide differ in the repack; all11other members, product runtime, six PNGs and410historical artifacts remain unchanged. Local vendor acceptance is recorded at `waves/skill-bank-manager-parent/acceptance.json`; no extra review round was added for this small contributor correction. Configured Pi-bank scope, full native compilation, registry/non-Linux/model-compliance and enclosing-bundle gates remain open.


Skill Evaluator 0.1.1 at `5f7bdbad` (tree `c0f4db02ed0d5b42b52bdde77952a39856304eed`) has completed both original R1 reviews with no introduced findings. Parent checked the independent caller-directory, literal report bytes and actual exit results, including 46 fresh Neon candidate OMP/Pi requests and its baseline probes. Nine tests per source/archive form, 13 archive members, 14 source hashes, 463 artifact hashes and eight inspected PNGs remain verified. The baseline and current Pi cancellation late write remains a documented limitation, not a clean cancellation pass; the equivalent harmless OMP fixture has no late write. Acceptance is recorded at `waves/skill-evaluator-parent/acceptance.json` for the Linux vendor scope. Two unchanged Pi type diagnostics, full native compilation, registry installation, other platforms and enclosing-bundle delivery remain open.


Skill Creator 0.1.3 is integrated at `c333d8ca`, tree `af0b20b91ba7ebce6a9aaa3f33a39084087ee6b5`. Parent corrected the remaining accepted NEON-R1-001 case by resolving relative link targets from the real containing directory. The added refusal regression fails against 0.1.2; source and archive each pass 23 tests. Three actual source/archive OMP/Pi workflows pass 150 requests, six native guard cases refuse, and the relative-link target stays absent from the restart catalog. Nine complete generated output trees match the untouched baseline; all 22 archive members, eight protected files, 1,225 historical artifact hashes and four inspected current PNGs verify. Pi strict typechecking passes. Proof is at `screenshots/pi-skill-skill-creator/parent-r2-correction/verification.json`. Both required R2 attempts remain failed without final reports (Sol provider cybersecurity flag; Neon individual quota). Their partial evidence and exact failures remain retained at `waves/skill-creator-parent/round-two-partial/disposition.json`. This parent correction does not complete independent review; no retry, provider substitution, third round or acceptance is claimed. Full native compilation, registry, other-platform and enclosing-bundle gates remain open.

Refinement Loop 0.1.1 is integrated at `26bf4133`, tree `d0c35644a5978130073a0f0efc323f2ba187ef0e`. Parent verified source/archive suites, nine source and 644 artifact hashes, the exact nine-member archive, ten genuine inspected PNGs and a fresh clean-archive OMP flow with 22 main requests. Five complete proposal/memory comparisons match the untouched generator or supplied-input oracle; refused and losing concurrent calls add no memory entry. Worker four Pi/OMP forms complete 88 main requests. Separate proposal-write/memory-append failure remains non-transactional and documented. Original Sol R1 passed with no change-caused findings. Parent checked its two raw archive OMP/Pi workflows (44 main requests), 16 complete byte comparisons, exact tree and canonical hashes; disposition is at `waves/skill-refinement-loop-parent/sol-r1/disposition.json`. Neon remains unstarted at the current provider quota. No full native compiler, registry, other-platform/model-compliance or enclosing-bundle acceptance is claimed.

Cursor Composer 0.2.1 is integrated at `7a0ab826` (worker `65a28575`), tree `71520e4381444e894a1066623d45be3b0b26df58`. Native OMP provider streaming and explicit command/tool execution preserve SDK 1.2.0, Pi transcript replay, workspace/auth/storage policy and historical truncation/recovery. Parent source/archive suites pass 22 tests each; 20 source hashes, all 19 archive members and 20,819 original worker artifact hashes verify. Fresh clean-archive OMP/Pi workflows pass six provider requests and exact independent model/workspace/settings/usage/state/recovery/disposal checks, with no surviving owned processes. All eleven nominated genuine native PNGs were inspected. Two parent checker mistakes remain preserved separately. Original Sol R1 completed with no introduced behavioral findings: fresh OMP/Pi flows, actual exclusive scheduling and 54 baseline comparisons pass. Its historical-diff whitespace check exits 2 for an extra blank line at `omp-context.ts:8`; that hygiene gate remains explicit. Parent disposition is at `waves/cursor-composer-parent/sol-r1/disposition.json`. Required Neon R1 remains unstarted at quota. Real SDK provisioning/execution, full native compilation, registry installation with unpublished utils 0.3.3 and other platforms remain unverified. This is a candidate, not package or all-100 acceptance. Parent proof: `waves/cursor-composer-parent/audit.json` and `oracle.json`.

Remote WebUI 0.1.10 is integrated at `560215c2` (worker `c600e7df`), tree `ce103306997e6caefa0c21727d60f447cc64f46b`. Native `/remote` starts the explicit OMP backend through Node on PATH, renders the full QR and refuses mismatched servers before modification. Parent source/archive checks pass 34 tests each and Pi typechecking; 17 source hashes, 1,055 worker artifact hashes and all 16 archive members verify. Fresh packaged OMP/Pi browser flows pass with one synthetic provider request each, exact persisted input/output, real isolated wildcard open/close, auth controls, localhost QR/status/refresh and no surviving owned processes. Seven worker and two fresh browser PNGs were inspected. Parent proof: `waves/remote-webui-parent/audit.json`, `host-commands.json` and `oracle.json`. Original Sol R1 passed with no demonstrated change-caused findings. Parent checked its fresh OMP/Pi browser records, exact saved state, 34 source/archive tests, six baseline parser/payload comparisons and bounded child cleanup; disposition is at `waves/remote-webui-parent/sol-r1/disposition.json`. The first reviewer browser attempt remains non-passing (Chromium socket path too long); a private TMPDIR correction passed with owned PIDs absent. Required Neon R1 remains unstarted at quota. Real LAN discovery/phone-reachable QR and remote-client PIN enforcement remain unverified because safe namespaces contain only loopback; no interface or module was loaded. Full native compilation, minimum Node, other platforms and registry installation with unpublished utils 0.3.3/WebUI 0.11.5 remain open. No package or all-100 acceptance is claimed.

Safety Guard now has one isolated Sol high implementation worker from `cf6616bb`, under `omp-safety-guard-worker-contract.md`. Its mandatory native preflight must preserve command/write/edit approval, grant scopes, settings fresh-human gating and optional exact-model review before implementation proceeds. Verification uses harmless matched command doubles and private synthetic files; no real destructive operation or permission change is authorized. Parent integration and both original reviews remain separate. The integration package stays unchanged while the worker runs.

Snapshot Review is unchanged and now host-blocked on active-session model scope. A fresh stock OMP 19.2.1 RPC probe with `--models fixture/allowed` observed both `fixture/allowed` and `fixture/excluded` through the public facade and registry, while `ctx.scopedModels` and `ctx.models.selectable` were undefined. Its contract requires saved reviewer model resolution and setup to respect scope. Proof: `waves/snapshot-review-scope-preflight/audit.json`, with exact command, raw output and host hash. No inference, adapter, version bump, archive acceptance or readiness screenshot was produced. A supported public accessor or explicit approved candidate-host adoption is required; registry/settings reconstruction is not equivalent.
