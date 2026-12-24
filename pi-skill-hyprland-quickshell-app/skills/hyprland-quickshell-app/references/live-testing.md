# Live testing without disturbing the desktop

Open this file before starting live verification or `review-extended` on a Hyprland/Quickshell app. Never open windows on, mutate, or reload a user's live desktop session without explicit consent.

## Ordered testing options

Use the first option that is available and authorized:

1. **Dedicated test machine, VM, or user-provided test session (preferred).** Run the app, drive keyboard and pointer input, inspect screenshots, and complete full `review-extended` rounds without affecting the user's desktop. First check where `Y` actually writes: a separate session of the same user can still share a daemon, socket, configuration or audio server with the live desktop. If it does, the restore gate below applies here too.
2. **Separate Quickshell instance by path on the live session (requires explicit user consent).** Launch only the project directory via `quickshell -p <project-path>` (or `qs -p <project-path>`) without editing `~/.config/quickshell/`.
   - **Why consent is required:** the instance opens real windows or layer-shell surfaces on the user's active displays, can take keyboard focus (`HyprlandFocusGrab` or layer-shell keyboard focus), shares the live Wayland compositor and session D-Bus, and can collide with single-owner D-Bus services (such as `NotificationServer` for desktop notifications or `SystemTray` for status-notifier tray hosting).
   - **Required safeguards once consented:**
     - Confirm no single-owner D-Bus service conflicts with the running desktop, or disable/stub that service for the isolated test entry point and label the stub.
     - Run `quickshell list -a -j` before launch. If the project is already running, that instance belongs to the user: do not stop it, and ask how to proceed if two copies would conflict.
     - Launch the test instance, run `quickshell list -a -j` again and record the `pid` and full `id` of the one new entry whose `config_path` is the launched QML file. `config_path` names the file, for example `<project-path>/shell.qml`, not the folder; compare resolved absolute paths. If there is not exactly one, stop and resolve that first.
     - Before each stop command, check that the list still shows the recorded `id` with that PID.
     - Use that PID for every command: `quickshell ipc --pid <pid> show`, `quickshell ipc --pid <pid> call <target> <fn> ...`, `quickshell log --pid <pid>` and `quickshell kill --pid <pid>`. Do not select by `-p <project-path>` here: it picks the oldest matching instance, which may be the user's. After a restart, record the new PID.
     - Confirm cleanup with `quickshell list -a -j`: the test instance is gone and every instance from the first list is still running.
   - **Headless output caveat:** creating a virtual output on the live compositor (`hyprctl output create headless <name>`, cleaned up with `hyprctl output remove <name>`) still modifies the live Hyprland session (monitors, workspaces, global focus and session D-Bus are shared). Treat it as a live-session change that requires explicit consent and verified removal.
3. **Otherwise report live GUI checks as `BLOCKED`.** If neither option 1 nor a consented option 2 is available, run `review-extended` in discovery/catalog mode only, record live passes as `BLOCKED` with the exact reason, and stop short of claiming live verification.

Do not invent or assume a nested/headless Hyprland compositor recipe unless it has been verified on the target host's GPU driver, Wayland backend and D-Bus setup; mark any untested isolation approach as unverified rather than presenting it as guaranteed.

## Restore gate for the backend tool

Some workflows change real user state through `Y`, such as wallpapers, volume or a clipboard history. The gate applies wherever that state lives, on the live session or in a test session that shares the backend. Only a backend confirmed to be separate and disposable is exempt. Before the first write:

1. Record the current state with read-only commands and configuration files.
2. Write down the exact restore commands and check that the recorded state covers everything they need.
3. If something is missing, ask the user for it. The user can also explicitly accept that the state will not be restored exactly.
4. Without a complete restore procedure or that acceptance, do not write. Mark the affected workflow steps `BLOCKED` and test them against a stub adapter, labeled as a stub.

After each pass, restore the state and compare it with the record. If anything differs or cannot be checked, other than a gap the user accepted beforehand, stop all further writes, mark the remaining steps `BLOCKED` and tell the user what differs. The gate also applies to performance benchmarks and to rechecks after tuning.

Example: `hyprctl hyprpaper listactive` in hyprpaper 0.8.x prints a path per monitor. It does not print the `fit_mode`, or whether the wallpaper came from the fallback entry or a monitor-specific one. The configuration file can answer that only if nothing changed the wallpaper over IPC since hyprpaper started, so confirm it with the user. Setting a monitor-specific wallpaper also stops the fallback from applying to that monitor.

## What static and offscreen checks do not prove

Static checks are useful gates during implementation slices, but they never substitute for a live GUI check:

- **Qt6 `qmllint`:** checks QML syntax, imports and declared types against `.qmltypes` (verify `qmllint --version` reports Qt 6, because `qmllint` on `PATH` can be Qt 5 `1.0`; use the Qt 6 binary such as `qmllint6` or `/usr/lib/qt6/bin/qmllint` with `-I <qt6-qml-dir>`). It does **not** prove runtime instantiation, `contentItem` window visibility, `surfaceFormat.opaque`, layer-shell placement, Hyprland IPC, D-Bus, focus handling, theme rendering or user workflows.
- **Offscreen Qt load (`QT_QPA_PLATFORM=offscreen`):** catches some runtime QML initialization errors, but does **not** prove Wayland `PanelWindow` / `WlrLayershell` anchoring or exclusive zones, `HyprlandFocusGrab` or `GlobalShortcut` behavior, compositor rounding/gaps, fractional scaling, multi-monitor clamping, or visual appearance.

## Handoff to review-extended

Give `review-extended`:

- the project's workflow list from the plan file;
- the approved option above (1, consented 2, or discovery-only with live runs `BLOCKED`);
- exact start, IPC, log and stop commands for the test instance;
- the effect boundary for backend tool `Y` (which real user state `Y` changes, the verified restore commands, and which steps are `BLOCKED` by the restore gate).
