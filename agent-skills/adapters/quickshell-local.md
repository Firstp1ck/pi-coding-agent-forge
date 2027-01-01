Build and debug Quickshell desktop shells in QML - shell.qml, panels, widgets, PipeWire volume, MPRIS, system tray, notifications, battery, IPC and the Qt Quick controls they use - from the official Quickshell and Qt reference, online first with an offline fallback. Not for shell scripts, visual design choices or Hyprland's own config.

Check every type and member you use against the reference. Quickshell's API is young, and a wrong property name often fails quietly at runtime.

## Target and sources

Quickshell and Qt have separate versions. Read `quickshell --version` and the installed Qt version on the target, and compare each with the page you use.

- Official: `quickshell.org/docs/<version>/` with `guide/` and `types/` below it, for example `https://quickshell.org/docs/v0.3.1/types/Quickshell/PanelWindow/`. Use the installed version when it is published. Otherwise use the nearest one and name the difference.
- Official: `doc.qt.io`. `qt-6/` is the current Qt 6 release. Older releases have their own folder, such as `qt-6.8/`.
- Confirm that a member exists in the installed version by searching the `.qmltypes` files, usually below `/usr/lib/qt6/qml/Quickshell/`. They prove that a member exists, not how it behaves.
- For compositor or operating system questions, use that project's own documentation.

---

The local copy is a validated snapshot beside the base path in `QUICKSHELL_DOCS_PATH` or `~/.quickshell-docs`, in `<base>.offline/`. `--root` takes the base path. The helper checks the active snapshot, its page inventory and every numbered page before it returns anything. It ignores files outside the inventory and a guide-only checkout at the base path.

- `kind` separates `quickshell-api`, `quickshell-guide` and `qt`. Use `--kind` to search one of them.
- `unavailableQtPages` counts Qt pages that could not be downloaded and names the first five. A missing type can be one of them.
- Each page has its own `version` and `sourceUrl`. Use `--docs-version vX.Y.Z` to refuse another Quickshell version. A `QUICKSHELL_DOCS_VERSION` setting does the same.
- Numbered file names change with each snapshot. Cite the type, member, version and `sourceUrl` with the path.
- The snapshot has text only, and its Qt part covers QML, Quick, Controls and Layouts. It does not record licences. Upstream Quickshell and Qt terms apply to the text.

If you cannot run the helper, do not read or cite the numbered pages. They are display copies that nothing has checked. Use `pages.json` directly, and only if you can confirm all of this first:

1. `current.json` and the selected folder are not links, and `current.json` has `schemaVersion` 1 and a `snapshot` of 32 hexadecimal characters.
2. `manifest.json` in `snapshots/<snapshot>/` has `schemaVersion` 1 and the same `snapshot`. Its `quickshellVersion` must be `vX.Y.Z` with decimal digits or exactly `master`. Reject `latest` and other aliases. Each `qtVersions` entry must be `6.MINOR` or `6.MINOR.PATCH`, with one to four digits per component after `6`.
3. The SHA-256 of `pages.json` in that folder equals `sha256` in the manifest, and its number of records equals `pageCount`.
4. The `sourceUrl` of the record you use matches its `source`, and the version in the address matches too:
   - `quickshell-guide`: starts with `https://quickshell.org/docs/<quickshellVersion>/guide/`, and `version` equals `quickshellVersion`.
   - `quickshell-api`: starts with `https://quickshell.org/docs/<quickshellVersion>/types/`, and `version` equals `quickshellVersion`.
   - `qt`: is `https://doc.qt.io/qt-6/` followed by one `.html` file name, and `version` is one of `qtVersions`.

   Replace `<quickshellVersion>` with the exact value from the manifest. An address of another release fails this check, even if the record's `version` looks right. So does any other host or path, or an address that contains `..` or `?`.

Then quote the `title` and `text` of that record and cite its `sourceUrl` and `version`. If you cannot make one of these checks, report the local copy as unverified and do not cite it.

---

## Common checks

| Task | Type | Check |
| --- | --- | --- |
| Panel | `PanelWindow` | `anchors`, `exclusiveZone`, QsWindow properties |
| Clock | `SystemClock` | `precision`. Avoid seconds unless shown |
| Volume and mute | `PwNodeAudio` | Node must be bound with `PwObjectTracker`, or the values are wrong without an error |
| Media player | `MprisPlayer` | The `can...` flag before each action. `position` needs a timer to refresh |
| Tray menu | `SystemTrayItem` | `onlyMenu`, `menu`, `display` |
| Battery | `UPowerDevice` | `ready`, `isPresent`. `percentage` is 0 to 1 |
| Notifications | `NotificationServer` | Only one server can own the service. Keep a notification with `tracked` |
| Commands from outside | `IpcHandler` | `target`, typed function arguments |
| Slider | Qt `Slider` | `moved` for user input, not `valueChanged` |

Read a member's warnings, nullability and read-only flag as well as its name. Services appear after startup, so guard values that can be null. Some members say "No details provided". Report that gap. Some examples are broken on purpose, so read the text around one before you copy it.

## Safety

QML can start programs. Ask before you edit or launch a config, restart the running shell or the compositor, install packages, replace the notification service or change autostart. Redact secrets from configs and logs, because a shell config can hold tokens. Run `qmllint` on changed files when it is installed. Say what was linted, what was run and what still needs a look on screen.
