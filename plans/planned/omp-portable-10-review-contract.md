# Portable wave ten review contract

Round one reviews the integrated Tech Deep Dive, Test Plan Generator, Unslop and Vulnerability Scanner instruction-delivery ports against baseline `54ed2bac`. Each package had its own isolated implementation worker. Sol and Neon each receive fresh context; at most two rounds apply to this wave. Round two is limited to accepted round-one fixes and their regressions.

| Package | Integrated commit | Version | Package tree | Actual skill URI |
| --- | --- | --- | --- | --- |
| pi-skill-tech-deep-dive | d1fbccd3 | 0.1.6 | f8f429a0ea0309ba58b9c64c1ff43ff3e7211246 | skill://tech-deep-dive |
| pi-skill-test-plan-generator | 6b8d3a47 | 0.1.6 | 9c9177bfc18fbb30e3bd5a4e4e66ff355f77c27a | skill://test-plan-generator |
| pi-skill-unslop | e07d00ed | 0.1.3 | ac8a7b1e7850a2be4e03cafde35b6bd0dbe07263 | skill://unslop |
| pi-skill-vulnerability-scanner | 609040ce | 0.1.6 | 8a3bda1fecc69a2bb12ff7fe2bb5207249ef8f47 | skill://vulnerability-scanner |

Only each package's three guides and manifest changed. Verify unchanged policy, license and Pi discovery against the independent baseline, not only worker hashes. Check complete source and final-archive OMP instruction delivery from two projects, source/archive Pi discovery, all six archive members per package, accurate user-level linking and retained-checkout/fresh-session guidance, and all documentation layers. None has helpers, dependencies or a test suite. Do not invent a suite or add tests for unchanged policy.

Keep each domain boundary intact. Tech Deep Dive retains criteria, source depth and uncertainty guidance; delivery does not produce a research conclusion. Test Plan Generator separates planned checks, execution, adequacy and measured coverage, with independent expected outcomes and preserved requirement IDs. Unslop remains guidance with no tools or automatic file modifications. Vulnerability Scanner retains severity and safety guidance; no actual scan, installed-package audit, CVE lookup, install or remediation is authorized.

Read `omp-current-contract.md`, `omp-compatibility-contract.md`, `omp-portable-skill-worker-contract.md` and the four rows in `omp-portable-skills-remaining-contract.md`. Canonical screenshots, raw PTYs, command status/environment, archives and provenance are under `reports/omp-readiness/screenshots/<package>/`. Read each ignored `handoffs/omp/<package>.md`. Parent results are `reports/omp-readiness/waves/{tech-deep-dive,test-plan-generator,unslop,vulnerability-scanner}-parent/audit.json`. Unslop's complete artifact hash map is `artifact-hashes.json` in addition to its smaller renderer provenance map. Failed harness attempts remain retained and are not counted as passes.

The final59-package coinstallation and audit are subset evidence only. Independently inspect all eleven package PNGs and verify their source/archive identity. All100 readiness, prose quality, research quality, test-plan execution, scanner effectiveness and model compliance remain outside this review's claims.

Review only these four packages and their evidence. Write only `handoffs/omp/reviews/portable-10-<reviewer>-r1.md` and unique disposable NVMe scratch. No package, plan, canonical evidence, helper, installed-host or live-state changes. Copy helpers to scratch before adapting paths. No child delegation. Every test/check/pack/install/host/headless command goes through the host's resource limiter before an allowlisted private HOME/XDG/agent/workspace with NVMe TMPDIR and `PYTHONDONTWRITEBYTECODE=1`; disable implicit providers. No live auth, inference, operational actions, foreground GUI, global install, push, publication or hosted CI. Pi is a fixture executable only, never an agent provider.

Report introduced findings in AGENTS criteria1-13 order with concrete input/state/path, source reference, violated requirement, expected versus observed, reproduction or failing check, reach, severity and minimal remedy. Neon findings are hypotheses until parent verification. Separate pre-existing behavior, missing evidence, verifier errors and omitted checks. A no-findings report states actual executed checks and limits. Parent owns dispositions and acceptance.

Unslop provenance normalization is preserved in `reports/omp-readiness/waves/unslop-provenance-normalization/`. The parent added `packageTree` equal to the existing independently verified `packageGitTree`, updating only the provenance digest in its184-entry full artifact map. All source, archive and PNG bytes remain unchanged; original records and the failing audit are retained. Both the parent audit and corrected full inventory audit pass.
