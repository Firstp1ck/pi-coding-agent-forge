# Development guide: Session Titles

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

Use Node.js 26.15.1 or newer and a running Pi Roam for interactive checks. From this package directory:

```sh
npm ci
npm run check
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm test
CHROMIUM_BIN=/usr/bin/chromium npm run screenshots
```

The development lockfile uses the public Pi Roam 1.12.0 SDK. Runtime Pi Roam supplies its own host packages. To live-link the checkout rather than install a copy, follow the [Forge development sync instructions](../DEVELOPMENT.md#pi-roam-plugin-development). To inspect exactly what npm will ship, run `npm pack --dry-run` from the package directory.

The worker follows every page of the fork-aware main history, including turns before the chat model’s last compaction. It uses one title request. The transcript is limited to 24,000 UTF-16 code units or one third of the model’s context window after reserving 1,024 tokens, whichever is smaller. When the transcript exceeds that budget, the worker shares the space among turns or samples evenly across the timeline.

The tests cover history pagination, the transcript budget and privacy filters. Browser tests exercise model selection, chronological request text and preview-before-rename in a disposable Pi.
