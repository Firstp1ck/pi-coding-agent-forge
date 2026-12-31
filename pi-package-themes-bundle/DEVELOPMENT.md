# Development guide: Theme bundle for Pi and OMP

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Host contracts

`themes/` remains the canonical Pi palette source. `pi.themes: ["./themes"]` and every existing Pi color remain unchanged. Pi rejects unknown color tokens, so adding OMP-only tokens there would break Pi. Pi 1.6.0's native validator is `dist/modes/interactive/theme/theme-schema.js`; Pi themes keep the `https://pi.dev/schemas/theme.schema.json` reference.

OMP v19.2.1's actual validator is `packages/tui/src/theme/schema.ts`. Its plugin manifest has no theme resource field, and returned extension `themePaths` are not wired into the native theme loader. Native discovery scans the active agent's custom-theme directory. Built-ins win name collisions. Therefore this package ships generated, prefixed palettes and an explicit installer instead of an ineffective `omp.themes` manifest or an extension that modifies user storage at startup.

`scripts/generate-omp-themes.mjs` builds `omp-themes/` from the Pi files. OMP names and filenames have the `firstpick-` prefix. The generator removes the Pi schema reference because OMP 19.2.1 supplies its validator as TypeScript, not a published JSON schema at the old built-in theme URL.

The additional OMP colors preserve semantic roles: Python input uses warning, aside input uses accent, Git state uses success/warning/diff colors, paths use accent, model labels use syntax-keyword color, and separators use muted borders. Spend and context use subdued colors. Terminal foreground comes from user-message text; background, chrome, and widgets come from existing page, user-message, and selection backgrounds. No arbitrary colors are added.

`scripts/install-omp-themes.mjs` is the published `firstpick-omp-themes` executable. It preflights every destination, accepts identical regular files, refuses different files and all symlinks, and copies missing files with exclusive creation. It never writes host settings. A failure during the copy phase may leave some palettes installed; retry is idempotent. There are no runtime or first-party dependencies to update.

## Pi Roam copy

`pi-roam-themes/src/palettes.ts` is generated from `themes/`. After a change here, run `npm run generate` in `pi-roam-themes`. Its check fails while the two differ.

## WebUI metadata

Native Pi `export` fields remain limited to `pageBg`, `cardBg`, and `infoBg`. `webui-backgrounds.json` stores Catppuccin Mocha and Matrix background-image metadata outside native theme directories. WebUI merges only its supported background fields; native theme files remain schema-only.

## Checks

From this package directory:

```bash
npm run generate:omp
npm test
PI_AGENT_ROOT=/path/to/pi-1.6.0 OMP_SOURCE_ROOT=/path/to/oh-my-pi-v19.2.1 npm run test:hosts
npm pack --dry-run --json
```

On hosts with a resource limiter, run these through it. Use NVMe scratch for isolated installs and captures.

The default tests check generated catalog parity, all original Pi palettes through WebUI's shared contract, WebUI metadata, installation of all sixteen files, retry behavior, and conflict/symlink preservation. `test:hosts` loads the actual versioned Pi and OMP validators, checks all sixteen palettes, reproduces the baseline OMP rejection, checks variable references, and verifies every original Pi color is preserved in the OMP version. It requires the stated host versions and fails when their paths are missing. For host upgrades, update the version gates only after inspecting the changed contracts.

Native discovery and rendering need a separate integration run. Pack the package, install its executable into an empty prefix, use a disposable OMP home and workspace, and install palettes into that home's custom-theme directory. In interactive OMP, check `ctx.ui.getAllThemes()` paths, load and switch each theme with `ctx.ui.getTheme()` and `ctx.ui.setTheme()`, and record actual terminal output. Replay preserved PTY bytes through a terminal emulator for headless PNG capture. A passing schema check alone does not prove discovery or rendering. Never use live authentication, settings, or session stores for this check.

When changing WebUI catalog integration, also run WebUI's `tests/theme-contract.test.mjs` and `tests/http-endpoints-harness.test.mjs`.
