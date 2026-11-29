# OMP dependency-provider release

The user requested prioritizing shared dependencies, then full-send, publication, and resumption of the remaining all-100 OMP work. This is a prerequisite release, not acceptance of every consumer.

## Scope and ownership

The complete tracked-manifest scan identifies four first-party providers: `pi-utils`, `pi-package-webui`, `pi-package-questionnaire`, and `pi-skill-patch-md`. Their current local versions are 0.3.3, 0.11.5, 0.1.2, and 0.1.8 respectively. The first three account for 35 unavailable declared dependency edges across 34 applicable packages. Patch MD's published release still satisfies its consumer. The private repository root has one additional, older WebUI range.

The full-send parent orchestrates. A Codex Sol implementation worker at high effort prepares and verifies a bounded release candidate in an isolated checkout from the latest `origin/main`. The existing isolated WebUI startup-ownership writer remains the sole writer for that unit; do not duplicate or replace it. Inspect and integrate its package-only result when complete. The approved implementation-model decision for the all-100 goal remains in force.

Transfer only the four provider package changes from the readiness branch, the completed startup-ownership change after parent inspection, and necessary package-catalog/release documentation. Do not merge the entire readiness branch. Do not modify consumer packages, user-edited skills, live installations, credentials, host binaries, or unrelated packages. Report the root's stale dependency separately; defer its update until the new WebUI version is published and its lock can be regenerated honestly.

## Compatibility and version identity

Preserve Pi behavior and each provider's existing OMP contracts. Check every required first-party export against the minimum declared version and use the current utility dependency for providers touched by this release when compatible. Any such range change requires a provider version bump. Preserve the versions already required by consumers; do not silently reduce WebUI below 0.11.5 or Questionnaire below 0.1.2 through the release helper's normal version normalization. Record the exact final package versions and validated tarball identities. Inspect release-tool policy before choosing the upload path, and expose any conflict before publication.

## Release sequence

Ship the dependency-independent Utils 0.3.3, Questionnaire 0.1.2, and Patch MD 0.1.8 candidate first through its own full-send PR and verified publication. This release does not include WebUI. Keeping the three provider trees and tarballs fixed allows their publication while the separate WebUI startup-ownership checks finish.

WebUI follows in a second isolated full-send release from the then-current main branch, after the published utility archive and integrity match the tested input. Its ownership API, complete source/archive checks in the release sibling context, honest final locks, and fresh bounded reviews remain required. The worker's unchanged feature-system-prompt sibling-version assertion is retained as a failed check until the release-context run passes. Do not mark WebUI ready or merge its provisional lock merely because the first three providers ship.

This sequence preserves the four-provider objective and makes the utility prerequisite available before the WebUI lock and registry-install checks. Consumer updates and the all-100 continuation follow both provider releases. Each release must satisfy the full-send review and merge gates; completed historical package reviews are not reopened as a third package round.

## Validation and delivery

- Verify current registry versions and authentication without exposing secrets.
- Run every applicable provider check on the final candidate through `t3-build`; use private development state and loopback fixtures. Full local checks must pass, with platform-only exclusions named explicitly.
- Verify source/archive byte and mode parity, declared-minimum dependency behavior, actual Pi/OMP provider flows, and the WebUI startup-ownership contract. Preserve failed attempts and original evidence.
- Use at most two fresh-context pre-PR Sol review rounds. After filing, use the full-send policy's independent Claude Fable 5.2 and GPT Astra PR reviews, at most two rounds each. The earlier Sol/Astra decision replaces unfinished Neon package-validation slots; it does not introduce Neon into this release or repeat previously exhausted package review rounds. New startup API review remains its own bounded unit. Record every finding disposition and verify accepted fixes.
- Create and link the focused PR; keep the latest main base, green required checks and completed review dispositions. Merge only through the normal protected path. The user explicitly authorizes publication after merging.
- Publish only the four approved, verified provider artifacts in dependency order, checking registry identity and integrity after each upload. Do not duplicate an ambiguous upload. User-only login or approval input must use the supported private request tools. Do not publish consumers in this pass.
- Refresh registry prerequisites and documentation, then resume the existing all-100 goal. Do not mark that goal complete merely because this release finishes.

The handoff must include base/result commits, owned changed paths, exact commands/exits, source/archive/registry hashes, real-host and visual evidence, failures, omissions, version decisions, PR/merge identity and publication receipts. Use a unique ignored `handoffs/omp/dependency-provider-release.md` and evidence below `reports/omp-readiness/waves/dependency-provider-release/` or `/mnt/SSD_NVME_4TB/Development/Reviews/`.

Stop for unsupported interface or authority changes, failed required checks that cannot be corrected within scope, ambiguous upload state, missing user-only authentication, or a conflict that would require publishing or rewriting unrelated packages. Do not broaden the scope or claim readiness on missing evidence.

## Three-provider integration candidate

The release integration worker owns `pi-utils`, `pi-package-questionnaire`, `pi-skill-patch-md`, this contract, and ignored evidence. The parent extended this same implementation unit to `dev/omp/README.md`, `dev/omp/verify-utils.py`, `dev/omp/capture-utils.py`, and `dev/omp/render-terminal.mjs` only, to resolve the utility documentation prerequisite. The candidate starts at `54ed2bac2410e8da01d4f5f4488bbdfad0cbd4f5` and transfers each complete tracked package tree from readiness commit `21013522`. Package versions remain 0.3.3, 0.1.2, and 0.1.8. No consumer, root dependency, or lockfile update belongs to this step.

