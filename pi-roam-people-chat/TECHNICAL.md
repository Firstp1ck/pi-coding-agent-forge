# Technical reference: People Chat

[Back to README](README.md)

## Access

| On the session | People chat |
| --- | --- |
| Viewer | read, once let in |
| Participant | also start the chat, write, send messages to Pi, answer Pi's request |
| Editor, Admin | also delete the chat and start over, once nobody can read it any more |
| No access, or access taken back | nothing, at once |
| Agents and subagents, in this session or another | nothing; the session's main agent may ask |

There is no separate list of members. Use **Share** on the session to change who is in the chat. The names under the window's title are the people who have the session open now, not everyone who can read the chat.

## What reaches the agent

Only what you pick and send with **Send to Pi**. Up to 50 messages go at once, with a note of up to 10,000 characters. If the agent is working, they wait until it is done. The chat marks them as sent at once, with the names of those who sent them, as they were at that moment. The mark holds names, not accounts: two people of the same name show as one, and someone who was renamed between two sends shows under both names. If someone presses **Stop** before the agent took them, Pi Roam puts them back into your message box, and the mark stays.

The sent message is an ordinary message of yours in the session's conversation. It stays in the transcript and in the agent's context, and the model provider gets it, unencrypted. A people chat message can't be taken back from there.

Pi's own chat mode, the switch in the message box, is something else and still works as before. What you write there is kept in the transcript and goes to the agent with the next message to it.

## Your password and key

- Your password belongs to you, not to a chat. There is one per person and Pi, and it opens every people chat you are in, on any device you sign in from.
- It protects your private key. Pi Roam keeps that key only encrypted with your password, together with your public key, which other people's browsers use to hand you a chat's key.
- **Forgot your password?** makes a new key pair. Each chat then shows you **Waiting for access** until someone who can read it has it open. The new pair replaces the old one for good.
- You can't change a password and keep the key. Use **Forgot your password?** for a new one.

## Getting access

Your browser hands a chat's key to people when the session is open on your page and you have entered your password. The chat's window may be closed. It gives the key only to people who may read the session at that moment.

| Line in the chat | Meaning |
| --- | --- |
| *Name* started this chat | the first key was made |
| *Name* can now read this chat | let in for the first time |
| *Name* was let in again | they chose a new password, asked for another key, or got their access back |
| *Name* no longer has access | the chat has a new key |

If a line surprises you, check **Share** on the session. There is no code to compare to make sure that a public key is really that person's: your browser trusts what Pi Roam tells it.

After someone loses access, Pi Roam refuses them the chat at once. The new key follows a few seconds after someone who can write has the session open and their password entered. It matters only if that person also has a copy of the database: they could still open messages sealed with keys they had, up to the change. That includes someone who was being let in just as they lost access.

**Waiting forever?** The chat names the people who can let you in. Ask one of them to open the session and enter their password. If nobody has the key any more, the chat says so, and an Editor or Admin of the session can press **Delete all and start over**. If someone can still read older messages, it names them first: deleting takes those away too. While someone still has the newest key, deleting isn't possible; if that person will never come back, take away their access to the session first.

**Older messages, but no field to write in?** You have an older key and wait for the newest one.

**"The key you were given doesn't open this chat"** should not happen. **Ask for another key** gives it back, and the next person with the session open and their password entered hands over another.

## Storage

- Messages are in Pi Roam's own database on the machine it runs on, encrypted. The writer's name, the time, the length and who sent it to Pi are not, nor who was let in. If you use Pi Roam's backup, treat them as part of it.
- An archived session keeps its messages; you can read them again once it is restored. A deleted session's messages and keys are deleted within about an hour while the plugin is on, or when it next starts. Copies in backups are not touched.
- When a person is removed from the Pi, their key pair is deleted. What they wrote stays.
- Turning the plugin off or removing it leaves the messages and keys in the database.
- Which messages you have read and whether the window is open are kept in your browser, so another device shows its own dot. The dot goes once the newest message is on your screen with nothing over its text; of a message taller than the list, its end is enough. An unsent message and your unlocked key are kept in the page's memory until you reload it.

## Encryption

- Each person has an ECDH key pair (P-256). The private key is encrypted in the browser with AES-256-GCM under a key made from the password with PBKDF2-SHA-256, 1,000,000 rounds and a random salt.
- Each chat has a random 256-bit key. The browser encrypts it for each person with their public key. A new key also holds the one before it, encrypted, so people let in later can read older messages.
- Each message has a key of its own and is encrypted with AES-256-GCM. The server gets neither a password, a private key nor a chat's key.
- **Send to Pi** hands the server the keys of the ticked messages. They open those messages and no others.
- A message that was changed in the database, assigned to another person's account or moved to another session doesn't decrypt, and the chat says so. Deleting messages, putting one message of a person in place of another of theirs, or changing the order, the time or the name shown is not detected.
- Passwords are never stored. A password manager may offer to keep yours: on a machine where agents may run commands as you, consider whether they could open it.
- Pi Roam's server delivers the page that asks for the password, so you trust that server and its plugins while you type. An agent with **Work** on that machine runs as you and could change them. If that matters, let the agents work on another machine.

Pi has no reason to ask for your password in a message or a question. If it does, don't answer.

## Pi's request

The agent's tool `firstpick__people_chat__ask` only opens the request; it returns no messages. The answers go to the main conversation as a message from the person who chose them. The request also shows in the Inbox of everyone who may answer it, and the first answer or decline closes it. To take the tool away, turn the plugin off.

## Limits

- Up to 500 people can read one chat. After 1,000 changes of its key, the oldest messages can't be opened any more.
- No encryption in the browser means no chat: open Pi Roam through `https` or `localhost`.
- One message has up to 10,000 characters. No files, images, formatting or mentions.
- Messages can't be edited or deleted one by one.
- There are no notifications outside the page.
- If the connection drops while a message is on its way, the text stays in the field. Press **Send** again: the message is stored once, also when it had arrived. It counts as another message once you edited the text, even back to the same words, or reloaded the page, and when you have sent 20 others in this chat from another page meanwhile.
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
