# Session Titles

Generate a title for an existing Coding session without changing its chat model. The plugin runs only when you ask, and it doesn't rename anything until you apply the suggestion.

![A suggested title above the message box, with Regenerate and Apply title](docs/screenshots/suggestion-dark.png)

## Quick start

Start Pi Roam first. This plugin requires Pi Roam 1.x (1.10.0 or later), not the Pi terminal agent. Once the package is published, run:

```sh
pi-roam plugin install npm:@firstpick/pi-roam-session-titles
```

If Pi Roam reports that npm is unavailable, see the [folder install option](TECHNICAL.md#install-from-an-npm-tarball). Before publication, run `pi-roam plugin install "$PWD"` from this package directory instead. Use only one source per plugin ID. Check **Plugins** in Pi Roam to see that Session Titles is loaded.

It uses your Pi’s configured model providers, so it does not need a separate API key.

1. In **Coding**, open a session where you can rename it. It needs at least one text message in its main conversation.
2. Click the sparkle icon (**Generate session title**) below the message box. **Latest GPT Luna** selects the newest general-purpose Luna model available to the session. You can also pick another chat model; Pi Roam remembers the choice in this browser.
3. Click **Generate**. The title uses text from the whole main conversation, not just the latest message. Long conversations are shortened across their length. This sends text to the selected provider and may incur a model charge. It excludes attachments, tool results, and hidden prompts.
4. Click **Apply title** to rename the session. Close the panel to keep the current title, or use Pi Roam's regular rename action to undo a change.

If no GPT Luna model is available, pick a different model explicitly. The plugin never silently sends conversation text to a fallback provider.

Run `pi-roam plugin off firstpick.titles` to remove the generator without undoing titles you applied.

See the [technical reference](TECHNICAL.md) for configuration, privacy and limitations.
