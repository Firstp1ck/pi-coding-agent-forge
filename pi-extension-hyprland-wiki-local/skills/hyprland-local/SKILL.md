---
name: hyprland-local
description: Answer Hyprland questions and fix Hyprland setups from the local official wiki - config, monitors, binds, window and layer rules, input, portals and screen sharing, NVIDIA, plugins, crashes, hyprctl, hyprpm. Not for general Arch packages or Quickshell components.
license: MIT
---

# Hyprland Local Wiki

Use the local official Hyprland Wiki clone before web sources. Hyprland changes its config syntax often, so remembered snippets are frequently wrong for the installed version.

## Establish the version first

```bash
hyprctl version
ls "${XDG_CONFIG_HOME:-$HOME/.config}/hypr/"
git -C ~/.hyprwiki log -1 --format='%h %cs'
```

- `hyprland.lua` means the Lua API: `hl.config()`, `hl.monitor()`, `hl.bind()`, `hl.window_rule()`. `hyprland.conf` means the older `keyword = value` syntax. Answer in the syntax the user has, and never mix them.
- The wiki clone follows Hyprland's development branch. If it is newer than the installed release, an option it lists may not exist yet; if it is older, a rename may be missing. Say which case applies. For an old `.conf` setup, use the online wiki for that release, because the current pages only show Lua.

## Find the passage

With the wiki tools: `hyprwiki_search` (`limit: 5`, snippets off), then `hyprwiki_extract` with an exact heading from `hyprwiki_sections`. Ask for 40 to 80 headings, and for 2 to 5 sections with 4000 to 8000 characters. Use `hyprwiki_related` (`limit: 5` to 10) across topics, and `hyprwiki_read` only for broad context or when no heading fits. Without them:

```bash
rg -n -i 'initial_title' ~/.hyprwiki/content
```

Start from the matching page (paths under `~/.hyprwiki/content/`):

| Topic | Page |
| --- | --- |
| Options and their defaults | `configuring/core/config-options.md` |
| Monitors | `configuring/core/monitors/_index.md` |
| Window, layer, workspace rules | `configuring/core/rules/` |
| Binds, gestures, submaps | `configuring/core/binds/` |
| Dispatchers | `configuring/core/dispatchers.md` |
| Events and hyprctl | `configuring/core/advanced-configuration/` |
| Screen sharing | `hypr-ecosystem/user/xdg-desktop-portal-hyprland.md` |
| Hybrid graphics, NVIDIA | `configuring/extra/multi-gpu.md`, `nvidia/_index.md` |
| Plugins | `hyprland-plugins/using-plugins.md` |

If a page is gone, the wiki was reorganised again: search for the heading instead. If the clone is missing, name `/hyprwiki-local-setup` and use the official online wiki. After an update, run `/hyprwiki-smoke-test`.

An extract with `truncated: true` or a non-zero `omittedSectionCount` is partial, so say so when it lowers your confidence. Read the rest before saying that something is undocumented.

## Compare with the running system

Match rules against real values from `hyprctl clients`, not guessed class names. Read `hyprctl configerrors` for rejected lines and `hyprctl getoption <option>` for the value in effect.

Static rule effects such as `float` are applied once, when the window opens. A rule matching a title that the application sets later never fires, however correct it looks. Match the initial class or title, or use an event listener.

Check a proposed config from a separate file before it goes live:

```bash
Hyprland --verify-config -c /path/to/candidate.lua
```

Hyprland reloads its config on save, so an edit takes effect immediately. Ask before editing the live config, running `hyprctl reload`, `eval`, `dispatch` or `keyword`, restarting the session, restarting or disabling a portal, changing GPU variables, or adding or removing plugins. A question about the setup is not permission to change it.

## Answer

Give the cause or the config lines first, then the installed version, the wiki page and heading, and what you observed on the system. Mark anything not tested on the running compositor.

```txt
Source: ~/.hyprwiki/content/configuring/core/rules/window-rules.md - Static effects
```
