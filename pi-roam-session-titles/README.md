# Session Titles

Give every new Coding session a short, descriptive title as soon as you send the first prompt. You can generate a new title whenever the conversation moves on.

## What you can do

- Get a title automatically from the first prompt, without waiting for the answer.
- Keep a name you or an agent chose. Only the name Pi Roam copies from your first message is replaced; if you type that same name yourself within a minute of sending, it is replaced too.
- Regenerate the title later from the whole conversation, with a model you pick, and review it before it is applied.

![A suggested title above the message box, with Regenerate and Apply title](docs/screenshots/suggestion-dark.png)

## Quick start

Start Pi Roam first. This plugin requires Pi Roam 1.x (1.10.0 or later), not the Pi terminal agent. Once the package is published, run:

```sh
pi-roam plugin install npm:@firstpick/pi-roam-session-titles
```

If Pi Roam reports that npm is unavailable, see the [folder install option](TECHNICAL.md#install-from-an-npm-tarball). Before publication, run `pi-roam plugin install "$PWD"` from this package directory instead. Use only one source per plugin ID. Check **Plugins** in Pi Roam to see that Session Titles is loaded.

It uses your Pi’s configured model providers, so it does not need a separate API key.

### Automatic titles

Start a session in **Coding** and send your first prompt. Pi Roam first shows the message itself as the name; a moment later the generated title replaces it.

This sends the text of that first prompt, and nothing else, to **the provider and address your session already chats with**. It may incur a small model charge. The plugin uses that provider’s newest GPT Luna if it is reached the same way as the chat model, otherwise the chat model itself. If the request fails, the session keeps its first-message name.

Existing sessions are not renamed when you install the plugin or open them.

### Regenerate a title

1. Open a session where you can rename it. It needs at least one text message in its main conversation.
2. Click the sparkle icon (**Generate session title**) below the message box. **Latest GPT Luna** selects the newest general-purpose Luna model available to the session, from the provider your session chats with if that one has it. You can also pick another chat model; Pi Roam remembers the choice in this browser, for regenerated titles only.
3. Check the model and provider named in the panel: that is where the text goes. Click **Generate**. The title uses text from the whole main conversation, not just the latest message. Long conversations are shortened across their length. This may incur a model charge. It excludes attachments, tool results, and hidden prompts.
4. Click **Apply title** to rename the session. Close the panel to keep the current title. A title still being generated goes on and waits for you there, so you do not pay twice. If you write more messages first, the panel tells you that the suggestion is older. Use Pi Roam's regular rename action to undo a change.

If no GPT Luna model is available in the panel, pick a different model explicitly. The latest Luna may belong to another provider than your chat, so read the provider’s name before you click **Generate**.

Run `pi-roam plugin off firstpick.titles` to stop automatic titles and remove the generator. Titles already given stay.

See the [technical reference](TECHNICAL.md) for configuration, privacy and limitations.
