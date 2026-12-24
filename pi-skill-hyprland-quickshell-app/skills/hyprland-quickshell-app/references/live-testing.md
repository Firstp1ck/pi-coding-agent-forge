# Live testing without disturbing the desktop

Open this file before starting live verification or `review-extended` on a Hyprland/Quickshell app. Never open windows on, mutate, or reload a user's live desktop session without explicit consent.

## Ordered testing options

Use the first option that is available and authorized:

1. **Dedicated test machine, VM, or user-provided test session (preferred).** Run the app, drive keyboard and pointer input, inspect screenshots, and complete full `review-extended` rounds without affecting the user's desktop.
2. **Separate Quickshell instance by path on the live session (requires explicit user consent).** Launch only the project directory via `quickshell -p <project-path>` (or `qs -p <project-path>`) without editing `~/.config/quickshell/`.
   - **Why consent is required:** the instance opens real windows or layer-shell surfaces on the user's active displays, can take keyboard focus (`HyprlandFocusGrab` or layer-shell keyboard focus), shares the live Wayland compositor and session D-Bus, and can collide with single-owner D-Bus services (such as `NotificationServer` for desktop notifications or `SystemTray` for status-notifier tray hosting).
   - **Required safeguards once consented:**
     - Confirm no single-owner D-Bus service conflicts with the running desktop, or disable/stub that service for the isolated test entry point and label the stub.
     - Target only the test instance for IPC, logs and shutdown: `quickshell ipc -p <project-path> show`, `quickshell ipc -p <project-path> call <target> <fn> ...`, `quickshell log -p <project-path>`, and `quickshell kill -p <project-path>` (or `quickshell kill --pid <pid>`).
     - Confirm cleanup with `quickshell list -a -j` so no test instance remains running.
   - **Headless output caveat:** creating a virtual output on the live compositor (`hyprctl output create headless <name>`, cleaned up with `hyprctl output remove <name>`) still modifies the live Hyprland session (monitors, workspaces, global focus and session D-Bus are shared). Treat it as a live-session change that requires explicit consent and verified removal.
3. **Otherwise report live GUI checks as `BLOCKED`.** If neither option 1 nor a consented option 2 is available, run `review-extended` in discovery/catalog mode only, record live passes as `BLOCKED` with the exact reason, and stop short of claiming live verification.

Do not invent or assume a nested/headless Hyprland compositor recipe unless it has been verified on the target host's GPU driver, Wayland backend and D-Bus setup; mark any untested isolation approach as unverified rather than presenting it as guaranteed.

## What static and offscreen checks do not prove

Static checks are useful gates during implementation slices, but they never substitute for a live GUI check:

- **Qt6 `qmllint`:** checks QML syntax, imports and declared types against `.qmltypes` (verify `qmllint --version` reports Qt 6, because `qmllint` on `PATH` can be Qt 5 `1.0`; use the Qt 6 binary such as `qmllint6` or `/usr/lib/qt6/bin/qmllint` with `-I <qt6-qml-dir>`). It does **not** prove runtime instantiation, `contentItem` window visibility, `surfaceFormat.opaque`, layer-shell placement, Hyprland IPC, D-Bus, focus handling, theme rendering or user workflows.
- **Offscreen Qt load (`QT_QPA_PLATFORM=offscreen`):** catches some runtime QML initialization errors, but does **not** prove Wayland `PanelWindow` / `WlrLayershell` anchoring or exclusive zones, `HyprlandFocusGrab` or `GlobalShortcut` behavior, compositor rounding/gaps, fractional scaling, multi-monitor clamping, or visual appearance.

## Handoff to review-extended

Give `review-extended`:

- the project's workflow list from the plan file;
- the approved option above (1, consented 2, or discovery-only with live runs `BLOCKED`);
- exact start, IPC, log and stop commands for the test instance;
- the effect boundary for backend tool `Y` (whether `Y` mutates real user state such as active wallpapers, audio volume or configs, and how to restore it after each pass).
