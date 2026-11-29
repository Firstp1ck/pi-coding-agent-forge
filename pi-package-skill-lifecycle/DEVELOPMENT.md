# Development guide: Skill Lifecycle

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Bundle ownership and entries

The five `vendor/` directories are canonical publishable sources, not separate top-level packages to publish. The enclosing package supplies the policy, manifests, evaluator bin links and generated OMP skills. The only non-host runtime dependency is `@firstpick/pi-utils`, minimum `^0.3.3` required by the vendors. Version 0.3.3 is unpublished; dependent publication must wait.

Pi retains its original five extension entries and four nested vendor skill directories. The OMP manifest replaces rather than merges Pi fields. It selects native `omp.ts` entries for Memory Helper and Bank Manager, Creator's `omp/skill-creator.ts`, and the portable evaluator/refinement extension directories. Do not load both host entry sets. Expect sixteen tools and ten slash commands, each registered once.

Component implementation and test contracts:

- [Memory Helper](vendor/pi-extension-memory-helper/DEVELOPMENT.md): daily and per-skill memory.
- [Bank Manager](vendor/pi-skill-skill-bank-manager/DEVELOPMENT.md): discovery, audit, overlap and plan/execute tests.
- [Evaluator](vendor/pi-skill-skill-evaluator/DEVELOPMENT.md): structural, routing and safety gates, plus parent-exposed CLIs.
- [Creator](vendor/pi-skill-skill-creator/DEVELOPMENT.md): disabled drafts and discovered-root refusal.
- [Refinement](vendor/pi-skill-skill-refinement-loop/DEVELOPMENT.md): proposals and optional queued memory append.

## Generated root skills

OMP 19.2.1 discovers immediate children of root `skills/`, not nested Pi paths. `scripts/sync-skills.py` generates four trees from `vendor/pi-skill-*/skills/`; do not edit the output or replace it with directory symlinks.

The user-approved exception of 29 November 2026 permits exactly six generated-only path replacements:

1. Each of the four top-level `SKILL.md` policy references becomes `references/SKILL-LIFECYCLE-POLICY.md`.
2. Bank Manager's development directory becomes `../../vendor/pi-skill-skill-bank-manager`.
3. Its audit helper becomes `../../vendor/pi-skill-skill-bank-manager/scripts/skillbank-audit.ts`.

Each skill receives an identical generated copy of enclosing `references/SKILL-LIFECYCLE-POLICY.md`. No policy wording or other resource bytes change. Exact replacement counts are required before writing; a changed canonical path stops generation. Drift checks reject missing/extra files and directories, changed bytes/modes and symlinks. Python caches are excluded. Canonical npm packaging-control files remain in the source inventory and are naturally omitted by npm archives.

From this directory, with private HOME and TMPDIR on the development volume:

```bash
t3-build env -i PATH="$PATH" HOME=/path/to/private/home TMPDIR=/path/to/private/tmp PYTHONDONTWRITEBYTECODE=1 npm run sync:skills
t3-build env -i PATH="$PATH" HOME=/path/to/private/home TMPDIR=/path/to/private/tmp PYTHONDONTWRITEBYTECODE=1 npm run check:skills
t3-build env -i PATH="$PATH" HOME=/path/to/private/home TMPDIR=/path/to/private/tmp PYTHONDONTWRITEBYTECODE=1 npm test
```

`prepack` checks drift rather than silently regenerating. Tests prove the six approved differences, policy identity, repeatable generation, rejection of missing/extra/content/mode/link drift, and canonical replacement-count refusal. Run existing component suites too; enclosing tests do not replace vendor checks.

## Packaging and runtime verification

For local Pi development, `pi install ./pi-package-skill-lifecycle` installs the parent. In an isolated OMP agent directory, link only the parent with `omp plugin link /absolute/path/to/pi-package-skill-lifecycle`, retain it and restart. Do not link children alongside it to make discovery pass.

Pack a real archive after checking drift. Unpack outside the checkout with explicit private dependencies, then compare every archived vendor file's bytes and modes to integrated source. Check parent-installed evaluator bin links from an unrelated caller directory, all guides, four complete skill bodies, every reference and the Bank Manager helper through the reported symlink path. Reject caches, build products and accidental ancestor-module resolution.

The manifest excludes Python caches explicitly because its `files` allowlist takes precedence over the root `.npmignore`. Check packaging from a checkout containing an existing vendor cache as well as a clean tracked copy; neither archive may contain that cache.

Parent host fixtures verify exactly-once registration, every tool/command family, synthetic memory/audit/evaluation/draft/refinement outputs, refusal/opt-in/cancellation boundaries and drafts absent after restart. Test Pi separately with nested discovery and shared storage. Retain literal expected bytes or independent baseline output; do not duplicate component business rules in bundle glue. Discovery-only reads are insufficient.

`tests/host-runtime.py` runs that parent-only matrix against an explicitly supplied source or installed archive package. It requires existing private dependencies, a parent-installed evaluator bin directory, Bun, Python, the selected host and Linux user/network namespaces. For example, from the package directory:

```bash
t3-build env -i PATH="$PATH" HOME=/path/to/private/home TMPDIR=/path/to/private/tmp PYTHONDONTWRITEBYTECODE=1 \
  unshare -Urn python3 -B tests/host-runtime.py \
  --package /path/to/private/parent \
  --bin-dir /path/to/private/install/node_modules/.bin \
  --host omp --out /path/to/new/evidence-directory
```

Repeat with `--host pi`. The fixture isolates host configuration, writes only synthetic records, runs explicitly selected harmless scripts and exits its owned processes. It compares refinement output with the frozen component generator through `tests/refinement-oracle.ts`, with only fixture paths and the independently checked timestamp normalized. It writes complete commands, provider requests, literal expected outputs, protected-file hashes and genuine PTY frames. Render those separately with pinned xterm.js 6.0.0 and inspect the PNGs; raw logs alone do not close visual verification.

Use private HOME/XDG/agent/workspace/TMPDIR paths, disabled implicit providers, finite request/output/time limits and loopback-only namespaces for scripted providers. Run tests, packaging and rendering through `t3-build` before the private environment. Execute only selected harmless target scripts. No live state or external inference. Preserve failures and genuine PTY bytes before pinned xterm/headless rendering.

Repository-level `tests/routing/` data is contributor material and is not loaded at runtime. Required published fixtures belong in `skills/<name>/tests/` or `references/`; verify them in the archive. Broader troubleshooting belongs in Learnings; general patch documentation belongs in Patch MD. Nothing automatically prunes, installs, publishes or enables drafts.

## Post-install discovery regression

The parent fixture checks Pi’s actual `<available_skills>` catalog after the uninstalled restart and separate explicit draft installation. It requires the exact four bundled names, then those four plus `fixture-amber` at the installed file. Reading the draft by absolute path remains a separate content check and cannot establish discovery. A private Pi launcher that excludes the draft from the final catalog must make the fixture fail. The enclosing 0.1.9 archive also incorporates the independently fixed Refinement Loop 0.1.2; its vendor review and enclosing verification remain separate gates.

## Creator refresh in 0.1.10

This bundle incorporates Creator 0.1.4 and regenerates its library and two contributor checks through the existing synchronizer. Missing-target aliases follow filesystem component order, and the contributor fixture rejects unusable TypeBox selections before setup. All six approved generated-only path replacements and every policy/instruction byte remain unchanged. The enclosing source/archive checks and actual host matrix must be repeated for these final bytes. The original Astra R2 verdict and incomplete Sol R2 slot remain recorded; this parent correction adds no review round or acceptance claim.
