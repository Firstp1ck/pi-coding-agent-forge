# Technical reference: People Chat

[Back to README](README.md)

## Access

| On the session | People chat |
| --- | --- |
| Viewer | read, with the password |
| Participant | also write, send messages to Pi, choose the password of a new chat, answer Pi's request |
| Editor, Admin | also delete the chat and start over |
| No access, or access taken back | nothing, at once |
| Agents and subagents, in this session or another | nothing; the session's main agent may ask |

There is no separate list of members. Use **Share** on the session to change who is in the chat. The names under the window's title are the people who have the session open now, not everyone who can read the chat.

## What reaches the agent

Only what you pick and send with **Send to Pi**. Up to 50 messages go at once, with a note of up to 10,000 characters. If the agent is working, they wait until it is done. The chat marks them as sent at once. If someone presses **Stop** before the agent took them, Pi Roam puts them back into your message box, and the mark stays.

The sent message is an ordinary message of yours in the session's conversation. It stays in the transcript and in the agent's context, and the model provider gets it, unencrypted. A people chat message can't be taken back from there.

Pi's own chat mode, the switch in the message box, is something else and still works as before. What you write there is kept in the transcript and goes to the agent with the next message to it.

## Storage

- Messages are in Pi Roam's own database on the machine it runs on, encrypted. The writer's name, the time, the length and who sent it to Pi are not. If you use Pi Roam's backup, treat them as part of it.
- An archived session keeps its messages; you can read them again once it is restored. A deleted session's messages are deleted within about an hour while the plugin is on, or when it next starts. Copies in backups are not touched.
- Turning the plugin off or removing it leaves the messages in the database.
- Which messages you have read and whether the window is open are kept in your browser, so another device shows its own dot. An unsent message and the password's key are kept in the page's memory until you reload it.

## Encryption

- The password is stretched in the browser with PBKDF2-SHA-256, 1,000,000 rounds, with a random salt per chat. Each message has a key of its own and is encrypted with AES-256-GCM. The server gets neither the password nor the chat's key.
- **Send to Pi** hands the server the keys of the ticked messages. They open those messages and no others.
- A message that was changed in the database, assigned to another person's account or moved to another session doesn't decrypt, and the chat says so. Deleting messages, or changing their order, their time or the name shown with them, is not detected.
- The password is never stored. A password manager may offer to keep it: on a machine where agents may run commands as you, consider whether they could open it.
- Pi Roam's server delivers the page that asks for the password, so you trust that server and its plugins while you type. An agent with **Work** on that machine runs as you and could change them. If that matters, let the agents work on another machine.

Pi has no reason to ask for the password in a message or a question. If it does, don't answer.

## Pi's request

The agent's tool `firstpick__people_chat__ask` only opens the request; it returns no messages. The answers go to the main conversation as a message from the person who chose them. The request also shows in the Inbox of everyone who may answer it, and the first answer or decline closes it. To take the tool away, turn the plugin off.

## Limits

- One password per chat. It can't be changed without starting over, and someone who loses access to the session but knows it could still read an old copy of the database.
- No encryption in the browser means no chat: open Pi Roam through `https` or `localhost`.
- One message has up to 10,000 characters. No files, images, formatting or mentions.
- Messages can't be edited or deleted one by one.
- There are no notifications outside the page.
- The window looks for the transcript in Pi Roam's page in a way that Pi Roam doesn't promise to keep. If an update breaks it, the tab under **+** still works.

## Install from an npm tarball

If the running Pi Roam cannot find npm, use the npm CLI on the Pi Roam host to download the published package and register the extracted folder. Keep that folder: Pi Roam runs the plugin from there and does not manage updates for it.

```sh
base="$HOME/.local/share/pi-roam-plugins"
mkdir -p "$base"
plugin_dir=$(mktemp -d "$base/pi-roam-people-chat.XXXXXX")
artifact=$(npm pack --silent --pack-destination "$plugin_dir" @firstpick/pi-roam-people-chat)
tar -xzf "$plugin_dir/$artifact" --strip-components=1 -C "$plugin_dir"
pi-roam plugin install "$plugin_dir"
```

To replace this copy later, remove the old folder source in **Plugins** before installing the new one. This keeps plugin data but avoids loading the same ID from two locations.

See the [development guide](DEVELOPMENT.md) for contributor setup and validation.
