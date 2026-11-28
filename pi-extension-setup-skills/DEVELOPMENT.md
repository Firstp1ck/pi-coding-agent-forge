# Development guide: Skills for Pi and OMP

Contributor-only implementation, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Resource lifecycle

The extension owns `/skills` in TUI mode and applies profiles in explicitly owned T3 RPC sessions. `@firstpick/pi-utils/scoped-resource-command` owns the shared Session, Global, and Model command flow, while `@firstpick/pi-utils/resource-management` resolves and stores profiles.

Skill names remain the stable selection identifiers. The extension passes discovery and description fields through `getResourcePresentation()`. The shared selector renders discovery in its own column, shows only the selected skill's description below the list, and includes both fields in search without writing presentation data to saved profiles.

Candidate discovery covers standard user and project skill directories, configured Pi packages, and explicitly loaded skills when `--no-skills` or `-ns` disables normal discovery. Keep source presentation separate from discovery and enablement rules.

## Prompt filtering

The `before_agent_start` handler writes the enabled, model-invocable skills to `event.systemPromptOptions.skills`. Pi uses that structured list for transcript section updates and HTML exports. Returning only a filtered `systemPrompt` changes the provider request but leaves the transcript's skill section unchanged.

Do not force the whole prompt when structured options suffice. Retain text filtering for an earlier handler's `forceSystemPrompt` and for legacy events without structured options. Keep the unfiltered runtime catalog separate so later selection changes can re-enable skills.

## T3 RPC ownership and refresh

The shared `isT3ResourceProfileContext` helper accepts only RPC mode with an exact self-PID `T3_PI_RESOURCE_PROFILES=t3-v1:<process.pid>` binding. The T3 injected extension binds the unbound launch request before lifecycle handlers run. Unmarked or wrong-PID clients never opt in; TUI always uses its existing lifecycle and refresh timing.

T3 uses the existing branch directive and defaults resolver, including legacy disabled-name pins. Native T3 tool exceptions belong to the tools extension only; this extension must not infer skill enablement from available tools or add a T3-specific skill allowlist. Profile names refresh before new prompts and explicit `/skill:name` input. Candidate discovery returns a local snapshot and only publishes it after generation, exact model, branch, session and cwd checks. Prompt refresh reuses that snapshot; model and tree changes refresh discovery. Runtime inheritance uses the current runtime skills, rather than a permanent name whitelist. `--no-skills` still limits profiles to loaded commands. Structured skill options, forced text prompts, legacy events and manual-only skills use the same filtering path as TUI.

T3-only profile reads are queued so concurrent RPC input cannot invalidate a prompt merely by reading the same policy. Context changes still reject stale publication and retry once. A matching current policy is applied; if ownership remains but no consistent snapshot can be established, the prompt advertises no skills and explicit input receives a retry notification rather than disappearing silently. Read failures retain a matching last valid policy and report an error. These paths do not change TUI refresh timing.

## Verification

Run `npm test` from this package after changing discovery, command ownership, source presentation, or invocation filtering. Shared selector behavior is covered by the `pi-utils` test suite.

`tests/prompt-filtering.test.ts` checks structured prompt filtering, empty selections, manual-only skills, legacy events, earlier and later prompt overrides, branch and model changes, runtime inheritance, and RPC non-interference. It also uses Pi's prompt serializer, transcript replay, and HTML exporter to verify that a corrected skill section replaces an older unfiltered section in the exported current prompt. Fixtures use temporary settings and session files and make no provider requests.

T3 cases add exact ownership, external-default refresh, explicit invocation, legacy disabled pins, runtime growth, CLI restrictions, installed-skill expansion, repeated starts, stale model/branch/session/shutdown work and TUI timing preservation. Full-discovery tests isolate both home and agent directories. `tests/t3-preflight-regression.mjs` creates complete SDK sessions and exercises actual input, prompt, model-switch and serializer paths across concurrent denied input, allowed steering and model changes. It registers the installed SDK's deterministic faux provider and checks structured skill sections against the prompt replayed from the provider's transcript. A profile-read gate controls the races, and network guards reject external calls. The fixture is verified with matching `@earendil-works/pi-ai`, `pi-agent-core`, `pi-coding-agent`, and `pi-tui` modules at 1.6.0; keep those modules aligned when repeating the check.

`tests/t3-tools-integration.test.ts` loads the skills and tools package entrypoints in both orders with isolated legacy T3 launch arguments and settings. It verifies ownership binding before session callbacks, independent skill filtering, denied explicit skill invocations, native T3 tool access and real codemode loadout filtering. The fixture registers inert tools and makes no MCP or provider requests. The skills runtime needed no additional behavior change for the native tool exception.

## OMP entry and policy boundary

