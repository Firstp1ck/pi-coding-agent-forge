# Technical reference: Shared extension utilities

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Supported hosts

The terminal selectors support Pi and OMP 19.2.1. OMP extensions must use this package's OMP integration. Updating the dependency alone does not migrate a Pi extension's terminal UI. Pi's existing integration remains available.

The general helpers use Node-compatible APIs. OMP supplies Bun and its bundled host libraries; Pi supplies its own runtime libraries. You do not need both hosts installed to use one integration. The package registers no user commands or model tools by itself.

## Resource menus

The consuming extension provides its command name and available resources. Choose Session only, Global default or Model default, then Edit selection.

| Control | Result |
| --- | --- |
| Up/Down, Enter | Navigate and select; Enter toggles a resource in the resource list |
| Type or paste | Search names, display labels, discovery sources and descriptions |
| Ctrl+A / Ctrl+X | Enable or disable all matching rows |
| Ctrl+S | Save the resource selection |
| Esc | Go back and discard this screen's draft |
| Ctrl+C | Close the flow and discard the draft |

The exact search words `enabled`, `disabled`, `auto`, and `Pi built-in` sort all rows by the corresponding status or discovery value. OMP additionally recognizes `OMP built-in`; Pi treats that phrase as an ordinary search. In sort-only modes bulk actions affect every row, as the menu indicates. Ordinary searches limit bulk actions to their results. Pi and OMP use their own fuzzy matchers, so ranking can differ. OMP's navigation and text editing follow its widget keymap. Ctrl+A, Ctrl+X, Ctrl+S, Esc and Ctrl+C retain the meanings above.

OMP shows a short selected-description preview in the terminal; very long tool instructions are shortened to keep the controls visible.

A model-profile selection edits that profile; it does not switch the active model. An empty saved resource list deliberately disables every listed resource. Back and Close do not save an empty list.

## Storage and configuration

Resource defaults use `~/.pi/webui/settings.json` on both hosts, preserving the existing shared defaults. Set `PI_WEBUI_SETTINGS_FILE` to an absolute file path to isolate them. Reads and writes happen only when callers request them. Saving defaults preserves unrelated settings. No background work or network calls are started by resource management.

Agent-directory helpers honor `PI_CODING_AGENT_DIR`. Their default remains `~/.pi/agent`. OMP extension authors using these helpers must set that variable to their intended OMP agent directory. These helpers do not discover OMP profiles or translate Pi settings into OMP's YAML configuration.

Prompt estimates can use Pi's HTML export when that integration is available. Otherwise they return their documented direct estimate and warning. They do not claim an OMP export-backed measurement.

## Troubleshooting

If OMP reports that an extension imports a Pi TUI which it no longer provides, the extension needs the OMP integration. Ask its maintainer to update its selector and scoped-command imports; installing an extra Pi TUI does not fix OMP's host contract.

If defaults appear in another host, check whether both use the shared defaults file. Use `PI_WEBUI_SETTINGS_FILE` for independent defaults, or choose Session only for a temporary selection.
