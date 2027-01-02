# Development guide: Benchmark Guard

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

Use Node.js 26.15.1 or newer and a running Pi Roam for interactive checks. From this package directory:

```sh
npm ci
npm run check
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm test
CHROMIUM_BIN=/usr/bin/chromium npm run screenshots
```

The development lockfile uses the public Pi Roam 1.12.0 SDK. Runtime Pi Roam supplies its own host packages. To live-link the checkout rather than install a copy, follow the [Forge development sync instructions](../DEVELOPMENT.md#pi-roam-plugin-development). To inspect exactly what npm will ship, run `npm pack --dry-run` from the package directory.

A task memo binds the verdict to the proposal, reviewer model and profile on replay. Worker tests use a fake judge; a separate test exercises the real CLI against a loopback simulation. No live model accuracy or billing is tested. `tests/settings.test.ts` opens the settings in Chromium; without the two variables above it is skipped. The worker fixture adapts Pi Roam’s `docs/recipes/rc-approvals` example.
