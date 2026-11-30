# Development guide: Release and documentation prompts

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package structure and host discovery

`commands/` contains the seven canonical Markdown templates and one generated alias, `summary-prompt.md`. Front matter supplies descriptions and argument hints. The package's `pi.prompts` manifest points to this directory. OMP 19.2.1 falls back to this manifest when no `omp` manifest exists; a separate manifest is unnecessary here.

The alias exists because WebUI registers `/summary` as an extension command, and Pi 1.6.0 dispatches extension commands before prompt templates. `summary-prompt.md` is a byte copy of `summary.md`, frontmatter included. `scripts/sync-prompt-aliases.mjs` owns the map. Edit only `summary.md`, then run `t3-build npm --prefix pi-package-prompts-release-docs run sync:aliases`. The `--check` mode, run by `npm test` and `prepack`, fails when the alias is missing, differs by any byte, or is not exposed by `pi.prompts`.

The npm `files` list must ship all eight command files, the alias script, README, TECHNICAL, DEVELOPMENT, and LICENSE. The package has no runtime dependencies or build step. Its only automated test is the alias check. Keep existing command names and policies intact when changing host documentation.

## Expansion contract

`announce-version.md` and `release-new.md` substitute `$1` at every occurrence. `ship.md` substitutes `$ARGUMENTS`. The other four templates have no argument placeholders. OMP 19.2.1 appends joined trailing arguments to a template with no placeholders, separated by two newlines; Pi 1.6.0 leaves that body fixed. Do not add placeholders to the canonical policies merely to hide this host difference.

Check complete delivered bodies, not descriptions, command lists, or a successful process exit. Account separately for OMP's injected system reminder when comparing its user message. Quoted multiword arguments must remain one positional value, and missing arguments must expand to empty strings. Preserve all other text, including the 800-character announcement limits, output paths, category rules, and instructions against invented changes.

## Contributor verification

Run from the repository root through `t3-build` on hosts that provide it:

```bash
t3-build npm --prefix pi-package-prompts-release-docs test
t3-build npm pack ./pi-package-prompts-release-docs --dry-run --json
git diff --check -- pi-package-prompts-release-docs
```

Create an actual archive in disposable NVMe scratch and inspect its contents before release:

```bash
package_path="$PWD/pi-package-prompts-release-docs"
pack_dir="$(mktemp -d)"
t3-build npm pack "$package_path" --pack-destination "$pack_dir" --json
tar -tzf "$pack_dir/firstpick-pi-prompts-release-docs-0.1.8.tgz"
```

Also check relative documentation links and balanced Markdown fences. There are no first-party dependency ranges to update.

For behavioral verification, use installed Pi 1.6.0 and OMP 19.2.1 with disposable HOME, XDG directories, and workspace, an environment allowlist, and a scripted loopback SSE provider. Never copy live credentials, settings, sessions, or memory. Configure only the loopback model, link or install this package, and invoke all seven commands in print mode and an actual interactive terminal. Keep OMP prompt discovery enabled. Have the provider echo text only, with no tool calls, so the requested release, documentation, and Git operations cannot run.

Compare each complete user body against its original template after argument substitution. For `/summary-prompt`, compare against `summary.md`, with WebUI installed in Pi. Exercise zero arguments and quoted multiword arguments for both hosts. Check both version commands at every `$1` occurrence, all-argument expansion for `/ship`, and the documented trailing-argument difference for each fixed template. Interactive checks catch built-in dispatch precedence that print mode alone can miss.

Retain actual requests, exact argv and exit codes, source and package-tree hashes, and raw PTY bytes. Render genuine OMP captures using the repository's `dev/omp/render-terminal.mjs` contract with pinned xterm.js 6.0.0 and headless Chromium, then inspect the PNGs. The readiness evidence is under ignored `reports/omp-readiness/screenshots/pi-package-prompts-release-docs/` in the implementation checkout. This verifies delivery and dispatch, not model obedience or successful release work.

## Compatibility limits

Linux delivery checks cover this package linked alone, plus `/summary-prompt` next to WebUI. Other combined-package collisions, other host versions, Windows, macOS, and real model execution need their own verification. Existing prompt text remains the shared source for both hosts.
