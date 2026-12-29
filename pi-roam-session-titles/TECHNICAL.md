# Technical reference: Session Titles

[Back to README](README.md)

## Model choice and privacy

Choose a configured model available to the session. **Latest GPT Luna** is a model selector, not a fallback to a different provider. If it finds no suitable model, select a model explicitly. The last choice is stored in your browser, not applied to the session’s chat model.

Generating sends your messages and completed assistant replies from the main conversation to the selected provider and may incur a charge. When that text is too long, the plugin shortens messages or samples turns from the beginning, middle and end. Attachments, tool results, hidden prompts and side chats are not included. Closing the panel without applying keeps the session name unchanged. Rename the session normally if you want to undo an applied title.

## Install from an npm tarball

If the running Pi Roam cannot find npm, use the npm CLI on the Pi Roam host to download the published package and register the extracted folder. Keep that folder: Pi Roam runs the plugin from there and does not manage updates for it.

```sh
base="$HOME/.local/share/pi-roam-plugins"
mkdir -p "$base"
plugin_dir=$(mktemp -d "$base/pi-roam-session-titles.XXXXXX")
artifact=$(npm pack --silent --pack-destination "$plugin_dir" @firstpick/pi-roam-session-titles)
tar -xzf "$plugin_dir/$artifact" --strip-components=1 -C "$plugin_dir"
pi-roam plugin install "$plugin_dir"
```

To replace this copy later, remove the old folder source in **Plugins** before installing the new one. This keeps plugin data but avoids loading the same ID from two locations.

See the [development guide](DEVELOPMENT.md) for contributor setup and validation.
