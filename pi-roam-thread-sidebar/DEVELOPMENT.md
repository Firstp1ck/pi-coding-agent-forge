# Development guide: Thread Sidebar

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

Use Node.js 26.15.1 or newer and a running Pi Roam for interactive checks. From this package directory:

```sh
npm ci
npm run check
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm test
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm run screenshots
```

The development lockfile uses the public Pi Roam 1.12.0 SDK. Runtime Pi Roam supplies its own host packages. To live-link the checkout rather than install a copy, follow the [Forge development sync instructions](../DEVELOPMENT.md#pi-roam-plugin-development). To inspect exactly what npm will ship, run `npm pack --dry-run` from the package directory.

## Upgrading Pi Roam

The list, the foot, the lists' data and settling use documented extension points. The styling and the hidden project folders rely on `data-coding-*` markers in the sidebar's markup, which Pi's docs don't promise. The lists also read Pi's own pin mark, `pi.coding.pinned`.

The footer's layers button writes the same host visibility setting as Pi's commands and leaves the plugin's view unchanged. In the flat layout, CSS hides native workspace rows (`data-coding-item-of`) but keeps the root's content items and things group in the Places section. Archive has an independent visibility rule because Pi Roam 1.10 nests it there and newer Pi Roam gives it a separate section. The German browser regression checks that the commands and button reveal real content without remounting the filtered thread list.

Drafts depend on Pi's markup most of all, as Pi has no contract for them. They were made for 1.10.0: `data-composer-field`, `data-message`, `data-coding-start-composer`, `data-coding-session`, `data-coding-view` and the editor's `data-chip-*`, and the address `~new/<place>`. If Pi renames the first four, drafts stop showing and the rest of the sidebar goes on. Run the tests after an upgrade.

Tests use made-up sessions and no live model. The browser tests need both variables above. See the [original verification](docs/verification.md) for earlier upgrade, rollback and browser checks.
