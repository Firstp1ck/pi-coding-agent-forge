# OMP utility verification

## Readiness checkpoint, 28 November 2026

The all-100 goal is active. All 100 applicable packages have explicit current declarations: 61 have clean accepted local evidence, five previously accepted skill packages need revalidation after concurrent edits, and 34 remain at implementation, review or host-prerequisite gates. The ledger preserves 66 accepted historical package versions. The strict audit validates 73 evidence sets and 501 current screenshots, but exits 1 on the five edited skills. Frontend Design acquired concurrent user edits during the final audit, alongside Bug Reporter, Code Quality, Feature Workflow and Unslop. Earlier galleries and the preceding71-set/490-frame checkpoint remain historical. No release readiness is claimed.

Todo Progress 0.3.7 also corrects the whitespace-preservation defect left in P005 after bounded Sol R2. Parent verification passes 95 tests per form, two fail-before regressions and four fresh source/archive OMP/Pi flows; the original changes-requested review is preserved without R3. Plan Executor 0.2.5 fixes stale continuation after an overlapping user turn; its two regressions fail before, 19 tests per form pass after, and actual OMP/Pi checks pass. Plan Executor’s bounded Sol fix review passed. Todo’s required Neon review remains incomplete. Manual Git Review 0.1.5 passed bounded Sol fix verification; its required Neon slot remains incomplete. Other missing Neon slots stay incomplete at quota, with no Pi route or immediate retry. Stock-host blockers, five edited skills, unpublished utility 0.3.3, full integration and fresh registry installs remain open. The [interim declarations](../../reports/omp-readiness/waves/gallery-refresh-c3565cb3/readiness-declarations.md) list every package's current status.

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

The HTML gallery and saved audit now use `current-creator-e52d39f5`: 76 packages, 523 current captures and 64 accepted local packages. Five user-edited skill packages still fail source revalidation. All100packages have explicit current declarations; this is not complete release readiness. Older captures and failed attempts remain retained. Local image/provenance references are checked after regeneration; the existing layout is unchanged.

Guided Git and Model Research remain blocked on the unchanged stock host’s missing session-scoped model accessor. Memory Helper 0.1.10 has completed both original reviews. Parent verified the independent fixed-clock bytes and clean seven-member cross-workspace OMP 24-request/Pi 26-request results. Neon identified one minor guide mismatch: the slash list command displays counts and sizes, while the tool also displays the latest timestamp. Parent corrected only the guide at `01698a2f` (tree `aa789cd6e0a393ce59e1f542db3e0bd4ef4690d2`) and verified the repack; all runtime and six other archive members are unchanged, and all 298 earlier artifacts and the original archive remain intact. Vendor acceptance is recorded at `waves/memory-helper-parent/neon-r1/acceptance.json`. Existing Pi diagnostics/concurrent behavior, native compilation, registry installation and enclosing-bundle acceptance remain separate limits. Skill Bank Manager is accepted for the recorded local vendor scope; Skill Creator and Skill Evaluator are integrated for original review. Refinement Loop and the enclosing bundle remain pending.

Skill Bank Manager 0.1.1 has completed both original R1 reviews with no runtime findings. Parent verified independent multi-package cancellation, actual OMP serialization/Pi scheduling and unchanged configured-bank semantics. Neon found one low-severity contributor fixture prerequisite: standalone archives lacked the parent policy and failed late. Parent accepted and fixed it at `e52d39f5`, tree `b85ac820b938d41afb303f24204cde75b15e08c6`: a missing policy now exits2 before output/provider/host setup, and the guide names `--policy`. Fresh seven tests and a complete27-request archive OMP flow pass. Only the fixture and guide differ in the repack; all11other members, product runtime, six PNGs and410historical artifacts remain unchanged. Local vendor acceptance is recorded at `waves/skill-bank-manager-parent/acceptance.json`; no extra review round was added for this small contributor correction. Configured Pi-bank scope, full native compilation, registry/non-Linux/model-compliance and enclosing-bundle gates remain open.


Skill Evaluator 0.1.1 is integrated at `5f7bdbad` (worker `00f986e3`), tree `c0f4db02ed0d5b42b52bdde77952a39856304eed`. Existing Pi registration works on stock OMP without another adapter; the runtime change supplies the caller project cwd to bank evaluation. Parent verified nine tests per source/archive form, 14 source hashes, 463 artifact hashes, 13 archive members and five unchanged policy/executable files. A fresh actual archive OMP flow passed 19 requests. Independent names, caller cwd, persisted JSON/Markdown and actual success/failure/timeout/cancel results agree; all eight genuine PNGs were inspected. Baseline and current Pi cancellation can leave a selected test child writing late bytes; the strict failed probe remains non-passing and the final Pi runs observe this limitation. The equivalent OMP fixture has no late write. Initial parent peer-graph and finalizer/metadata errors are retained separately. Sol original R1 passes with no findings; parent checked its ten independent boundary cases and57actual-host requests. Neon original R1 is running. Two unchanged Pi type diagnostics, full native compilation, registry installation, other platforms and enclosing-bundle delivery remain open.


Skill Creator 0.1.1 is integrated at `a5dedb65` (worker `22e75931`), tree `93d6bdffb5527bd3097a728d22cd4192a0f70569`. Native output protection covers configured/loaded/conventional roots, aliases, skeletons and existing file symlinks without enabling generated drafts. Parent14source/archive tests,23source/986artifact hashes,22archive members and eight protected instruction files pass. A fresh actual archive OMP workflow completed43requests. All three complete persisted output trees match the untouched baseline generator; eight refusals and catalog absence before explicit fixture installation pass. Eight genuine PNGs were inspected. Both original reviews run. No full native compiler, registry, adversarial filesystem sandbox, other-platform or enclosing-bundle acceptance is claimed.
