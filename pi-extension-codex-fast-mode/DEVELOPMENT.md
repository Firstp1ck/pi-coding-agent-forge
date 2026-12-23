# Development guide: Codex Fast Mode for Pi and OMP

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Request transformation

`index.ts` registers `before_provider_request` and returns a shallow copy of a plain serialized payload only when a speed override applies. It never mutates the original payload or its nested fields.

- `normal` returns `undefined`, preserving the existing request.
- `fast` writes `service_tier: "priority"` only for provider `openai-codex` and API `openai-codex-responses`.
- `ultrafast` writes `service_tier: "ultrafast"` only for that provider/API, a listed Ultrafast model ID and a matching serialized `model`.

Other providers, APIs, models, invalid modes, and malformed payloads are unchanged. A selected but ineligible Ultrafast preference never silently requests Priority instead. The exported transformer continues accepting booleans as the original Fast/Normal contract.

The public [Ultrafast API guide](https://developers.openai.com/api/docs/guides/ultrafast-mode) documents the tier for Responses over HTTP and WebSockets. This extension deliberately does not broaden its scope to API-key billing or preview-only GPT-5.6 Sol access. Subscription eligibility follows [Codex speed documentation](https://developers.openai.com/codex/speed).

No credentials, plan information, network calls, authentication changes, model registration, or model selection are involved. The tier is request intent; authenticated backend acceptance is not covered by offline tests.

## Commands and session state

`settings.ts` owns the model list, settings validation and native selection dialogs. Check the [subscription speed table](https://learn.chatgpt.com/docs/pricing#speed-multipliers) when adding a model. The registry alone does not identify supported speeds. A model entry allows a Fast preference and the boolean controls Ultrafast.

Register each `fast-mode-*` setting as its own command so hosts can suggest it before the first space. The keys in `choices` are command arguments and the values are the stored menu choices. `modelOptions` supplies the menu, argument suggestions and command validation. A completion for the second argument must include the model ID because Pi replaces the whole argument string.

The manifest flag `piWebUi.speedSettings` enables suggestions in a fresh Pi Web UI draft before RPC starts. Keep the browser command list in sync when adding settings. The terminal menu stays out of browser suggestions.

Both the menu and direct writes use `changeSettings` for the idle check, user file, confirmation policy and status update. Direct writes require a terminal or RPC UI. `fast-mode-settings` and `fast-mode-models` read the latest saved preferences without changing the branch. The host fixture sets a model exception through the native slash command before checking a new session's serialized tier.

The user file stores the fixed default, optional last manual choice, model exceptions, activation scope, confirmation policy, warning history, footer and startup settings. The menu edits a copy. Each writer reserves the private pending file exclusively before reading the latest settings. Save checks for intervening changes and renames the pending file into place. Invalid settings prevent saving and disable automatic activation. Manual changes can still succeed if writing warning history or remembering a choice fails.

The session entry type remains `codex-fast-mode`. The payload includes `mode`, the legacy boolean `enabled`, and an optional `modelId` for automatic selections and new Ultrafast models. Unbound Ultrafast entries refer to GPT-6 Astra. Valid explicit modes take precedence over legacy booleans. Invalid explicit modes never fall back to a conflicting boolean.

New sessions can start with host metadata for model, thinking level or service tier. The extension reads preferences at startup and session switch. It applies model exceptions before the remembered or fixed default. A manual choice ends automatic model selection for that branch. Session restore and tree navigation use the latest valid entry on the active branch and never apply today's defaults to old messages.

The terminal confirms Ultrafast according to the saved policy. The Web UI confirms explicit RPC requests itself. Automatic activation outside the terminal skips Ultrafast if it would require a dialog. Status reads stay available while the host is busy.

## Status and WebUI contract

The `codex-fast-mode` status key retains `on` for Fast and `off` for Normal, adding the exact value `ultrafast`. Terminal visibility can clear this key. RPC always publishes it so clients can acknowledge mode changes. The separate `codex-fast-mode-scope` value lists `ultrafast` model IDs and the optional `bound` model ID. RPC commands do not update the remembered speed because browser disarm sends the same command as a manual off selection. It represents the selected preference, not upstream acceptance. Consumers that support only on/off must be updated before displaying Ultrafast.

The WebUI companion normalizes these values to `normal | fast | ultrafast`, preserves legacy boolean writes, and waits for the exact desired mode. An enabled boolean cannot confirm a Fast/Ultrafast transition. Browser disable-off-first handling applies to either enabled tier.

The package publishes README, technical reference, and development guide so relative navigation works after npm installation. Package publication remains a separate release action.

## OMP host contract

Both manifest entries load the same `index.ts` and its local `settings.ts` module. Imports from Pi are type-only; there are no runtime host imports or new runtime dependencies. Optional host peers avoid requiring Pi when installing for OMP. The archive includes all three guides and the license.

OMP 19.2.1 emits `session_switch` after new/resumed sessions and `session_branch` after native branch creation. Those paths do not imply `session_tree`, so all four lifecycle events restore from the current branch. Pi's existing tree restoration remains in place. Restoring state never appends a snapshot.

The host checks require Python 3.14 or newer for standard-library Zstandard request decoding, the installed host binaries, and the repository terminal renderer. No fixture dependency is added to the published package.

`tests/host-check.py` runs a real host PTY in an allowlisted disposable HOME/XDG/work directory on NVMe storage. `tests/host-observer.ts` wraps the unchanged extension's registrations to record status, native command dispatch, and actual serialized provider payloads. It freezes the incoming payload with an existing tier and a nested marker, checks the effective host replacement, and compares the resulting body with the request received by a scripted loopback Responses server. Synthetic provider settings point only to loopback and contain a fabricated token, never live credentials. The server returns fixed synthetic responses without performing inference.

The host check configures confirmation off in a disposable profile. It exercises a per-model Fast default in a new session, Normal/Fast/Ultrafast, exact model/provider isolation, model switches, busy refusal, invalid arguments, persisted snapshots, native new/switch/branch/tree operations, and legacy booleans. It retains full PTY bytes, session records, inputs/outputs, arguments, environment, exit codes, and hashes. PNGs replay those bytes through the repository's pinned xterm renderer. Manifest linking is checked separately in a fresh isolated host.

Run source and extracted-archive checks from the repository root through the host build launcher:

```bash
python pi-extension-codex-fast-mode/tests/host-check.py --host omp --out /absolute/evidence/omp-source
python pi-extension-codex-fast-mode/tests/host-check.py --host pi --out /absolute/evidence/pi-source
python pi-extension-codex-fast-mode/tests/host-check.py --host omp --package /absolute/extracted/package --out /absolute/evidence/omp-archive
```

The fixture script and renderer are contributor tools, not runtime package resources. The final archive is inspected and run outside the checkout. No test proves model compliance, real subscription eligibility, or upstream tier acceptance.

## Development checks

```bash
npm test
npm run check
npm run smoke
npm pack --dry-run --json
```

The deterministic tests cover command grammar and completions, all mode transitions, legacy state migration, invalid snapshots, branch restoration, busy and pending-message guards, exact provider/API/model isolation, matching serialized model checks, malformed payload passthrough, non-mutation, status publication, credit warnings, settings persistence, model exceptions, draft cancellation, reset, confirmation and noninteractive defaults. No authenticated or paid model request is made.

The companion WebUI tests cover exact mode normalization, legacy HTTP writes, conflicting intent rejection, model eligibility, status-confirmed transitions, cost-confirmation cancellation, and disabling an Ultrafast integration.

## License

MIT
