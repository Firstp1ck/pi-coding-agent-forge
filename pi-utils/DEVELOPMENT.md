# Development guide: Shared Pi extension utilities

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

Shared helper utilities used by `@firstpick/pi-extension-*` packages.

## Exports

- `getAgentDir()`
- `getPiDir()`
- `getAgentEnvPath()`
- `getAgentSettingsPath()`
- `getWorkspaceEnvPath(cwd?)`
- `envFlag(name, fallback?)`
- `resolvePathFromAgentDir(configuredPath)`
- `parseEnvFile(filePath)`
- `readEnvValue(filePath, key)`
- `resolveEnvValue(key, options?)`
- `quoteEnvValue(value)`
- `upsertEnvValue(filePath, key, value)`
- `slugify(input, options?)` / `truncate(value, maxChars, options?)` / `truncateWithFlag(value, maxChars, options?)`
- `formatTokens(count)`
- `estimateTokensFromCharCount(charCount)`
- `estimateTokensFromText(text)`
- `estimatePromptInjectionTokens(systemPrompt)`
- `estimateInitialPromptInput(options)`
- `collectInitialPromptCalibration(sessionDir, maxSamples?)`
- `buildInitialPromptCalibrationRecord(args)`
- `appendInitialPromptCalibrationRecord(appendEntry, record)`
- `delay(ms)`
- `tokenizeArgs(input)` / `takeValue(tokens, index, flag)`
- `readJsonFile(path)` / `readJsonIfExists(path, fallback)` / `readJsonSafe(path, fallback)` / `writeJsonFile(path, data)`
- `runCommand(command, args, options?)` / `runShellCommand(cwd, command, options?)`
- `shellQuote(value)` / `stripAnsi(input)` / `resolveExecutableFromPath(name)`
- `detachChildProcess(child)` / `killGracefully(target, options?)` / `terminateProcessTree(target, signal?)`
- `sha256Bytes(data)` / `sha256Text(value)` / `sha256File(path)` / `shortHash(value, length?)` / `crc32(data)`
- `ensureDir(path, options?)` / `syncFile(path)` / `syncDirectory(path)`
- `normalizeTimestampMs(timestamp)`
- `jsonToolResult(payload)` / `textToolResult(text, details?)`
- `createRunLog(cwd)` / `appendRunLog(log, chunk)` / `saveRunLog(log, options)` / `listRunLogs(dir)`
- `parseChecklistLine(line)` / `extractChecklist(text)` / `stripChecklistLines(text)` / `countChecklistProgress(textOrItems)`
- `expandTilde(input)` / `resolveUserPath(input, cwd?)` / `safeResolveInside(base, ref)` / `samePath(a, b)` / `formatUserPath(path)`
- `createExtensionWorkingIndicator(ctx, initialMessage, options?)`
- `withExtensionWorkingIndicator(ctx, initialMessage, run, options?)`
- `appendDisplayChunk(lines, chunk)` / `outputLinesFromDisplay(lines)` / `formatElapsed(startMs)`
- `createLocalWikiEngine(config)`
- `@firstpick/pi-utils/resource-management`: resource normalization, scope resolution, model profiles, and locked shared defaults
- `@firstpick/pi-utils/scoped-resource-command`: shared Session, Global, and Model command flow
- `@firstpick/pi-utils/tui-resource-selector`: searchable multi-resource selector with caller-supplied display labels, discovery values, and selected-item descriptions
- `@firstpick/pi-utils/tui-setup-option-selector`: setup-menu navigation that distinguishes Back from immediate exit
- `@firstpick/pi-utils/tui-model-profile-selector`: searchable exact-model profile picker

`scoped-resource-command` keeps resource names as persistence identifiers. Callers may return separate `getResourcePresentation()` entries with `label`, `discovery`, or `description` fields. The TUI selector renders name, discovery, and status columns, includes presentation text in search, and shows the selected description without changing saved resource names.

