# Technical reference: Brave Search for Pi and OMP

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Requirements and installation

You need a Brave Search API subscription and Node.js 22.19 or later for Pi. Linux verification covers Pi 1.6.0 and OMP 19.2.1. Other platforms and host versions have not been verified. OMP provides its own runtime.

```bash
pi install npm:@firstpick/pi-extension-brave-search
```

For OMP:

```bash
omp plugin install npm:@firstpick/pi-extension-brave-search
```

Start a fresh session after installation. Both hosts provide the same commands and search behavior. OMP normally exposes the search tool through its tool-command transport, which the assistant calls via `bash`. Disabling OMP's `tools.commands` setting exposes it as a direct tool instead. Interactive setup requires the terminal UI. In noninteractive modes, configure the key before starting.

## Key resolution and storage

The first nonempty key wins:

1. `BRAVE_SEARCH_API_KEY` in the process environment.
2. `.env` in the current working directory.
3. `$PI_CODING_AGENT_DIR/.env`, or `~/.pi/agent/.env` when that override is unset.

OMP deliberately shares these Pi/WebUI locations. It does not use the OMP profile directory for Brave settings. This lets both hosts reuse a key, but a workspace key applies to any host using that workspace. `PI_CODING_AGENT_DIR` can select a separate user settings directory. Setup writes plain text and also updates the current process environment. It does not replace an already resolved key. To change one, remove or update the source reported by `/brave-search-status`.

In OMP 19.2.1, `PI_CODING_AGENT_DIR` also redirects OMP's own agent directory, including configuration, models and sessions. Set it only when you intend to relocate that host state as well as Brave's `.env` file.

Keep these files private and exclude workspace `.env` files from version control. Prompts for key entry use the host's ordinary input field, so avoid screen sharing while entering a real key. Status messages show the source and path, never the key. Brave receives queries and requested filters; results and search text can also appear in host sessions and logs.

## Commands

- `/brave-search-status` reports whether a key is configured and which source won.
- `/brave-search-setup` offers setup when no key is configured. Declining or cancelling either input or save location writes nothing.
- `/brave-search-results` shows and adjusts the default number of web results. Cancel leaves it unchanged. Noninteger input is rejected; integer values outside 1–20 are clamped. Counts of 16 or more produce a warning.

`BRAVE_SEARCH_RESULT_COUNT` uses process environment, workspace `.env`, then user `.env` precedence. The default is 5. Invalid saved values fall back to 5; integer values are clamped to 1–20. Saving through the command writes to the workspace when its `.env` contains a Brave key, otherwise to the shared user `.env`, and updates the current process.

## Search options and output

Ask the assistant to use `brave_search` with a query. Optional controls are `count` from 1 to 20, `country`, `search_lang`, `freshness`, `safesearch`, `result_filter`, `extra_snippets`, `spellcheck`, `text_decorations`, and a list of `goggles`.

For example, ask for Swiss results in German, limited to the past week, with `country=CH`, `search_lang=de`, and `freshness=pw`. `safesearch` accepts Brave's modes such as `off`, `moderate`, and `strict`. `result_filter` accepts a comma-separated list such as `web,news,videos`; other supported result types are `faq`, `discussions`, `infobox`, and `locations`. Brave applies `count` only to web results, so the combined result total may exceed it or be lower than requested.

Text decorations default to false. Extra snippets and spellcheck are passed when requested. Results preserve order within each type, with web results first, followed by news, videos, FAQ, discussions, infobox and locations. Repeated URLs with common tracking parameters or fragments are combined, keeping the first result. Output includes source URLs, snippets, age when provided, and duplicate counts. Text is limited to 2,000 lines or 50 KiB with a truncation notice. Structured result details remain available to the host.

Overlapping requests run one at a time, with a 1.1-second pause after every attempt, including errors. Cancellation reaches the active request; queued cancelled requests settle when their turn arrives and still observe spacing. There is no additional request timeout or automatic retry.

## Troubleshooting

If search reports a missing key, check `/brave-search-status` in the same working directory and process environment, then run setup. An environment key overrides files, including after interactive setup. Restart after editing files when an older key remains in the process environment.

An HTTP error reports Brave's status and response text. Check your subscription and quota. An empty response means no results matched; broaden the query or filters. A truncated response calls for a narrower query or fewer results.

The tool header uses each host's native terminal rendering. OMP also shows result and error text in its native cards, with a 12-line preview. Use Ctrl+O to expand the complete text. Other OMP frontends and noninteractive setup dialogs were not verified.