The `pi` manifest still loads `index.ts`. The `omp` manifest loads only `omp.ts`; OMP chooses `pkg.omp || pkg.pi` rather than merging them. This package has no other bundled skill, prompt or theme resources. Both host entrypoints and `omp-skills.ts` are shipped. The OMP entry imports the explicit `@firstpick/pi-utils/omp/scoped-resource-command` selector and requires utility version 0.3.3. Keep Pi UI imports out of this entry's runtime graph.

`omp-skills.ts` uses the public OMP 19.2.1 `getActiveSkills()` snapshot for native admitted skills, including `hide`, namespaced identity and plugin containment metadata. OMP's `getCommands()` supplies `path`, not Pi's `sourceInfo.path`; command metadata fills missing catalog entries. No Pi JSON discovery/settings writer is used in OMP. The native session owns discovery, URI resolution, skill body expansion and references. The extension never replaces `session.skills` or the process-global snapshot.

The extension registers `firstpick-skills` in every mode. Registration alone does not indicate enforcement. `session_start` activates policy only for `ctx.mode === "tui"`; each handler checks both that flag and the live mode. Shutdown clears activation. RPC, ACP, JSON and print modes remain native. Pi's exact-PID T3 marker is neither read nor interpreted by the OMP entry.

Global/model resolution, branch precedence, legacy disabled-name pins, locking and unavailable-name preservation use the existing shared resource manager. OMP policy reads are queued, generation-checked and tied to session/model/branch/cwd. Failed reads retain only a matching last-good policy. The prompt handler preserves the array of OMP system-prompt blocks and replaces only `<skills>` sections. The context handler rewrites native `skill-notice` and `skillful-notice` messages to the current selection without altering historical user-invoked skill bodies. The input handler uses OMP's `handled` result shape and covers initial and inline skill tokens. `tool_call` blocks disabled native `read` paths and URI/reference reads; canonical paths cover filesystem symlinks. The OMP entry uses the native reader's mixed URL/file list parser before checking every target. Internal URLs use the native router's normalization and selector splitter; filesystem paths use the literal-preferring splitter. Skill schemes are case-insensitive. These distinctions preserve enabled internal URLs with selectors while blocking disabled skills in mixed lists. The selector refreshes the current model policy before seeding its draft because OMP has no extension-facing model-change event. Native readers still enforce their own containment and plugin substitution rules for allowed calls.

Other extensions that infer governance availability must distinguish native-loaded skills from this extension's selected skills. For OMP, apply scoped selection only in TUI mode when the extension-source `firstpick-skills` command exists. Its mere presence in RPC or print does not activate policy. Use the native loaded snapshot when skill commands are disabled. This package cannot make `getCommands()` omit profile-disabled native skills; callers must resolve the applicable profile themselves. Integration must verify both extension load orders.

## OMP verification

Run all verification through the host's `t3-build` launcher. These scripts create a disposable HOME, XDG directories and workspace under the launcher's `TMPDIR`. They never modify shared `node_modules` or live user settings.

```bash
t3-build python pi-extension-setup-skills/tests/verify-isolated.py \
  --pi-node-modules /path/to/existing/node_modules \
  --out reports/omp-readiness/screenshots/pi-extension-setup-skills/checks

t3-build python pi-extension-setup-skills/tests/omp-runtime.py \
  --out reports/omp-readiness/screenshots/pi-extension-setup-skills

t3-build node dev/omp/render-terminal.mjs \
  reports/omp-readiness/screenshots/pi-extension-setup-skills \
  /path/to/extracted/xterm-6.0.0-package /path/to/playwright
```

The isolated Pi graph copies the installed dependencies, selects the SDK's matching nested AI package, and substitutes the local utility 0.3.3. It runs the original Pi discovery, prompt filtering, T3 tools integration and real-Core preflight regressions alongside the OMP policy suite, then builds an npm archive and checks its contents. The preflight runner now respects `TMPDIR` rather than creating files in `/tmp`.

`tests/omp-policy.test.ts` checks OMP path metadata, scope precedence, explicit-empty/inherit/legacy behavior, runtime growth, manual-only skills, unavailable-name retention, prompt and native notice filtering, command denial, read denial, symlinks, reference access, read-failure recovery and inactive RPC mode. Its host-event double isolates deterministic failure injection; it is supplemented by the real OMP fixture.

`tests/omp-runtime.py` links the actual OMP manifest and a fixture skill package, alongside local/native-excluded skills. It drives the native `/skills` command and distinct profile selector, exercises search/toggle/save/cancel, checks actual persisted state and resumed sessions, and records provider-visible selected instructions and allowed/blocked reads, including native path aliases, line selectors and multi-path reads. A local scripted SSE provider receives real request bodies and issues native read calls. Native `--no-skills` and disabled slash-command settings are checked separately. No live model or credentials are used. These checks prove instruction delivery and host behavior, not model compliance or sandboxing through other tools. Raw PTY bytes, inputs, commands, exit codes, source hashes and rendered PNGs remain under the requested ignored evidence directory.