`resource-management` exports `isT3ResourceProfileContext(ctx, env = process.env, pid = process.pid)`. It accepts only RPC mode with the exact marker `T3_PI_RESOURCE_PROFILES=t3-v1:<pid>`. The injected T3 extension binds `t3-v1` to its own PID before `session_start`; consumers never adopt an unbound request. This keeps inherited ownership from leaking to child processes. It does not alter the canonical defaults reader, scope resolver, branch directive or storage format. `tests/resource-management.test.mjs` covers marker/mode rejection and a real descendant process with an inherited parent binding.

`createExtensionWorkingIndicator` renders a reusable extension-owned spinner using `ctx.ui.setWidget` plus footer `setStatus`, so it works inside slash-command handlers where Pi's built-in model-streaming working row is not shown.

`createLocalWikiEngine` centralizes local documentation corpus handling for wiki-style extensions: file discovery, Markdown/HTML parsing, section/link extraction, cache freshness, query expansion, search ranking, snippets, page reads, focused extracts, related links, and status payloads.

## Tool result compatibility

`TextToolResult` requires a `details` property to match Pi's `AgentToolResult` contract. `textToolResult()` returns `details: undefined` when no structured data is supplied, rather than omitting the property. `jsonToolResult()` retains the original payload as its details. `tests/reusable-utils.test.mjs` verifies explicit undefined, null, error flags, and JSON payload identity.

## Resource selector search

For ordinary queries, `TuiResourceSelectorComponent.filterResources()` uses native Pi TUI `fuzzyFilter` over three cumulative field groups: name/display label, then discovery/source, then description. Each pass appends its matches in native fuzzy-score order and removes them from subsequent passes. Priority is strict, not a weighted score bonus. Multi-term queries can span fields; the earliest group that matches the whole query determines priority. The final group uses the original concatenated search text, preserving the existing match set. Native stable ties preserve caller order, and blank queries restore that order. Selection and persistence continue using resource names, not display labels or ranked positions.

`getSortPreference()` recognizes only whole queries `enabled`, `disabled`, `auto`, and `Pi built-in` after case folding, trimming, and whitespace collapsing. Only the OMP adapter supplies the additional Discovery sort value `OMP built-in`. Pi retains its four existing keywords; an ordinary Pi search for `OMP built-in` limits bulk actions to matching resources. Status preferences use the live enabled-name set; Discovery preferences compare normalized exact Discovery values. These modes bypass fuzzy filtering and stably sort a copy of all resource names with matching rows first. They never hide a row or change persistence. The footer advertises sort-only mode and its all-row bulk-action scope. Enter passes the toggled name to `refresh()` so selection follows that identity when status sorting moves it.

Run `npm test --prefix pi-utils` from the repository root. `tests/tui-resource-selector.test.mjs` covers strict field priority, display labels, case folding, multi-term and slash queries, unchanged ordinary-search match sets, native within-group ordering, stable ties, blank searches, and bulk/save behavior. Keyword tests cover exact column matching despite misleading names/descriptions, normalized whitespace, stable all-row sorting, unmatched preferences, empty lists, partial and mixed queries, live toggling with identity-preserving selection, and all-row bulk actions.

## OMP entry points

Version 0.3.3 adds explicit host entries. Do not rewrite every import in an extension. Keep pure utility and resource-management imports; change only UI-bound entries for OMP:

```ts
import { registerScopedResourceCommand } from "@firstpick/pi-utils/omp/scoped-resource-command";
import { selectTuiResources } from "@firstpick/pi-utils/omp/tui-resource-selector";
import { selectTuiModelProfile } from "@firstpick/pi-utils/omp/tui-model-profile-selector";
import { selectTuiSetupOption } from "@firstpick/pi-utils/omp/tui-setup-option-selector";
```

The corresponding entries without `/omp` remain Pi integrations. Setup-option selection now also has a public Pi subpath. An extension supporting both hosts can provide separate host entry points with shared domain logic. Consumers using these additions must declare at least `@firstpick/pi-utils@^0.3.3` and release a new version.

