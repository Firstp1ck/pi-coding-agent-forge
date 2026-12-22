---
name: tauri-django-react
description: Build, fix and package desktop apps that combine a Tauri v2 shell, a bundled Django backend and a React frontend. Use for backend startup and shutdown, sign-in that works in the browser but not on desktop, CORS and CSP, PyInstaller and NSIS packaging, installer-based updates, and shared desktop/web deployment.
---

# Tauri + Django + React

Tauri starts Django on a free local port, waits for `/api/health/`, tells React the port, and stops Django on exit. Most faults sit at one of these handovers, so find the failing one before you edit.

- **Fix in an existing project:** follow that project's layout and change only what the fault needs. Do not add the defaults below or ask about design.
- **Substantial update:** follow the project's layout, and add or maintain the defaults below unless the user declines them.
- **New project:** if the workspace has a maintained template of this stack, start from it. Otherwise run the scaffold.

## Scripts

Run from this skill's directory. The project must already exist.

```bash
python3 scripts/validate.py --project-root DIR --fix-suggestions   # read-only; --format json
python3 scripts/scaffold.py --project-root DIR --app-name "My App" --app-id com.example.myapp --dry-run
```

`validate.py` compares source text; it runs nothing. Exit 1 means failures. It knows the scaffold's file names, so in another project "not found" often means "named differently". Port, CSP, bundle and opener failures are worth checking in any project.

`scaffold.py` skips existing files unless `--force`, and prints the remaining steps. It writes the Rust lifecycle, PyInstaller entry and spec, session-header auth, update service, loading screen, `scripts/start.sh`, `scripts/release.sh` and the release workflow. Read those files instead of writing them again. It does not create Django settings, a login view, themes or translations. Never run `release.sh` to test it: it commits, pushes and publishes. That needs approval for the version.

## Defaults for a new or substantially updated project

Keep these unless the user declines one:

- German and English for every visible string, including errors, ARIA labels and the title. The scaffold's components have English text; move it into the dictionaries.
- Light and dark theme, stored, starting from the system preference. Ask once for a background image per theme. Without images use gradients and say so.
- `scripts/start.sh` starts Django (`uv`) and React (`bun`) together and stops both.
- `scripts/release.sh X.Y.Z` and `.github/workflows/release.yml`, with notes in `dev/RELEASES/RELEASE_vX.Y.Z.md`.
- Updates from a folder set in `settings.update_source_path` (`APP_UPDATE_SOURCE_PATH` or `TAURI_UPDATE_SOURCE_PATH` overrides it). `APP_CONFIG_PATH` names another config file, `APP_UPDATE_INSTALLER_PATTERNS` the allowed installer names. Use Tauri's updater instead only when the user chooses it.

## Settings to add in Django

Origins are where the **page** comes from. The backend's own ports do not belong here.

```python
TAURI_ORIGINS = ["tauri://localhost", "http://tauri.localhost", "https://tauri.localhost"]
DEV_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"] if DEBUG else []
CORS_ALLOWED_ORIGINS = CSRF_TRUSTED_ORIGINS = TAURI_ORIGINS + DEV_ORIGINS
CORS_ALLOW_CREDENTIALS = True
SESSION_EXPIRE_AT_BROWSER_CLOSE = False
REST_FRAMEWORK = {"DEFAULT_AUTHENTICATION_CLASSES": ["api.authentication.HybridSessionAuthentication"]}
```

On Windows, Tauri v2 pages come from `http://tauri.localhost`, on Linux and macOS from `tauri://localhost`. An `https`-only entry therefore works on the developer's Linux machine and fails for Windows users. Add production web origins separately.

## Contracts and traps

**Port.** Rust takes the first free port of a range (8000-8010).
- The CSP `connect-src` must list every port in the range, or the app fails only when 8000 is taken. Add `img-src` when Django serves images.
- React learns the port from the `backend-ready` event. An event sent before `listen()` is lost, so React also polls a Rust command. Do not probe port 8000 as a fallback: another program may answer.
- Give each health request 2 seconds, wait 500 ms between attempts, and limit their number.
- axios keeps the `baseURL` it was created with. Update it when the port arrives.