- [x] Transfer the three exact tracked package trees and verify their bytes and modes against the readiness commit.
- [x] Run source and archive suites, declared check commands, TypeScript syntax parsing, real packing, and source/archive byte and mode checks.
- [x] Refresh public registry versions and dry-run publication of the exact retained tarballs without credentials.
- [x] Finish actual Pi 1.6.0 and OMP 19.2.1 provider flows in disposable homes and workspaces, retain terminal frames, and audit final evidence.
- [x] Prepare the scoped provider commit and ignored handoff for parent integration.

The separate WebUI writer remains responsible for its startup-ownership API and package result, expected at 0.11.6. The parent owns inspection and subsequent integration. This worker does not wait for that result or claim four-provider or all-100 readiness.

Evidence and exact commands are retained under `reports/omp-readiness/waves/dependency-provider-release/`, linked to `/mnt/SSD_NVME_4TB/Development/Reviews/omp-dependency-provider-release-20261129-sol/`. The ignored handoff is `handoffs/omp/dependency-provider-release.md`. Earlier package review rounds are not reopened. Pre-PR Sol and post-PR Fable/Astra release reviews remain parent-owned.

The canonical release coordinator always computes the next patch from the published stable version and exposes no pinned-version option. It would lower Patch MD to 0.1.7 and WebUI to 0.11.4 using the observed registry state. Root legacy publish scripts preserve source versions but repack from directories and do not retain exact-artifact receipts. The parent should publish the validated tarballs with npm's supported tarball input, preserving versions and retaining a pre-submission receipt and registry verification for each package. Do not use the normalizing coordinator to prepare these candidates. No release-engine change is part of this step.

The three-provider runtime and artifact verification is complete: all seven utility suites per source/archive, 35 Questionnaire tests per form, 25 Patch MD tests per form, declared check scripts, syntax parsing, exact archive publication dry-runs, 11 final Questionnaire host cases, four utility consumer captures, native utility-node suites, and 26 Patch MD host cases plus four scheduling/deadline probes passed. There are 107 final terminal frames. The source trees remain identical to the readiness commit.

The utility documentation prerequisite is resolved within the parent-authorized scope extension. The three helper scripts match readiness `21013522` byte for byte and mode for mode. A short contributor guide documents their prerequisites, actual options, private HOME/XDG and Development TMPDIR setup, short-path guidance, native capture, raw PTY replay, evidence retention, fixture-only cleanup and limits. The guide contains no all-100 status, unrelated scripts or plan links. All local links in the three providers' guides and the new tooling guide resolve. Provider trees and canonical archives remain unchanged.

The canonical utils archive is `/mnt/SSD_NVME_4TB/Development/Reviews/omp-dependency-provider-release-20261129-sol/firstpick-pi-utils-0.3.3.tgz`, compressed SHA-256 `eec3c7a088c9bad4630ffd06cf6567e5e73648be0482029fa00c4bd89c524b9f`, SHA-512 SRI `sha512-sO0zRNl5toowbVxd6ooyK5ojOTvABEVLoQY4j5Vo03YqU5OCpVr6uPp02/cUdCWVGHj4NBECel47MomH0zJPVg==`. All 42 packed files match source bytes and modes. There are no publication lifecycle hooks. The parent must compare this artifact with WebUI's temporary utility lock input, publish this exact archive first, and verify fetched registry bytes and integrity before the WebUI upload and final lock verification.

No push, PR, merge, publication, consumer edit, live installation or credential change was performed by the worker. Keep this contract in `plans/planned/` while the parent-owned WebUI, release-review and publication steps remain unfinished.

## Utility tooling integration verification

The parent accepted the three-provider runtime/artifact candidate and authorized this bounded documentation fix within the same implementation unit. It is not an additional review round. Exact readiness scripts were executed from this checkout through `t3-build` with allowlisted environments, private HOME/XDG and Development TMPDIR. Python AST and Node syntax checks, all seven Pi utility suites, the expected Pi-only OMP load failure, native OMP assertions, package dry-run, actual capture and renderer passed. The new three PNG frames retain raw PTY bytes and hashes; the unsaved and saved states were inspected directly. No assertion was weakened.

Current tooling evidence and command exits are in `reports/omp-readiness/waves/dependency-provider-release/tooling-integration/`. The original missing-link result and prior handoff remain retained under its `before/` directory. Documentation gate: passed. Provider versions, source trees and all canonical archive digests remain those recorded above. No WebUI, consumer, live configuration, installation, credential, push or publication work belongs to this update.

## First-release pre-PR disposition

The fresh Sol pre-PR round-one review approved `4bf3e451` with no blocking or should-fix findings. Parent accepted its documentation nit N1: Questionnaire's local-checkout instructions belong in DEVELOPMENT.md. Those instructions and the prepublication caveat moved there; TECHNICAL.md retains registry installation, the minimum compatible package version, and the user-facing skill health check. No runtime, manifest, skill, test, Utils, or Patch MD bytes changed. Preserve the originally reviewed Questionnaire archive; prepare and verify a separate final archive for the changed guides. No pre-PR R2 is needed solely for this nit. Independent post-PR reviews remain required.

The final Questionnaire upload candidate is retained separately under `post-review-docs/`, SHA-256 `9be22bb70ca4a29e7d9fecbc923bd9ea98ee6e8896ffe554aa0085a98024c21b`. All nine members match current source bytes and modes. All 24 local guide links resolve, Markdown checks pass, and only its two guide files differ from the previously reviewed package. Historical archives and review identities remain unchanged.
