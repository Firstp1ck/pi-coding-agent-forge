# Development guide: Overview

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

Use Node.js 26.15.1 or newer and a running Pi Roam for interactive checks. From this package directory:

```sh
npm ci
npm run check
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm test
CHROMIUM_BIN=/usr/bin/chromium npm run screenshots
```

The development lockfile uses the public Pi Roam 1.12.0 SDK. Runtime Pi Roam supplies its own host packages. To live-link the checkout rather than install a copy, follow the [Forge development sync instructions](../DEVELOPMENT.md#pi-roam-plugin-development). To inspect exactly what npm will ship, run `npm pack --dry-run` from the package directory.

Tests that open a terminal run only in a sandbox, since a terminal in a test is a real one. The others leave the machine without a shell for scripts, which also tests the background runs:

```sh
CHROMIUM_BIN=/usr/bin/chromium npm run test:terminal
```

`runScript` asks the session worker for a terminal first (`script-terminal.ts`, `run-script.ts`) and falls back to `scripts.ts`. `terminal.ts` is the same file as in Message Actions, whose [development guide](../pi-roam-message-actions/DEVELOPMENT.md) says what it relies on. Change both; a test compares them.

Browser tests use a throwaway Pi. The overlay finds the transcript by `data-transcript`, which is outside Pi Roam’s plugin API. If that marker changes, the overlay may stop working; the side tab is independent.

For commit drafts, the Overview server checks session Configure and machine Use, reads Git without staging, and calls a server-only object on the session worker. The worker uses the chosen session provider’s revision-bound definition on Pi Roam 1.10 and sends one request without tools or prompt caching. The browser gets the draft, not the patch or provider credentials. Draft collection checks Git attributes before reading a patch when clean filters are configured and rejects configured partial clones. The browser sends a nonblank message directly to the commit action. A blank submission calls the draft action first, then the commit action with the generated message and the original branch and HEAD. A draft error never triggers the commit action. If Git fails after generation, the form keeps the message for review or retry without another model request. The server compares the checkout before and after committing and inspects the porcelain push result for the branch it meant to send. This is a best-effort check, not a lock against another Git client. The browser fixture uses a loopback model endpoint and local bare Git remotes.
