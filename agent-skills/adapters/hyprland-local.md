Answer Hyprland questions and fix Hyprland setups from the official wiki for the installed release, online first with an offline fallback - config, monitors, binds, window and layer rules, input, portals and screen sharing, NVIDIA, plugins, crashes, hyprctl, hyprpm. Not for general Arch packages or Quickshell components.

Hyprland changes its config syntax often, so a remembered snippet is often wrong for the installed version.

## Target and sources

Read `hyprctl version` and list the config directory on the target.

- `hyprland.lua` means the Lua API, such as `hl.config()` and `hl.window_rule()`. `hyprland.conf` means the older `keyword = value` syntax. Answer in the syntax the user has and never mix them.
- Official: `wiki.hypr.land`. The address without a version follows the development branch. Releases have their own pages, for example `https://wiki.hypr.land/0.46.0/`. Use the pages for the installed release. An old `.conf` setup needs them, because the current pages only show Lua.
- Page paths have moved between releases. If a remembered address fails, search for the heading instead of guessing another path.
- Upstream source: `github.com/hyprwm/hyprland-wiki`.

---

The local copy is a checkout in `~/.hyprwiki/content/`. It follows the development branch and can be newer or older than the installed release. Say which one applies. An option it lists may not exist yet, and a recent rename may be missing. Its licence is in `~/.hyprwiki/LICENSE`.

| Topic | Page below `content/` |
| --- | --- |
| Options and defaults | `configuring/core/config-options.md` |
| Monitors | `configuring/core/monitors/_index.md` |
| Window, layer and workspace rules | `configuring/core/rules/` |
| Binds, gestures and submaps | `configuring/core/binds/` |
| Dispatchers | `configuring/core/dispatchers.md` |
| Events and hyprctl | `configuring/core/advanced-configuration/` |
| Screen sharing | `hypr-ecosystem/user/xdg-desktop-portal-hyprland.md` |
| Hybrid graphics and NVIDIA | `configuring/extra/multi-gpu.md`, `nvidia/_index.md` |
| Plugins | `hyprland-plugins/using-plugins.md` |

If you cannot run the helper, search `*.md` in that directory with the host's file search for one literal term. Do not follow links out of it. Open at most five pages.

---

## Compare with the running system

Match rules against real values from `hyprctl clients`, not guessed class names. Read `hyprctl configerrors` for rejected lines and `hyprctl getoption <option>` for the value in effect. Static rule effects such as `float` are applied once, when the window opens. A rule that matches a title set later never fires, so match the initial class or title.

Check a proposed config from a separate file with `Hyprland --verify-config -c /path/to/candidate.lua`.

## Safety

Hyprland reloads its config on save, so an edit takes effect immediately. Ask before you edit the live config, run `hyprctl reload`, `eval`, `dispatch` or `keyword`, restart the session or a portal, change GPU variables, or add or remove plugins. A question about the setup is not permission to change it. Mark anything you did not test on the running compositor.