**Sign-in.** The desktop page and `127.0.0.1` are different sites, so the session cookie is not sent reliably. The desktop app sends `Authorization: Session <key>`; browsers keep cookies and CSRF.
- Login must return the session key. Store it only in the desktop app. In a browser, `localStorage` would expose it to any script on the page.
- Resolve the session with `django.contrib.auth.get_user()`. Reading `_auth_user_id` directly accepts deactivated users and sessions from before a password change.
- Without DRF, use middleware: skip CSRF only after the header's session was validated.

**Processes.**
- Windows: `taskkill /F /T /PID`, because PyInstaller's children survive `child.kill()`. Start the backend with `CREATE_NO_WINDOW` (`0x08000000`).
- Killing `uv run` can leave its Python child. Start the virtual environment's Python directly.
- On Windows, closing the window hides it to the tray (`api.prevent_close()`, `window.hide()`). That needs a tray icon with Open and Quit, or the user cannot reach the app again. On Linux and macOS, closing quits the app. Test a Linux tray on GNOME and KDE.
- `resource_dir()` returns `\\?\C:\...` on Windows. Strip `\\?\` before Python sees it.

**Packaging.**
- Build PyInstaller in `onedir` mode, not `onefile`. Only a debug build may fall back to the development backend; a release build stops with a message that explains the packaging fault.
- In `bundle.resources`, use `{"resources/python-backend/": "python-backend/"}`. The list form installs to `resources/python-backend/`, and a glob key flattens subdirectories.
- PyInstaller cannot see modules that Django imports by name. Collect the submodules of each app and of the settings package, including migrations.
- A windowed executable has `sys.stdout = None`, and `migrate` crashes when it writes. Redirect to a log file before Django loads.
- Use Waitress in the packaged app and `runserver --noreload` in development. Bind to `127.0.0.1` in both.
- `plugin-opener` exports `openUrl`, `openPath` and `revealItemInDir`, not `open`. `openPath` also needs a scoped permission.
- `option_env!()` puts a token into the shipped binary, where users can extract it. Do not embed a GitHub token for private updates without saying so.

**Installer (NSIS) and data.**
- Do not start the backend from the InstallFiles page. A slow migration blocks the installer, and Cancel appears stuck. Migrate on first launch. Later, run `migrate --check` first and skip the migration when the schema is current.
- Use `installMode: "currentUser"` unless the app must be installed for the whole machine.
- Database path, in this order: environment variable, the app's `settings.json`, the installer's value, the default in the app-data folder. For support, let the app config report `configPath`, `databasePath`, `databasePathSource`, `defaultDatabasePath`, `runningDatabasePath`, `runningPort` and `restartRequired`.
- Create the first admin in the app, only while no user exists; afterwards the endpoint returns 409. Do not collect a password in the installer.
- An update keeps the user's settings and database path. Before an uninstall removes the app folder, save the database with its `-wal`, `-shm` and `-journal` files.

**Installer updates.** Launching a file is code execution.
- Endpoints: `GET /api/updates/check/`, and with sign-in `GET`/`PATCH /api/updates/settings/` and `POST /api/updates/install/`.
- The button reads `Check update` or `Install update`. Check at startup and periodically, ask before the installer starts, and close the app after it did. Keep the installer of the current version for a reinstall.
- Resolve symlinks, then require the file to be inside the configured folder and to match the installer name pattern.
- Only the desktop backend may change the folder or start an installer. On a web server any signed-in user could otherwise run a program there.
- Compare with the version Rust passes in `TAURI_APP_VERSION`. Compare numbers, not strings. Hide paths from anonymous callers.
- GitHub turns spaces in asset names into dots, so the pattern must accept both.

## Report

Say what works and where you saw it: source check, browser, `tauri dev` or an installed package. Browser success proves nothing about the CSP, origins or bundled files. Name the platforms you did not test, Windows above all.
