# Development guide: Brave Search for Pi

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Request scheduling

`brave_search` sends requests through one process-local FIFO queue. Each request holds the queue until the API attempt finishes and the 1.1-second spacing interval completes. Failed attempts also observe the interval, and a rejected request does not block later queued work.

Run the focused queue tests with:

```bash
npm test
```

## Example output

```text
brave_search "Brave Search API documentation" (2 results)
 1. Documentation - Brave Search API
 https://api-dashboard.search.brave.com/documentation
 Access billions of web pages with our core search API. Includes local results and rich content enhancements.

 2. Brave Search API | Brave
 https://brave.com/search/api/
 Enterprise-grade Web search API accessing an index of 40+ billion pages.
 Age: 1 month ago
```

## Host entries and shared behavior

`index.ts` retains Pi's `Text` renderer and Pi truncation helpers. `omp.ts` uses OMP's native `jsx("text", ...)` and truncation exports. It supplies both call and result renderers, since a call-only custom renderer suppresses OMP's default result body. `omp-render.ts` bounds collapsed result text to 12 lines and preserves full expanded text. `core.ts` owns registration, key resolution, commands, request construction and result normalization. The OMP boundary uses the compatible command/tool facade, with a narrow type assertion for its different render return type. OMP's second render argument exposes the legacy theme methods used by the shared call header. No Pi UI runtime is loaded from the OMP entry. OMP normally mounts extension tools as schema-derived bash commands. Verification covers that default transport and direct tool calls with `tools.commands=false`, which also exercises the custom native call renderer. Both hosts keep the original 2,000-line and 50-KiB output limits explicitly because OMP defaults to 3,000 lines. Pure `pi-utils` imports use explicit `/paths`, `/env`, `/async` and `/text` exports.

Both entries ship in the archive with the three guides. The package minimum is `pi-utils ^0.3.3`. Local verification uses a parent-checkout archive of that unpublished utility; it does not prove a fresh registry install. Publish the utility before this consumer when release publication is separately authorized.

## API boundary and result contracts

The sole production route is `GET https://api.search.brave.com/res/v1/web/search`, with the key in `X-Subscription-Token`. Query parameters include `q`, `count`, `text_decorations` and the requested optional filters. Repeated Goggles use repeated `goggles` parameters. No endpoint override is exposed.

The response reader visits `results` arrays under `web`, `news`, `videos`, `faq`, `discussions`, `infobox` and `locations` in that order. Canonicalization removes fragments, common tracking parameters, `www.` and trailing nonroot slashes. The first canonical match wins. Details retain the original URL, canonical URL, type, original block index and duplicate count. Text truncation does not discard the structured results in `details`.

Errors preserve HTTP status, status text and body. Active cancellation is passed to `fetch`; queued requests keep their original signal, so an already cancelled signal rejects before a network request is sent. The existing queue retains its post-attempt interval even for cancellations.

## Verification

```bash
npm test
npm run check
npm pack --ignore-scripts
```

Use the host build launcher and disposable HOME, XDG, agent and workspace directories. The search integration test redirects only the exact Brave route to a scripted loopback HTTP server, preserving method, headers, query and cancellation. Any other fetch destination fails. All key markers are synthetic. Assertions cover setup refusal/cancellation, user/workspace saves, key precedence, default count validation and persistence, filters, ordered deduplicated mixed results, snippets, empty/error responses, line truncation and active/queued cancellation with real spacing. Queue tests separately control time and overlapping requests.

Actual host verification must also load both manifests, call the tool through a scripted loopback provider, exercise native setup/status/result-count commands, and inspect source and extracted archive bytes. Unit registration capture alone does not prove native loading, command dispatch or rendering. PTY screenshots must come from actual OMP operation. Linux evidence does not establish non-Linux compatibility or model compliance.
