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
- `@firstpick/pi-utils/usage-limits`: what is left of a person's subscriptions ([below](#usage-limits)); also `/ask`, `/sign-in`, `/types` and `/windows`
- `@firstpick/pi-utils/resource-management`: resource normalization, scope resolution, model profiles, and locked shared defaults
- `@firstpick/pi-utils/scoped-resource-command`: shared Session, Global, and Model command flow
- `@firstpick/pi-utils/tui-resource-selector`: searchable multi-resource selector with caller-supplied display labels, discovery values, and selected-item descriptions
- `@firstpick/pi-utils/tui-setup-option-selector`: setup-menu navigation that distinguishes Back from immediate exit
- `@firstpick/pi-utils/tui-model-profile-selector`: searchable exact-model profile picker

`scoped-resource-command` keeps resource names as persistence identifiers. Callers may return separate `getResourcePresentation()` entries with `label`, `discovery`, or `description` fields. The TUI selector renders name, discovery, and status columns, includes presentation text in search, and shows the selected description without changing saved resource names.

`resource-management` exports `isT3ResourceProfileContext(ctx, env = process.env, pid = process.pid)`. It accepts only RPC mode with the exact marker `T3_PI_RESOURCE_PROFILES=t3-v1:<pid>`. The injected T3 extension binds `t3-v1` to its own PID before `session_start`; consumers never adopt an unbound request. This keeps inherited ownership from leaking to child processes. It does not alter the canonical defaults reader, scope resolver, branch directive or storage format. `tests/resource-management.test.mjs` covers marker/mode rejection and a real descendant process with an inherited parent binding.

`createExtensionWorkingIndicator` renders a reusable extension-owned spinner using `ctx.ui.setWidget` plus footer `setStatus`, so it works inside slash-command handlers where Pi's built-in model-streaming working row is not shown.

`createLocalWikiEngine` centralizes local documentation corpus handling for wiki-style extensions: file discovery, Markdown/HTML parsing, section/link extraction, cache freshness, query expansion, search ranking, snippets, page reads, focused extracts, related links, and status payloads.

## Usage limits

`@firstpick/pi-utils/usage-limits` reads what is left of a person's Claude, Codex, Antigravity and Google AI subscriptions. The Pi Roam plugins [Overview](../pi-roam-overview/DEVELOPMENT.md#usage-limits) and [Usage](../pi-roam-usage/DEVELOPMENT.md) use it. It imports no host, isn't part of the package root, and needs Node.js.

```ts
import { usageMachine, usageReadings } from "@firstpick/pi-utils/usage-limits";

// One for all readers of a server: it shares requests and keeps what it knows.
const read = usageReadings();
const answer = await read(
	{ machine: id, provider: "claude", host: usageMachine(host, tools), store },
	{ signal, since, fresh: false },
);
```

| File | What |
| --- | --- |
| `readings.mts` | what is kept by machine and provider, when to ask again, one request at a time |
| `sign-in.mts` | reads and renews the sign-ins; answers a token and an `account` (a hash), or why there is none |
| `ask.mts` | one request to each provider, and its answer as windows |
| `snapshot.mts` | the limits Claude Code last read itself, from `~/.claude.json` |
| `machine.mts` | files, commands and requests on a machine, made of a host's environment and contexts |
| `stored.mts` | readings as one text, for a store without a schema for them |
| `windows.mts` | which kept windows haven't ended. A page imports this subpath, and `types`, alone: the others need Node |

The files are `.mts` because Pi Roam's test loader strips the types of a package under `node_modules` only there or with `"type": "module"`, which this package doesn't have.

The caller decides who may read, and asks again after a read whether that still holds. Its store must write nothing for a sign-in nobody allows any more: an answer can come after the last person stopped it. An answer is `ready` with `at`, or `unavailable`. `why` and `failed` are English words, `code` says the same for a host with words of its own. `next` is when the provider is asked again, left out where only the person can help.

| Provider | Asked | An answer stands | With `fresh` |
| --- | --- | --- | --- |
| `claude` | `api.anthropic.com/api/oauth/usage` | 5 min | 1 min |
| `codex` | `chatgpt.com/backend-api/wham/usage` | 1 min | 10 s |
| `antigravity` | `agy usage --json`, 1.5.22 or newer | 1 min | 10 s |
| `google` | `v1alpha:getUsagePerUserQuota`, by the caller's `ask` (`askGooglePlan`) | 2 min | 10 s |

The minutes are 5 s less, or every other read of a page that looks each minute would find the old one. `fresh` is for a person who presses a button; it never shortens a wait after a failure.

Measured on 2027-01-01 with one account, while Claude Code asked beside: of eight requests to Anthropic a minute apart two were answered, and two 4 s apart got a 200 and a 429. Each 429 had `Retry-After: 0`. What the limit counts by isn't known.

