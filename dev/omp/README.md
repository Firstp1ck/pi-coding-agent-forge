# OMP utility verification

## Readiness checkpoint, 28 November 2026

The all-100 goal is active. The ledger records 65 locally accepted package versions (61 with clean accepted source in the current checkout). A fresh strict audit validates evidence for 70 packages and 498 screenshots, but exits 1 because four skill packages have concurrent uncommitted changes. The older 70-package/487-screenshot/57-review-pair gallery is a historical snapshot. This is partial readiness, not release approval.

Learnings 0.1.9, Wiki Tools 0.1.8 and Upgrade Extensions 0.1.11 have passed both bounded fix reviews and parent acceptance. Raspberry Pi Wiki completed both original round-one review slots despite a final provider quota response; its complete report and retained results were verified. Stats is accepted after parent disposition of its remaining round-two finding, without another review round. Quickshell and Todo Progress Neon attempts ended at quota without final reports. Parent checks confirmed five Todo defects; its original isolated worker is implementing the accepted fixes. Reviewer Diversity 0.1.7 passed parent integration checks and awaits independent review; its Sol review passed and Neon is unfilled. Fish shell and Anthropic recovery stopped unchanged at stock-host prerequisites. Manual Git Review 0.1.5 includes the accepted clock fix and awaits bounded Sol R2; Plan Executor 0.2.4 is integrated with Sol R1 running. Both required Neon slots remain unfilled at quota. Writer remains unchanged because stock OMP lacks its required workspace-trust decision. Utility 0.3.3 remains unpublished, and fresh dependent registry installs are unverified. The [interim declarations](../../reports/omp-readiness/waves/current-acceptance-675de9ee/readiness-declarations.md) list the current status of every applicable package.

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
