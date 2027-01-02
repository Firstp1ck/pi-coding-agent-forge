# Technical reference: Session Titles

[Back to README](README.md)

## Automatic titles

A new session is titled once, when all of these hold:

- Its first message comes from a person and contains text. Sessions opened by another agent or a plugin are left alone.
- The session still has the name Pi Roam copied from that message. Any other name that you or an agent chose is kept, also when you rename the session while the title is being generated.
- The first message is less than a minute old when that name appears. Older sessions keep their names when you install the plugin or open them.
- The session’s agents may rename it, which they can by default.

The request contains only the text of the first message, shortened if it is very long. It goes only to the provider of the session’s chat model: its newest general-purpose GPT Luna if that uses the same address, key and headers as the chat model, otherwise the chat model itself. The title model you pick in the panel is stored in your browser and does not affect automatic titles. If you click **Generate** while the automatic title is still being made, your request replaces it.

A failed or timed-out request (35 seconds) is not retried, unless Pi Roam or the plugin restarts within a minute of the first message. The first-message name remains and the reason is in the Pi Roam log. You can then generate a title by hand.

The plugin recognizes Pi Roam’s name by its text: the first message on one line, cut at 100 characters. If you give a session that same name yourself within a minute of sending the message, it counts as Pi Roam’s and is replaced. A session whose first message is the same as its placeholder name, such as “Session”, may keep that name.

There is no separate switch for automatic titles. To stop them, turn the plugin off, which also removes the panel.

## Model choice and privacy for regenerated titles

Choose a configured model available to the session. **Latest GPT Luna** selects the newest Luna any of the session’s providers offers. If several offer that version, it uses the provider the main conversation chats with, if it is one of them. This can still be a provider you do not chat with, for example when only that one has the newest version. The panel names the model and its provider before you click **Generate**. While a request runs, it names the ones in use. Afterwards it names the ones the text was sent to, or, after an error, the ones of the last attempt. An attempt can also fail before any text is sent, for example in an empty session. If the chat’s model has changed meanwhile, the panel also names the ones the next request would use. If it finds no suitable model, select a model explicitly. The last choice is stored in your browser, not applied to the session’s chat model.

Generating sends your messages and completed assistant replies from the main conversation to the selected provider and may incur a charge. When that text is too long, the plugin shortens messages or samples turns from the beginning, middle and end. Attachments, tool results, hidden prompts and side chats are not included. Closing the panel without applying keeps the session name unchanged. It does not cancel a request: open the panel again, also after visiting another session, to see that it is running or to find its suggestion. The suggestion stays until you apply it, regenerate it, pick another model or reload the page. Reloading cancels a running request. If a message or an answer was added since you clicked **Generate**, the panel says so: regenerate the title to include it, or apply the older one anyway. Rename the session normally if you want to undo an applied title.

The panel is in English and German, as Pi Roam is set.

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
