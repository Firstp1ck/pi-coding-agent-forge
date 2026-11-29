# Development guide: Skill Refinement Loop

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Runtime contract

`extensions/skill-refinement.ts` registers `skill_refinement_plan` through the Pi extension API. OMP 19.2.1 loads this existing entry and maps the legacy package import to its supported host implementation. Actual host probes verify `withFileMutationQueue` behavior; no second native adapter is needed. The skill instructions and lifecycle policy remain unchanged.

The Typebox schema requires `skill` and `failure`. Optional fields are `evidence`, `rootCauseHypothesis`, `patchSummary`, `regressionTest`, `verificationSteps`, `skillPackagePath`, `outputPath`, `overwrite`, `writeMemory`, and `dryRun`. The tool returns text plus `details` containing the normalized skill, failure/evidence, output/memory paths, write status, dry-run status, resolved skill/package paths, evaluator availability, and proposed scope. Preserve these names and the five-argument Pi execute signature.

The planner resolves Pi bank paths through `getAgentDir` and names through `slugify`, both verified against local `pi-utils` 0.3.3. No native OMP bank discovery or storage migration is introduced. An optional evaluator is detected on PATH, never invoked.

Proposal creation takes the host's file mutation queue and uses exclusive `wx` creation unless overwrite was explicitly requested. Exclusive creation protects against other processes that do not share the queue. Existing-file refusal retains the previous error message. Before either write, the planner refuses equal resolved proposal and memory paths when memory is enabled. Dry-run and no-memory controls retain their existing behavior. Only a successful proposal write proceeds to the separately queued memory append. The queue is not a multi-file transaction: append failure can leave the proposal present. OMP's built-in edit/write tools do not take this extension queue. Explicit overwrite retains existing path semantics.

## Tests

Run commands through `~/.local/bin/t3-build` on the development host. Use disposable copies and explicit dependency links in their parent `node_modules`; never alter installed dependencies. Required local dependencies are the selected Pi installation, its `typebox`, and a copied local `pi-utils` 0.3.3. The Pi package itself supplies its installed peer graph.

```bash
~/.local/bin/t3-build bun tests/mocktest.ts
```

The original suite verifies creation, memory, refusal, and dry run. Added assertions verify refusal leaves memory unchanged, a concurrent pair produces exactly one proposal and matching memory entry, explicit no-memory and overwrite controls, retained memory on dry run, and blank-skill rejection. The refusal-memory assertion fails on 0.1.0. Equal-destination assertions cover absent and existing targets, relative paths, explicit overwrite, unchanged bytes on refusal, dry-run preview and proposal-only writes; the first refusal assertion fails on 0.1.1. Run this suite from both a disposable source copy and the final extracted archive.

`tests/host-runtime.py` drives the installed hosts with a finite-budget loopback OpenAI-compatible provider and real PTY input. It requires Python 3, iproute2, user/network namespaces, installed `omp` and `pi`, and a separately supplied parent lifecycle policy. Run it from the repository root with absolute inputs when using an extracted archive:

```bash
~/.local/bin/t3-build env -i \
  PATH="$PATH" HOME=/path/to/private/home TMPDIR=/path/to/private/tmp \
  LANG=C.UTF-8 PYTHONDONTWRITEBYTECODE=1 \
  unshare -Urn python3 \
  pi-package-skill-lifecycle/vendor/pi-skill-skill-refinement-loop/tests/host-runtime.py \
  --package /path/to/package --utils /path/to/pi-utils \
  --policy /path/to/pi-package-skill-lifecycle/references/SKILL-LIFECYCLE-POLICY.md \
  --host omp --out /path/to/new/evidence-directory
```

Use only allowlisted PATH entries and private directories beneath `Development/` on FirstpickEOS. Substitute `--host pi` for the Pi regression. The fixture copies package and utilities, links existing dependencies only inside disposable state, disables implicit providers/update checks, and brings up only namespace loopback. No external inference, real credentials, or live user files are used. Its `--baseline` mode expects the original refusal-memory failure and must not count as a passing workflow.

The fixture checks actual queue alias serialization, independent-file concurrency and recovery after rejection, provider-dispatched default/explicit memory controls, dry run, refusal, explicit overwrite, a same-output batch, invalid input, temporary output, exact supplied evidence and protected skill/enablement bytes. It reads the complete skill and separately staged parent policy through the host-reported plugin symlink path. The parent policy is not a vendor archive member. Instruction delivery does not prove model compliance.

Evidence includes PTY bytes, commands/cwd/allowlisted environment/status, requests/results, queue events, persisted proposals/memory, plugin paths, protected hashes, errors and owned-process cleanup. Render raw OMP frames with the repository's `dev/omp/render-terminal.mjs`, pinned xterm.js 6.0.0 and headless Chromium, then inspect the resulting PNGs. Never synthesize terminal output or open foreground windows.

## Packaging and release limits

The manifest ships the extension, skill, tests, license, and all three guides. Pack with `npm pack --json --pack-destination <private-directory>`, extract outside the checkout, compare every member with source, and rerun both hosts and the suite with disposable dependencies. Do not rely on source-only tests for archive acceptance.

Release `@firstpick/pi-utils` 0.3.3 before this 0.1.2 vendor or an enclosing bundle depending on it. The local graph is verified; no npm publication, fresh registry install, complete native compiler graph, other-platform behavior, or enclosing-bundle acceptance is claimed. Parent integration and independent reviews remain separate gates.