`~/.claude.json` is undocumented (Claude Code 2.1.358 writes `cachedUsageUtilization` with the endpoint's body, `fetchedAtMs` and `accountUuid`). It is looked at when the kept numbers are no longer fresh, at most once a minute, and read only if its time changed. The snapshot names no organization, so it counts only if `oauthAccount` in the same file is the sign-in's account and organization, and if it is newer than `from`, when the plugin last saw another account there. `from` is stored for a week in a row without an account: no numbers from before it are still running then. A change nobody saw can't be told. Readers share one look, and the sign-in is read again after it, as after a request.

Everything is kept by `account`: Claude's account and organization ids, or ChatGPT's workspace id and the token's `sub`, else the token itself. Antigravity and a Google AI plan tell no account, so all of theirs look the same: numbers can outlive a change of it until the next answer. Antigravity's go as soon as it says that nobody is signed in. Each read looks into the sign-in's file first, also for a kept answer, and again after a request; if the account or a refused token changed meanwhile, it starts over. Looks are numbered, so a slow one can't undo what a later one found. Of an account that is no longer signed in only its wait stays, and an answer asked for before it left isn't kept. A file that can't be read, or an expired sign-in of the same account, keeps the numbers. A wait is looked at before a renewal too, because Codex asks for the limits itself as it renews. `Retry-After: 0` counts as none given. An answer that names none of the known fields is a failure, not "no limits". `usage-readings.test.ts` covers this with a mocked clock, `usage-restart.test.ts` in Overview the restart with a real database.

Google leaves `remainingPercentage` out of some answers. That counts as unknown, never as a used-up allowance. The endpoint gives a reset time without a window length; a 30-day month is used for pace display.

### Renewing the sign-ins

When `claudeAiOauth.expiresAt` is past, `sign-in.mts` starts `claude auth status --json`, waits for it and reads the file again: the command exits 0 for a failed renewal too, so only the file tells. Nothing here sends the refresh token or writes the file.

Checked with Claude Code 2.1.358 against a stand-in server, in a home of its own without a network: the command sends one request to the token endpoint and one to the profile endpoint, none to a model, starts no hooks, `apiKeyHelper` or MCP servers of user or project settings, and gives up on a silent token endpoint after about 8 seconds. Two at once share one token request through Claude Code's own lock. When the issuer refuses the refresh token, Claude Code empties the sign-in itself. The variables the launch unsets each kept it from the file's sign-in, except the two `ANTHROPIC_` ones, which are unset to be safe. None of this is promised by Claude Code's help, so check it again if renewals start to fail.

**Nothing may kill that `claude`.** Killed between the issuer's answer and its write, it loses the new refresh token, and the person has to sign in again. An environment kills a command that times out or whose connection closes: `NodeExecutionEnv` its process group, a pi-env daemon its whole session, so `nohup` or a process group of its own (`set -m`) is not enough. `claude` therefore gets a session of its own through `setsid`, or perl's `POSIX::setsid` where that is missing (macOS), and isn't started without either. Only the wait for it can end early. A shutdown of the machine can still hit it, as any `claude`, and so can stopping the Pi or pi-env service where systemd stops everything the service started (`KillMode=control-group`).

Codex has no command that only renews. `codex app-server` renews an expired token before it answers `account/rateLimits/read`, so it is sent `initialize`, `initialized` and that request, its input is held until `auth.json` changed (at most about 15 s) and what it says is dropped. The token's `exp` tells whether it expired; one without is taken as valid. Checked with Codex 0.180.0 against a stand-in server, in a home of its own: it sends one request to the token endpoint, and when its input ends before the answer it finishes the renewal first, then exits. `account/read` with `refreshToken` would renew twice. Two at once both send the same refresh token (Codex has no lock around it as Claude Code does), so the script first makes the folder `~/.codex/.pi-roam-renewing`, removed once Codex exits, and waits for whoever has made it before. One left by a crash counts for 10 minutes. A `codex` the person runs in that moment isn't seen. Each start also asks for plugins and the account and sends telemetry, which is why the limits themselves are asked for directly and Codex runs only to renew.

Readers share an attempt by machine, and it starts only while one of them is still there. Answers about the sign-in never enter the usage cache; the waits after failures are in `sign-in.mts` and end with a valid sign-in in the file. `usage-renewal.test.ts` in Overview covers this with a stand-in `claude`, on Node's environment and on a real pi-env daemon, and with a stand-in `codex` on Node's.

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
python dev/omp/verify-utils.py \
  --pi-node-modules /path/to/existing/pi/node_modules \
  --out reports/omp-readiness/screenshots/pi-utils/checks
```

This runs the existing seven Pi suites from a temporary copied dependency graph. It observes the old UI import failure in an unchanged temporary copy of `pi-extension-tools`, then changes only that copy's scoped-command import and loads it with the modified utilities in the installed standalone OMP. `tests/omp-host.test.ts` is an OMP extension test: it exercises actual bundled native nodes and widgets, key remaps, search and paste, toggles, explicit saves, cancellation, model identity, session entries and real locked global persistence. Results and process exit codes are recorded. The check also runs a package dry run. No shared `node_modules` or live host state is changed.

For a real interactive consumer capture:

```bash
python dev/omp/capture-utils.py \
  --out reports/omp-readiness/screenshots/pi-utils
```

The script uses a fresh home and workspace, skips onboarding in that disposable home, opens the copied consumer command as `/fixture-tools`, avoids OMP's built-in `/tools` name, disables the draft list, searches for and enables `read`, saves, and verifies both the real active tool list and branch entry. OMP's ambient `report_issue` tool remains active by host design; the saved configurable selection contains only `read`. It records actual PTY bytes at scope, draft and saved states, plus commands, input events, hashes, paths and exit codes. No model credentials or provider requests are needed.

Use `dev/omp/render-terminal.mjs` to replay those bytes with xterm.js 6.0.0 and take screenshots with existing Playwright and headless Chromium. Renderer arguments and provenance details are in [the tooling guide](../dev/omp/README.md). Screenshots prove the captured interaction, not live-provider behavior or every downstream extension's compatibility.
