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

Release npm 0.5.5 is fixed at `fad0a5c2`, tree `8bedb313628b401163336c21377b7ce674a73838`. Parent accepted Sol S-001 and all four original Neon R1 findings: native setup helper/descendant cleanup, advertised Shift+A, idle controls after invalidation and two orphaned wrappers. Eighteen native checks pass; eight fail on original runtime. Fresh final-archive OMP/Pi runs cover all accepted boundaries and mixed/selected fixture uploads with exact workspace bytes and zero provider requests. Source full suite is143/145 with baseline atime and readonly failures. Initial archive142/145 includes atime plus two contributor-layout assumptions; both layout files pass16/16 unchanged after correcting only the disposable package directory and repository wrapper. No full-suite pass is claimed. The original2.05s whole-host timing failure (helper absent/no late write), pack parser error and mixed capture NameError remain preserved beside corrected checks. Observed shutdown reclaims the helper0.77s after command and exits0.91s. Current provenance records49source/5491artifact hashes and32archive members, preserving4519historical digests. Three fresh genuine PTY frames were inspected. Both bounded R2 reviews now run under `omp-release-npm-r2-review-contract.md`; parent acceptance, native full compilation and unpublished-utils/registry gates remain open.

The HTML gallery and saved audit now use `current-memory-sol-0bedf9b0`:73packages,501current captures and61accepted local packages. Five user-edited skill packages still fail source revalidation. All100packages have explicit current declarations; this is not complete release readiness. Older captures and failed attempts remain retained. Local image/provenance references are checked after regeneration; the existing layout is unchanged.

Guided Git and Model Research remain blocked on the unchanged stock host’s missing session-scoped model accessor. Memory Helper 0.1.10 is integrated at `71145577` (worker `6e50b3c4`), tree `7002614f6ad6d88909544e49f00dd193f44e0250`. Only its vendor changed: native exclusive scheduling for two write tools, shared six-tool/seven-command contracts and preserved Pi behavior. Parent10source/archive tests,10source/298artifact hashes,sevenarchive members and a fresh actual archive OMP24-request flow pass. An independently written complete-byte oracle confirms one header and ordered memory entries; four worker Pi/OMP flows100requests are audited and all six current native PNGs inspected. The original OMP append race fails before the change. Two unchanged Pi type errors and pre-existing Pi parallel append behavior remain explicit. Original Sol R1 passed; parent audited independent fixed-clock baseline/current byte and contract checks plus fresh24-request native evidence. Original Neon R1 is running; the four remaining vendors and enclosing bundle are pending. No live memory, registry installation, native compiler or non-Linux claim follows.
