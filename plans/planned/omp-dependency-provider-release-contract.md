# OMP dependency-provider release

The user requested prioritizing shared dependencies, then full-send, publication, and resumption of the remaining all-100 OMP work. This is a prerequisite release, not acceptance of every consumer.

## Scope and ownership

The complete tracked-manifest scan identifies four first-party providers: `pi-utils`, `pi-package-webui`, `pi-package-questionnaire`, and `pi-skill-patch-md`. Their current local versions are 0.3.3, 0.11.5, 0.1.2, and 0.1.8 respectively. The first three account for 35 unavailable declared dependency edges across 34 applicable packages. Patch MD's published release still satisfies its consumer. The private repository root has one additional, older WebUI range.

The full-send parent orchestrates. A Codex Sol implementation worker at high effort prepares and verifies a bounded release candidate in an isolated checkout from the latest `origin/main`. The existing isolated WebUI startup-ownership writer remains the sole writer for that unit; do not duplicate or replace it. Inspect and integrate its package-only result when complete. The approved implementation-model decision for the all-100 goal remains in force.

Transfer only the four provider package changes from the readiness branch, the completed startup-ownership change after parent inspection, and necessary package-catalog/release documentation. Do not merge the entire readiness branch. Do not modify consumer packages, user-edited skills, live installations, credentials, host binaries, or unrelated packages. Report the root's stale dependency separately; defer its update until the new WebUI version is published and its lock can be regenerated honestly.

## Compatibility and version identity

Preserve Pi behavior and each provider's existing OMP contracts. Check every required first-party export against the minimum declared version and use the current utility dependency for providers touched by this release when compatible. Any such range change requires a provider version bump. Preserve the versions already required by consumers; do not silently reduce WebUI below 0.11.5 or Questionnaire below 0.1.2 through the release helper's normal version normalization. Record the exact final package versions and validated tarball identities. Inspect release-tool policy before choosing the upload path, and expose any conflict before publication.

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
