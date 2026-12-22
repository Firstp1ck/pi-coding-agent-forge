# Development guide: Stats for Pi and OMP

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Preserved implementation and format details

Token and cost analytics for Pi session history.

![Token stats dashboard](https://unpkg.com/@firstpick/pi-extension-stats/images/stats_v0.1.2.png)

## What it does

- Parses local Pi session `.jsonl` files for the current workspace.
- Aggregates usage by the machine's local calendar day.
- Displays compact daily token bars and cost bars with totals.
- Shows input/output/cache breakdown, estimated initial prompt input (`PI: X tok`) with source split-up, cached-input token share, cost burn rate, and top model usage.
- Highlights highest-cost day, projected 30-day cost, scoped session averages, recent-vs-prior spend, most expensive sessions, and model/session cost concentration.

## Install

```bash
pi install npm:@firstpick/pi-extension-stats
```

## Configuration

No required configuration.

## Commands

- `/stats [days|all]` — show token usage dashboard (default: last 14 days).
- `/stats tokens` — show current context token breakdown by source/type.
- `/stats-pi` — show export-backed estimated initial prompt input token breakdown. It creates a temporary Pi HTML export, decodes its embedded session data, then counts Pi's system prompt text, active provider-level tool schemas, framing overhead, and optional historical calibration (falling back to live context data if export is unavailable).
- `/stats-pi detailed` — add a concise detail view of the exported initial prompt snapshot: active tool schemas, available-tool prompt entries, skills, context files, metadata, and estimate components.
- `/calibrate` — send a fixed probe prompt in the unused current branch, or start an isolated calibration session when conversation context exists, then update `/stats-pi` and the footer `PI: X tok` estimate from the first assistant response usage. `/calibrate current` reuses the current branch if it already has a suitable first-turn usage sample without sending a probe.
- `/stats-last [days|all]` — show non-zero daily usage graph.
- `/stats-most-expense [days|all]` — show most expensive sessions.
- `/stats-model-compare [days|all]` — show model token/cost comparison.
- `/stats-cost-trend [days|all]` — show cost trend and projections.
- `/stats-cache [days|all]` — show cached-input share and token mix. Cached-input share is `cacheRead / (input + cacheRead + cacheWrite)`; it is not a request-level cache hit rate or a monetary savings estimate.

## Pi 1.2 custom-message starts

`before_agent_start` refreshes structured prompt options for user and custom runs. Custom starts clear pending first-user calibration because they carry no `prompt` or `images`. Their assistant usage remains part of recorded session totals, but cannot train the user-prompt estimate. `tests/stats-payload.test.mjs` covers both real user calibration and custom starts.

## Prompt input estimate

`/stats-pi` and the `PI: ~X tok` value in `/stats` estimate the full initial model input, not just raw prompt text. `/stats-pi` prefers Pi's own HTML export data for the exact exported system prompt and active tool definitions; it falls back to live context data when a temporary export cannot be produced, so it can still be run before any LLM prompt in a fresh session.

The token calculation is intentionally provider-agnostic:

```text
promptTextTokens = weighted text estimate of the system prompt (from exported session data when available)
toolSchemaTokens = weighted text estimate of active tool definitions JSON (from exported session data when available)
framingTokens = conservative message/request framing allowance
baseEstimate = promptTextTokens + toolSchemaTokens + framingTokens
estimatedInitialInput = baseEstimate × historicalCalibrationMultiplier
```

The historical multiplier is learned opportunistically from future sessions by comparing the pre-call estimate with the provider-reported first assistant `usage.input + usage.cacheRead + usage.cacheWrite` after subtracting the first user prompt estimate. `/calibrate` performs the same calculation on demand by sending a fixed probe prompt in the unused current branch or an isolated session; `/calibrate current` can reuse the current branch once its first assistant response has usage data. Without samples, `/stats-pi` reports an uncalibrated estimate and a conservative range. Provider-reported usage in Pi session JSONL remains the authoritative post-call value.

The version-1 Web UI payload also includes an optional `promptContext` object with independently consumable `initialPrompt`, `snapshot`, and `currentContext` sections. Initial-prompt components are calibrated to sum exactly to the reported estimate. Current-context provider usage remains separate from heuristic character-derived source composition. Structured inventories are deterministic and capped, omit tool parameter schemas and skill locations, and reduce context-file paths to workspace-relative or basename-only display values. Existing `promptEstimate`, `lines.*`, and command text remain available for compatibility.

## Cost coverage metadata

Session-recorded cost remains the source for every aggregate. The extension does not maintain a second provider rate table or rewrite historical values.

For records whose provider is exactly `ollama-cloud`, token-bearing messages with a zero or missing total cost are marked unpriced. The additive version-1 Web UI fields are:

- top-level `costInfo`, with the source, complete or partial status, estimate flag, Ollama Cloud message count, unpriced message count, and one display warning;
- `unpricedMessages` on totals, daily rows, model aggregates, and session aggregates.

Terminal and Web UI formatters display an all-unpriced cost as `unavailable`. Mixed aggregates show their recorded subtotal followed by `recorded + unavailable`. Other providers preserve recorded zero costs because the extension cannot infer whether those models are paid, local, or free.

## Tools

None.

## Example view

```text
/stats 7
Token usage — last 7 days

May 06  in 18k  out 4k   $0.11  ████
May 07  in 42k  out 9k   $0.29  █████████
May 08  in 12k  out 2k   $0.06  ██

Total: 72k input, 15k output, $0.46
Cached-input share: 38%
```

Use it to understand which days, sessions, and models are driving token volume and cost.

## Host separation

`index.ts` is the Pi entry and retains Pi's stable export-backed snapshot service. `omp.ts` is the OMP entry and imports native components and the utility's `/omp/tui-setup-option-selector`. Both call `createStatsExtension` in `stats.ts`, which owns aggregation and version-one payload formatting. Runtime imports in the shared implementation use pure utility subpaths. Pi host types are erased from the OMP path.

Native `getContextUsage()` includes heuristic occupancy. The adapter exposes only its context window through the existing actual-usage fields, leaving actual tokens and percentage null. The existing `lines.tokenBreakdown` carries an explicitly labelled native occupancy estimate. This keeps payload version one and avoids inventing measured input before a response.

The OMP context adapter joins a copy of prompt blocks only for estimation. It never returns a prompt replacement to a hook. Source rows retain each block's character count. Native skill inventory uses the admitted `getActiveSkills()` catalog filtered against the actual `<skills>` section, including OMP's standard list and custom-prompt XML form. Native context paths come from `<file path="...">` elements, with no filesystem rediscovery. Resource counts are inventory, not separate token attribution inside a block.

After the idle check, `/calibrate` inspects `sessionManager.getBranch()`. Any `message`, `custom_message`, `compaction`, or `branch_summary` entry requires isolation; metadata and extension-state entries do not. An unused branch calls `pi.sendUserMessage` directly before host-specific session creation, preserving session identity, model, and thinking level, including under `--no-session`. It uses the existing first-response measurement hooks. `tests/stats-calibration.test.mjs` covers empty and metadata-only branches, abandoned history, both host routes, existing context without successful usage, busy agents, failed sends, cancellation, non-sending aliases, and recording the sample.

Isolated OMP calibration uses `ctx.newSession({ parentSession, setup })`, records the setup target, checks cancellation and the active target file, and only then calls `pi.sendUserMessage`. Pi retains its supported `withSession` callback. Session start, switch, branch and shutdown invalidate pending calibration and asynchronous snapshots. The native UI passes a lifetime abort signal to both detail panels and the shared chooser, and checks that signal after settlement. Model identity protects automatic calibration; commands read active prompt/tool data on every refresh.

Native callable schemas are converted with their public `toJsonSchema()` method before JSON token estimation or parameter summaries. Pi JSON schemas pass through unchanged. Estimates remain provider-agnostic and do not claim exact wire-token measurements.

The native dashboard renders a picker with wrapped terminal rows, preserving table spacing. The host owns scrolling and resize input. Ctrl+D opens details, Ctrl+V opens the shared native chooser, and Escape closes. No polling, subscriptions or timers survive a panel. Native `/stats` is untouched; the package registers `/firstpick-stats`.

## Isolated local setup

The final archive must include `index.ts`, `omp.ts`, `stats.ts`, all three guides and the original assets. Both `pi` and `omp` manifests declare their own extension entry. Link a disposable copy with dependencies available, using a private HOME and agent directory:

```bash
omp plugin link /absolute/path/to/pi-extension-stats
```

OMP links at user scope across projects. Retain that directory and its local `@firstpick/pi-utils` 0.3.3 dependency, then start a fresh session. This is local verification; publishing Stats must wait for pi-utils 0.3.3 to reach npm. Do not replace a live installation to reproduce a fixture.

## Verification

With a local dependency graph and supported Node type stripping, run:

```bash
npm test
npm pack --ignore-scripts --json
```

On hosts with a resource limiter, prefix checks, packaging, host fixtures and headless rendering with that launcher. Run hosts in an allowlisted private HOME/XDG/agent/workspace and a network namespace containing only loopback. The payload regressions preserve existing version-one fields and add independent fixed-date, cost, cache-share, calibration and lifecycle cases. Real source/archive host evidence is retained separately by the readiness workflow, including failures, provider requests/results, raw PTY output, native command dispatch, archive member byte comparisons and xterm.js 6.0.0 screenshots. Browser integration and model compliance require separate verification.

Native branch invalidation listens to `session_tree` as well as session start/switch/branch, both for modal lifetime and shared pending-measurement state. Real `navigateTree` verification must emit the host event; a synthetic fork event does not cover tree navigation. Before isolated OMP calibration, require the source session file so `--no-session` cannot replace an unsaved conversation. Native context inventory excludes Markdown fenced code before reading file wrappers in repo-rules. OMP embeds context text without escaping file tags, so complete examples inside a fence must not terminate the enclosing instruction file or create phantom resources. Balanced nested file examples remain inside their enclosing file; unmatched standalone opening examples retain the prior closing-boundary behavior. This is a best-effort inventory of unescaped host text, not authoritative source attribution for arbitrary malformed wrapper markup.
