# Development guide: Tauri Django React

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Additional implementation details

- Adds the `tauri-django-react` skill to Pi and OMP's skill libraries.
- Guides agents to invoke the skill for Tauri + Django + React desktop apps.
- Covers backend lifecycle, hybrid auth, frontend integration, local SQLite configuration, installer/update flows, packaging, and platform gotchas.
- Bundles `skills/tauri-django-react/SKILL.md` plus helper scripts used by the skill.

## Preserved advanced implementation details

A Pi skill for Tauri + Django + React desktop apps, especially backend lifecycle, CORS/auth, frontend integration, local-first desktop patterns, build packaging, updates, and platform-specific gotchas.

## Install

```bash
pi install npm:@firstpick/pi-skill-tauri-django-react
```

## Configuration

No required configuration.

## Expected project structure

The skill targets projects that combine Tauri, Django, and React. The exact layout can vary, but the included examples and helper scripts assume a project root with separate backend, frontend, and Tauri areas.

Typical layout:

```text
project-root/
  backend/
    manage.py
    tauri_entry.py
    pyinstaller.spec
  frontend/
    package.json
    src/
  src-tauri/
    tauri.conf.json
    Cargo.toml
  scripts/
    start.sh
    build-backend.sh
    build-backend.ps1
    release.sh
  .github/workflows/
    release.yml
```

The skill package also bundles helper scripts relative to the installed skill directory:

```text
skills/tauri-django-react/
  SKILL.md
  scripts/
    scaffold.py
    validate.py
```

Manual usage example:

```bash
python3 /path/to/installed/package/skills/tauri-django-react/scripts/validate.py \
  --project-root /path/to/project \
  --format json
```

The generated or validated project usually needs standard toolchains installed separately: Python/Django dependencies, Node frontend dependencies, Rust/Cargo, Tauri CLI, PyInstaller, and optionally Waitress for packaged backends.

## Helper interfaces

The package exposes no top-level CLI or model tool. The bundled `scaffold.py` and `validate.py` command-line helpers are contributor/project-generation entry points documented above.

Both accept `--help`. Scaffold requires `--project-root`, `--app-name`, and `--app-id`. Optional flags are `--port-range START-END`, `--django-apps api,inventory`, `--settings-module config.settings.base`, `--dry-run`, and `--force`. Validation requires `--project-root`, with optional `--format text|json` and `--fix-suggestions`.

Preview an existing disposable project directory before writing:

```bash
python3 /path/to/installed/package/skills/tauri-django-react/scripts/scaffold.py \
  --project-root /path/to/disposable-project \
  --app-name "Readiness Demo" --app-id com.example.readiness \
  --port-range 8120-8124 --django-apps api,inventory \
  --settings-module config.settings.base --dry-run
```

Remove `--dry-run` only when you intend to create the integration files. Scaffolding is a starting point, not a complete runnable Django/React app. It prints integration steps that still need project-specific work. Do not execute generated start, build, or release scripts during package compatibility checks.

## Host and archive verification

Run the package tests, which generate a project and validate it, including broken variants:

```bash
python3 -m unittest discover -s tests -p '*_test.py'
```

They do not compile the generated Rust or TypeScript. After changing those templates, generate a project and run `cargo check` and `tsc` on it. The tray code compiles only on Windows; remove its `cfg` attributes in a scratch copy to type-check it elsewhere.

Write templates that contain backslashes as raw strings. In a normal string `\n` becomes a line break, and `dedent` then leaves the whole file indented.

Run all checks through the host's resource limiter before an allowlisted private environment. Use disposable HOME, XDG, Pi/OMP agent directories, workspaces, and NVMe scratch. Disable implicit OMP providers. Never read live credentials or submit model prompts for discovery checks.

Verify installed OMP 19.2.1 with `omp plugin link /path/to/package`, then run `omp read skill://tauri-django-react` from two isolated project directories. Compare the full body and separately selected release/update safety passages with the source. Read both `skill://tauri-django-react/scripts/scaffold.py` and `skill://tauri-django-react/scripts/validate.py`; compare their complete bytes and invoke both through the reported linked skill directory.

For each helper, check `--help`. Confirm scaffold dry run leaves all fixture bytes unchanged, then generate a disposable project with the options above. Compare the generated paths and application identifier, name, port range, Django app imports, and settings module with independently chosen expectations. Run validation against the generated scaffold, require refusal for a missing project root and an incomplete project, and record warnings and skipped checks separately from failures. No application build, dependency install, migration, or release execution is required.

Verify Pi 1.6.0 with a native local `pi install /path/to/package` in a separate private home. Send only `get_commands` to `pi --mode rpc --no-session` and require `skill:tauri-django-react` in the skill commands. This checks discovery without inference.

From disposable scratch, run `npm pack --dry-run --json --ignore-scripts /path/to/package` and `npm pack --json --ignore-scripts /path/to/package`. Keep the archive outside the checkout. Require all three guides, the license, manifest, policy, and both helpers, compare every archive member with source bytes, and repeat the OMP and Pi checks against the final extracted archive. Check guide links, balanced fences, and `git diff --check -- '*.md' ':(exclude)**/node_modules/**' ':(exclude)**/vendor/**'`.

Capture actual OMP PTY instruction delivery and linked helper execution. Preserve raw terminal bytes, exact command/environment/cwd/status, source and archive hashes, and every failed attempt. Render copies of those bytes with pinned xterm.js 6.0.0 and headless Chromium, then inspect the PNGs. These checks prove delivery and synthetic helper behavior on the tested host. They do not establish operational app compatibility or model compliance.

## Example view

```text
User: Validate this Tauri, Django, and React project’s startup, authentication, build, release, and updater integration without changing files.
Agent: Runs the validation helper and maps failures to the affected application layer.
```
