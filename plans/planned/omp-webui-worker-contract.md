# OMP WebUI implementation contract

This workstream implements the existing repository OMP readiness plan for `pi-package-webui` only. It is a complex host compatibility change. One isolated Sol implementation worker owns the package; the parent owns integration and independent Neon/Sol reviews.

## Outcome and decisions

Provide a deliberate OMP backend for the existing browser application while preserving the Pi backend, existing CLI invocations, settings and session files. An actual OMP child must service the browser requests. A Pi fallback or fake backend cannot establish compatibility.

- Keep Pi as the standalone default. Add an explicit `--agent pi|omp` backend selector. Preserve `--pi <executable>` as the executable override; with no override, use the selected host's executable. Do not reuse `PI_WEBUI_HOST`, which already configures the bind address. Do not infer a backend from a custom executable's basename.
- OMP's package entry must select the OMP backend when starting WebUI from OMP. Preserve the existing Pi entries and commands. OMP manifests replace Pi manifests, so account for every original bundled resource and extension.
- Keep native host differences inside this package. Adapt only the protocol and behavior needed by current WebUI callers. Do not add a repository-wide abstraction or change unrelated packages. Use the actual installed OMP 19.2.1 behavior and its matching source, not assumed Pi equivalence.
- Keep current settings ownership and existing Pi storage behavior. Make OMP state and session paths intentional and isolated from Pi state. Existing resource defaults are shared Pi/WebUI defaults; do not silently migrate them into native OMP configuration or rediscover native-excluded skills.
- Preserve security, request ownership, pending dialog generations, command admission, process supervision, shutdown/restart and failure reporting. Disabled or unsupported host operations must fail clearly before mutation. Do not display a successful control that the OMP backend did not apply.
- Do not change prompt/skill policies, active extension authorization, external provider integrations or release/update behavior beyond what OMP compatibility requires. No real package updates, releases, authentication or hosted operations are authorized.

## Verified starting evidence

`reports/omp-readiness/baseline/webui/` records actual isolated native RPC: `get_state` and `get_messages` succeed, `get_commands` is unknown, and `available_commands_update` delivers the catalog. The current browser command loader in `bin/pi-webui.mjs` sends `get_commands`; the RPC helper and session handling use Pi APIs. Selecting an OMP executable alone is insufficient.

`plans/planned/omp-compatibility-contract.md` is the compact cross-package source of truth. OMP source v19.2.1 is under `/path/to/scratch/themes-omp-C1Ct/omp-src`. OMP `process.execPath` runs its compiled CLI, so standalone Node scripts need a deliberate executable. OMP package manifests use `pkg.omp || pkg.pi`. Legacy Pi TUI widgets are unavailable in OMP. Native OMP RPC is not covered by the TUI-only resource selector extensions.

## Ownership and deliverables

Own only `pi-package-webui/**`, ignored `handoffs/omp/pi-package-webui.md`, and ignored `reports/omp-readiness/screenshots/pi-package-webui/**` in the assigned worktree. A package-local lockfile change is allowed only if required by its actual manifest change. Root plans/docs/lockfiles, other packages and shared node_modules are forbidden. Do not spawn children.

Deliver the host adapter and necessary regression checks, preserved Pi behavior, a patch bump from the assigned current version, practical user setup and first use, advanced host limitations/configuration, and contributor contracts. Keep implementation details in DEVELOPMENT. Update first-party dependency minimums if consuming a newly added export or behavior; local pi-utils0.3.3 is available but unpublished, so any release must wait for its publication.

## Verification and evidence

Use the host's resource limiter for build/test/check/install/packaging/server/browser commands with NVMe scratch and disposable HOME/XDG/workspaces/settings/session storage. Keep inherited auth/provider variables out. No foreground windows, live user settings/auth/session/memory, external model inference, pushes, publishes or CI. A loopback scripted provider can exercise native OMP requests without inference. Do not start the provider agent itself inside a build slice.

Verify through the actual browser route and actual OMP RPC child:

1. Startup and truthful selected-backend identity; command catalog and real linked prompt/skill discovery.
2. Streaming response, tool execution/call state, abort and errors, with independently asserted provider request bodies and fixture state.
3. Model and effort controls, tool/skill selections, native discovery restrictions and unavailable behavior.
4. Native extension confirmation/select/input requests where supported, cancellation/refusal, and pending-dialog ownership across session changes.
5. Session creation, workspace switching, persistence/resume and shutdown/restart for direct and supervised launches as applicable to existing defaults.
6. Existing Pi regression suites and representative Pi browser route behavior. Run the package's required local checks. Record platform-only omissions accurately.
7. Final real archive with required assets/entries/docs and byte comparisons, dependency minimums, Markdown whitespace/links/fences.

Capture and inspect genuine browser screenshots at useful desktop/mobile views and meaningful states, and actual OMP terminal evidence where useful. Show the resulting screenshots through the active client's image support. Preserve commands, cwd, allowlisted environments, statuses, native RPC/provider logs, source/package tree and artifact hashes. Distinguish native delivery/fixture behavior from model compliance. Fake browser fixtures may supplement, but cannot replace, actual OMP browser evidence.

## Stop and handoff

Routine package-local implementation choices are authorized. Stop and report if the required outcome needs an unsupported upstream capability, a weakening of safety/authorization, destructive data migration, new shared ownership, or an external dependency/product decision outside these constraints. Report partial support honestly rather than claiming all browser controls work.

Commit only package files. Return base/result revisions, changed files, exact checks and outcomes, failures/omissions, evidence absolute paths, assumptions and integration guidance. Handoff/evidence remain ignored; do not force-add them. Parent acceptance and Neon/Sol review remain separate.
