# Development guide: Feature System Prompt for Pi

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Development

```bash
npm test
npm run check
npm run smoke
npm pack --dry-run --json
```

Tests cover taxonomy and strict decision parsing, bounded classifier input and reasons, continuation decision reuse, feature-only bridge injection without reason interpolation, T3 delegation compatibility without gate waivers, parent fail-closed language, child-session bypass, lifecycle resets, structured RPC statuses, and inert registration.

## Pi 1.2 custom-message starts

`before_agent_start` now runs for custom messages with `triggerTurn: true`. These events have no `prompt`. The classifier skips them without clearing the previous user classification or RPC status, so a later real user continuation can still reuse its decision. Prompt classification remains user-only. Tests cover custom starts before and after a classified user request.

## Additional implementation details

Pi discovers `feature-system-prompt.ts` through the package manifest. The `feature-development-workflow` skill must also be enabled in parent sessions.

The extension treats `PI_SUBAGENT_CHILD=1` as a trusted Pi runtime marker. In those child processes it clears any RPC feature statuses and skips classification plus skill-availability routing. The parent has already classified and governed the feature, while `pi-subagents` may intentionally remove the inherited skill catalog from the child prompt.

- The local fast path receives only the current request and does not persist it.
- The model classifier receives only bounded current request text and, for a conservative continuation, bounded previous request text plus its effective classification.
- The nested classifier uses an in-memory Pi session, no tools, and a minimal resource loader to avoid recursive extension loading. Its SDK source getters return `undefined` and an empty list because its inline instructions have no file provenance.
- The extension does not read the enabled skill during classification or send skill contents to the classifier.
- The untrusted classifier reason is used only in the serialized RPC status. It is never interpolated into the privileged system prompt; routing and injected complexity context use only the validated exact kind.
- Classification telemetry and prompt text are not persisted by this extension.

## Preserved implementation and format details

Classifies Pi requests and adds a short, fail-closed routing bridge to the enabled `feature-development-workflow` skill only for feature work.

## Install

```bash
pi install npm:@firstpick/pi-extension-feature-system-prompt
```

## Behavior

Before the main agent starts, the extension first applies a conservative local fast path for explicit non-feature work and known short continuations. Ambiguous or potentially additive requests use an isolated, tool-free Pi session with the active conversation model. The classifier must return an exact JSON object with only `kind` and `reason`; `kind` is one exact request kind, while `reason` is normalized to one plain-text line and bounded to 500 characters. The feature kinds are `feature_lightweight` and `feature_complex`; either appends a short complexity context and a mandatory bridge telling the parent to load the enabled `feature-development-workflow` skill with `read`. Other successful classifications leave the system prompt unchanged.

The bridge preserves progressive disclosure rather than duplicating the skill body. Before selecting the bridge, the extension resolves the advertised `<location>` for `feature-development-workflow` from `<available_skills>`, verifies that its `SKILL.md` is readable and non-empty, and—when classified complex—verifies that `references/COMPLEX-FEATURE-CONTRACT.md` beside it is also readable and non-empty. A failed availability check injects a configuration-error policy instead of the bridge.

The fast path recognizes only narrow bug, review, research, explanatory-question, and troubleshooting forms, and refuses prompts with additive capability signals. A narrow local continuation check resolves short, explicit follow-ups from the previous effective kind; when no prior kind exists, the active-model classifier remains authoritative. Session starts and tree navigation reset that in-memory continuation state.

In RPC mode only, the extension publishes two replayable statuses. The existing `"feature-decision-output"` key carries versionless JSON such as `{"kind":"feature_complex","reason":"The request crosses the extension and UI contract."}`. The separate `"feature-category"` key remains exactly `"lightweight-feature"` or `"complex-feature"`. A consumer must require the category to match the structured decision kind; for rolling compatibility, it may also accept the legacy exact-label decision payloads `"feature_lightweight"` and `"feature_complex"` with a deterministic fallback reason. Non-feature, unavailable, invalid, and reset states clear both statuses with `undefined`. Known local continuations replay the prior structured feature decision, including its reason.

## Configuration and requirements

Enable `feature-development-workflow` through Pi settings or a package entry. The extension does not read an external feature prompt file and does not bundle a second copy of feature policy.

Reload Pi after changing the extension, skill, or settings so resource discovery and extension state are rebuilt.

## Failure behavior and limitations

