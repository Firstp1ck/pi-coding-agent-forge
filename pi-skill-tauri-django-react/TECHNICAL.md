# Technical reference: Tauri + Django + React

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

## Install

```bash
pi install npm:@firstpick/pi-skill-tauri-django-react
```

No skill-specific configuration is required.

## OMP setup and first use

With a local checkout or an extracted package directory available, run:

```bash
omp plugin link /path/to/pi-skill-tauri-django-react
omp read skill://tauri-django-react
```

In OMP 19.2.1 this is a user-level link shared across projects. Keep the linked directory available at the same path. Start a fresh OMP session in your application project after linking or updating the package, then ask it to use `tauri-django-react` for a concrete problem, such as desktop sign-in or backend shutdown. Review the proposed changes before applying them.

The same skill instructions and Python helpers are available in Pi and OMP. Python 3.10 or newer is required to run the helpers. Reading the skill requires no app dependencies or provider credentials. Building or running an application needs the toolchains below.

Instruction delivery and synthetic helper checks do not prove model compliance or that your application builds, migrates, authenticates, or updates correctly. The validator checks source patterns; it does not start Django, compile Rust, or test a running app.

## Helper safety

Preview scaffold output with `--dry-run` before writing files. The project root must already exist. Existing files are skipped unless you pass `--force`, which overwrites them. The generated release helper can commit, push, and tag, and the generated start helper installs dependencies and runs migrations. Review these scripts and obtain the needed approval before executing them.

The validation helper reads project files and returns a nonzero status when required checks fail. A successful validation can still include warnings and skipped checks. See the [contributor guide](DEVELOPMENT.md#helper-interfaces) for helper commands and options.

## Expected project areas

The exact folder names may differ, but Pi needs to identify:

- the Django backend and its startup entry point;
- the React frontend and build settings;
- the Tauri configuration and Rust application shell;
- desktop packaging scripts; and
- any web-only deployment path.

A typical project keeps these as separate backend, frontend, and Tauri folders under one project root.

## Required toolchains

Projects normally need:

- Python and the Django dependencies;
- Node.js and the frontend dependencies;
- Rust and Cargo;
- the Tauri command-line tools; and
- a backend packager such as PyInstaller when Django ships with the desktop app.

Platform packaging may require additional operating-system tools.

## Important integration checks

- Confirm when and how the Django backend starts and stops.
- Keep desktop and web connection addresses separate.
- Review cross-origin and sign-in settings for both deployment modes.
- Ensure the packaged app can locate static files and the backend executable.
- Test light and dark appearance in both desktop and browser builds.
- Verify updates and application shutdown do not leave backend processes running.

## Troubleshooting

When desktop behavior differs from the browser, provide Pi with the operating system, build mode, relevant startup output, and the matching backend/frontend configuration. Avoid sharing secrets from environment files or signing configuration.

If OMP cannot find the skill, check that the linked directory still exists, repeat the link command, and start a fresh session. A link created in one project also applies to other projects for that user.

The contributor guide contains the packaged scaffold and validation helper details.
