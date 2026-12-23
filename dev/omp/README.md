# Utility host verification

Contributor tooling for [pi-utils](../../pi-utils/DEVELOPMENT.md). These checks cover its Pi helpers and native OMP selectors using a disposable copy of the real Tools extension.

## Package readiness records

The [readiness ledger](readiness/omp-package-readiness.json) is the inventory used by the evidence audit and screenshot gallery. The [completion record](readiness/omp-readiness-completion.json) documents the November 30, 2026 merge and the final package counts.

The JSON records preserve the paths captured during verification. Look for their JSON files in [readiness/](readiness/) and for the original Markdown contracts in the [pre-archive Git snapshot](https://github.com/Firstp1ck/pi-coding-agent-forge/tree/b9e7a74b20652652c248ee4d33d2a3a96f24c5db/plans/planned).

## Requirements

- Run from the repository root on Linux with Bash, Python 3, Node.js and npm on PATH. The capture uses Unix PTYs and process groups; other platforms are unverified.
- Use Pi 1.6.0's existing dependency graph and the compiled OMP 19.2.1 executable on PATH. The verifier needs the directory containing `@earendil-works/pi-coding-agent` and `@earendil-works/pi-tui`, with their dependencies available. It does not install them.
- Rendering needs an existing `@xterm/xterm` **6.0.0** package, Playwright, headless Chromium and the Noto Sans Mono font. Chromium defaults to `/usr/bin/chromium`; a fourth positional argument overrides it. The renderer rejects other xterm versions.

## Run the checks

Choose the existing dependency locations below. Set `scratch` to a short absolute directory, because a short name avoids Unix socket path limits in browser tooling.

```bash
pi_modules=/absolute/path/to/pi/node_modules
xterm_dir=/absolute/path/to/xterm-6.0.0
playwright_dir=/absolute/path/to/playwright
scratch=/absolute/path/to/scratch
omp_run="$(mktemp -d -p "$scratch" ou.XXXXXX)"
mkdir -p "$omp_run/home"
touch "$omp_run/npm-user.cfg" "$omp_run/npm-global.cfg"
omp_env=(env -i PATH="$PATH" HOME="$omp_run/home"
  XDG_CONFIG_HOME="$omp_run/home/config" XDG_CACHE_HOME="$omp_run/home/cache"
  XDG_DATA_HOME="$omp_run/home/data" XDG_STATE_HOME="$omp_run/home/state"
  TMPDIR="$scratch"
  PYTHONDONTWRITEBYTECODE=1 LANG=C.UTF-8
  TERM=xterm-256color COLORTERM=truecolor
  npm_config_userconfig="$omp_run/npm-user.cfg"
  npm_config_globalconfig="$omp_run/npm-global.cfg")

"${omp_env[@]}" python dev/omp/verify-utils.py \
  --pi-node-modules "$pi_modules" --out "$omp_run/checks"
"${omp_env[@]}" python dev/omp/capture-utils.py \
  --out "$omp_run/capture"
"${omp_env[@]}" node dev/omp/render-terminal.mjs \
  "$omp_run/capture" "$xterm_dir" "$playwright_dir"
```

The verifier requires `--pi-node-modules` and `--out`. It seeds and explicitly selects an offline fixture model in its private agent directory, pointing at an unused loopback port. Its session-start assertions send no model request and need no configured model or credentials. Host failures are reported from stderr before reading the native result. It runs all seven utility suites with Pi's dependencies, checks the expected Pi-only consumer load failure in OMP, then switches only the copied consumer's import and runs the native OMP tests. It also checks package dry-run contents. `checks/verification.json` records scratch, private HOME, commands and exits; stdout/stderr and native assertions remain beside it.

The capture requires `--out`. It changes only the copied consumer's import and command name, using `/fixture-tools` to avoid OMP's built-in `/tools`. It selects Session only, disables the draft list, searches for `read`, enables it and explicitly saves. It asserts the saved branch entry and active tools. OMP's ambient `report_issue` remains active. No model request, credentials or real tool operation is needed.

The renderer takes `OUTPUT_DIR XTERM_PACKAGE_DIR PLAYWRIGHT_PACKAGE_DIR [CHROMIUM]`. It replays recorded PTY bytes from `provenance.json` in xterm, then captures PNGs with headless Chromium. It records raw/PNG hashes, renderer identity and commands. Inspect the unsaved-selection and saved-result images alongside `consumer-result.json`; replay screenshots prove that recorded interaction, not a live browser session.

## Keep the evidence and scope clear

Use a fresh output directory for each run. The scripts overwrite some named evidence files. Preserve failed logs, raw PTY bytes and provenance before retrying. Keep `TMPDIR` at the short scratch path rather than a nested report directory. If browser tooling reports a socket path limit, shorten the run directory beneath `$scratch`.

Both host scripts create their own isolated HOME and workspace beneath `TMPDIR`. They leave their copies and logs for inspection. The capture closes its interactive host, but OMP can leave a detached worker daemon. Before removing scratch, inspect and stop only workers whose HOME exactly matches an `isolatedHome` recorded in verification or capture provenance. Preserve live OMP processes and other runs.

These scripts verify utility behavior from this checkout. They do not establish archive identity, registry installation, WebUI compatibility, every downstream consumer, other host versions, or release readiness. They do not publish packages or modify the source consumer. Return to the [utility contributor guide](../../pi-utils/DEVELOPMENT.md) for the exported contracts.
