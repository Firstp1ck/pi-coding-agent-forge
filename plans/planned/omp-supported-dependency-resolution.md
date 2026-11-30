# Supported inventory dependency resolution

## Outcome and scope

Prepare a correct fresh dependency graph for the final combined inventory. The older preflight reused a graph with an obsolete Cursor SDK, missing Remote QR dependency and unsatisfying shared Utils versions. Correcting those fixture inputs is independent of the pending Workflows transport decision. It does not reopen a stopped package task or establish package readiness.

The current declarations account for 100 packages. Stock OMP supports 89 declarations through 84 installation units after eleven documented exclusions. Pi regression covers all 100 declarations through 95 installation units. Install the five Lifecycle vendors only through their enclosing bundle. Both current input and dependency artifact locks are under `plans/planned/`; use their pinned records rather than reusing the failed fixture's dependency directory.

One scratch-only Claude Opus 5.5 medium worker prepares the resolution. Parent remains the only canonical writer. Read the two input locks, current declarations and manifests, then establish current HEAD, clean package state and unchanged package trees. The worker may read the repository and retained evidence, but may create files only in one new uniquely named directory beneath `Development/Reviews/` and its named ignored handoff. No package, tracked plan, Git, host, credential or user configuration changes. No children, native OMP/Pi launch, tool execution, screenshots, implementation/review replacement, publication, push or CI actions.

## Resolution rules

Preserve every declared dependency range and distinguish regular, optional, development and peer dependencies. Use current first-party candidates only where their declared versions satisfy the consumer. Resolve older nested Utils requirements to satisfying published archives; never force-link 0.3.3 into an incompatible range. The five already verified archives may be reused only after hashing them against the artifact lock.

Use disposable Git exports or exact retained archives for candidate inputs, with identity and packed-file checks. Do not edit product manifests to make resolution pass. Synthetic fixture manifests and explicit host-provider mappings are allowed when they preserve and report the original consumer constraints. Host-resolved virtual imports must remain distinguishable from npm-installed peers. Do not treat skipping peer resolution, installation scripts or optional native components as a complete installation pass.

First produce a dependency plan and lock using public npm interfaces. A clean installation may follow only when its resolution is understood, its scope is bounded and no package changes or unapproved scripts are needed. All package lifecycle and dependency install scripts stay disabled. Use the shared cache beneath `Development/Caches`, record npm/Node versions and exact flags, and keep a private npm user configuration with no credentials. Network access is limited to anonymous public registry metadata and archives; no model inference or provider sessions.

Record direct and transitive resolved versions, archive integrity and provenance, every first-party edge and its actual satisfying target, peer bindings and unresolved requirements, installed bytes where an installation occurs, skipped scripts/native components, timings and resource usage. The Cursor SDK's platform dependencies and native parser dependencies must not silently disappear from the report. No SDK execution, native host compatibility or runtime readiness follows from a resolution lock.

## Bounds and handoff

At most three dependency-resolution/install invocations, six minutes of executed dependency commands and fifteen minutes of active preparation. A single command has a three-minute deadline. Use `t3-build` for every export, packaging, verification and dependency command. Stop if scratch use exceeds 768 MiB, if a public resolution requires changing a package or host, or if a failed command needs a product change. One harness-only correction may use a remaining invocation within the same totals; retain the first failure. Do not repeat a stalled install without measuring the cause or increase limits to force a pass.

Return `handoffs/omp/supported-dependency-resolution.md` plus the unique evidence directory. Include base/current identities, complete graph or precise unresolved edges, exact commands/exits/timings, lock and archive hashes, verification scripts, raw failures and omissions. No acceptance or exclusion authority. Parent inspects the result before binding final fixture inputs; remaining supported-package gates and final source/archive stock-host behavior checks stay open.