If no active model is available, the classifier fails, times out, or returns malformed structured output, the extension appends a short fallback telling the parent to classify from request and repository evidence, then load the feature skill only when applicable. JSON with an unknown kind, missing or extra fields, a non-string reason, or an empty normalized reason is invalid.

A successfully classified parent feature receives the bridge only after the availability check passes. If the enabled skill is missing from the parent system prompt or a required file is unavailable, unreadable, or empty, the extension injects a configuration-error policy directing the parent not to implement the feature until configuration is restored. Child subagent processes skip this parent-only route instead of misclassifying an intentionally stripped child prompt as broken configuration.

The availability check is machine-enforced; following the loaded policy remains an agent instruction rather than an authorization system.

The routing bridge recognizes an available T3 `delegate_task`, including harness-prefixed tool names, as the skill's Pi delegation capability. This is conditional prompt guidance, not tool detection or an authorization bypass. The skill's Pi adapter owns provider/model preflight and the unchanged worker, independent-review and completion requirements.

## License

MIT


## OMP entry and shared policy

`omp.ts` is discovered through `omp.extensions`. Pi continues to discover `feature-system-prompt.ts`; all of its previously exported helpers remain available through that entry. `routing.ts` owns the shared taxonomy, classifier system instructions, strict parser, continuation logic, status formats and policy strings. Those policy bytes are unchanged from 0.1.7. The OMP result appends one separate block to `systemPrompt` arrays without joining or mutating existing blocks. Untrusted reasons remain status data only.

The native backend calls `streamSimple(...).result()` from the host-provided `@oh-my-pi/pi-ai` peer with the exact `ctx.model`, one user message built by the shared bounded formatter, the existing classifier instructions, and no tools. It resolves only that selected model's credential through `ctx.modelRegistry.getApiKey`. It creates no agent session and loads no resources. Stateful response chaining and storage are disabled. One HTTP attempt and accepted empty responses prevent utility-call retry loops; invalid and error results use the ordinary fallback. No model fallback is supplied.

OMP 19.2.1 does not expose a public cancellation signal for `before_agent_start`. Actual PTY verification establishes that the admitted request has `ctx.isIdle() === false` while the hook runs and becomes idle on Escape. A 50 ms polling timer aborts the bounded native request on that transition. Cancellation is rechecked after completion and asynchronous skill validation. Request generations abort superseded work and keep an old completion from clearing a newer decision. All timers and listeners are removed on settlement. Lifecycle handlers reset state on `session_start`, `session_switch`, `session_branch`, `session_tree`, `session_clear` and `session_shutdown`.

Availability starts from OMP's `getActiveSkills()` snapshot, excluding hidden skills. It verifies the admitted file and, for complex features, the adjacent reference. It never rediscovers native-excluded roots. In TUI mode only, an extension-source `firstpick-skills` command enables the canonical `readResourceDefaults`, `branchResourceDirective` and `resolveResourceSelection` checks. Resolving the profile directly makes the check independent of hook order. Disabled native skill commands do not remove the authoritative loaded snapshot.

## Real host verification

`tests/host-runtime.py` uses private HOME, XDG, agent and workspace directories beneath NVMe `TMPDIR`. Run it through the host's resource limiter before an allowlisted environment. It runs the real host as a fixture subject and a scripted loopback model, never as an agent provider. No live credentials or configuration are copied. It records the full commands, environment, cwd, statuses, failures, requests, PTY bytes and source/archive hashes beneath `--out`.

```bash
python3 -B tests/host-runtime.py --out /path/to/evidence --full
python3 -B tests/host-runtime.py --out /path/to/archive-evidence --archive --full
python3 -B tests/host-runtime.py --out /path/to/pi-evidence --host pi --full
python3 -B tests/host-runtime.py --out /path/to/selector-before --selector before --disabled
python3 -B tests/host-runtime.py --out /path/to/selector-after --selector after --disabled
```

The commands above assume the isolated environment and outer launcher have already been set up. Additional flags cover missing skills, native exclusions, disabled native commands, missing references and inactive RPC selection. The fixture loads the actual manifest entry directly. A wrapper extension importing the native entry fails because OMP's SDK import mapping applies to the extension entry; that failed attempt is retained in the worker evidence. The fixture checks the entire original prompt block prefix and the classifier's actual wire context, not a replacement classification callback. Scripted output establishes routing and instruction delivery, not classification judgment or workflow compliance.