The OMP entries target the [19.2.1 custom-UI contract](https://github.com/can1357/oh-my-pi/blob/v19.2.1/docs/tui.md). That host explicitly rejects old Pi TUI components. The implementation uses OMP `UiNode` pickers, signals, native picker navigation and native field editing. It never imports Pi's TUI or instantiates a second host runtime. The peer dependencies are optional so npm does not install the other host automatically; the selected host must provide its own libraries.

`selectTuiSetupOption(ctx, {title, options})` resolves to the selected string, `undefined` for Back or `null` for Close. `selectTuiResources(ctx, config)` accepts the same `resources`, `enabledResourceNames`, `resourcePresentation`, `title` and `subtitle` as Pi. It returns resource names in caller order only on explicit save. `[]` is a valid saved result; `undefined` and `null` discard the draft. `selectTuiModelProfile(ctx, config)` accepts `models`, `activeModelKey`, `configuredModelKeys`, `title` and `subtitle`, and returns the original selected model object or the same cancellation values. Model keys are `provider + "\0" + id`.

`createTuiSetupOptionSelector`, `createTuiResourceSelector` and `createTuiModelProfileSelector` are also exported from the OMP selector entries. They accept `config, theme, callbacks` and return native OMP nodes, not Pi `Container` instances. Setup callbacks are `onSelect`, `onBack`, `onExit`; resource callbacks are `onSave`, `onCancel`, optional `onExit`; model callbacks are `onSelect`, `onCancel`, optional `onExit`. Async wrappers own completion through `ctx.ui.custom`. The shared scoped command checks `ctx.mode === "tui"` because RPC UI cannot mount a custom picker.

`src/scoped-resource-command-core.mjs` owns the scope workflow and persistence, with host selectors and display name supplied by the two thin entries. `src/resource-selector-search.mjs` owns field priority and sort-only queries; each host supplies its native fuzzy matcher. OMP's model/resource state lives inside each picker. Search editing delegates to OMP's native field widget, with bounded per-picker undo history. Resource drafts never write storage. Saving goes through the existing settings lock and preserves unavailable selected names.

Root exports are host-neutral except the explicitly Pi-oriented path defaults and optional Pi export-backed estimate. `PI_CODING_AGENT_DIR` must be set when a consumer wants OMP agent paths; OMP settings use YAML and must be managed through its own settings APIs. This change does not redirect Pi settings writers to OMP configuration files. The shared `resource-management` defaults file remains Pi/WebUI's file deliberately; use `PI_WEBUI_SETTINGS_FILE` for isolation.

## Host verification

Run from the repository root through the host's build launcher when installed:

```bash
t3-build python dev/omp/verify-utils.py \
  --pi-node-modules /path/to/existing/pi/node_modules \
  --out reports/omp-readiness/screenshots/pi-utils/checks
```

This runs the existing seven Pi suites from a temporary copied dependency graph. It observes the old UI import failure in an unchanged temporary copy of `pi-extension-tools`, then changes only that copy's scoped-command import and loads it with the modified utilities in the installed standalone OMP. `tests/omp-host.test.ts` is an OMP extension test: it exercises actual bundled native nodes and widgets, key remaps, search and paste, toggles, explicit saves, cancellation, model identity, session entries and real locked global persistence. Results and process exit codes are recorded. The check also runs a package dry run. No shared `node_modules` or live host state is changed.

For a real interactive consumer capture:

```bash
t3-build python dev/omp/capture-utils.py \
  --out reports/omp-readiness/screenshots/pi-utils
```

The script uses a fresh home and workspace, skips onboarding in that disposable home, opens the copied consumer command as `/fixture-tools`, avoids OMP's built-in `/tools` name, disables the draft list, searches for and enables `read`, saves, and verifies both the real active tool list and branch entry. OMP's ambient `report_issue` tool remains active by host design; the saved configurable selection contains only `read`. It records actual PTY bytes at scope, draft and saved states, plus commands, input events, hashes, paths and exit codes. No model credentials or provider requests are needed.

Use `dev/omp/render-terminal.mjs` to replay those bytes with xterm.js 6.0.0 and take screenshots with existing Playwright and headless Chromium. Renderer arguments and provenance details are in [the tooling guide](../dev/omp/README.md). Screenshots prove the captured interaction, not live-provider behavior or every downstream extension's compatibility.
