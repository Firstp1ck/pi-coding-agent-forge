# People Chat

An encrypted chat window for the people in a Pi Roam session. The agent gets a message only when someone sends it to Pi.

![The chat window beside a session](docs/screenshots/window-dark.png)

## What you can do

- Talk to the other people in a session in a window over the chat, without starting the agent.
- Keep that talk out of the agent's context. Pi's own chat mode passes it on with the next message to the agent; this window doesn't.
- Encrypt it with a password only you and the others know.
- Pick the messages Pi should see and send only those, with a note on what to do.
- Let Pi ask for messages. You enter the password on your own page and choose what it gets.
- See who has the session open, and a dot on the button when something new was written.

## Install

Start Pi Roam first. This plugin requires Pi Roam 1.x (1.10.0 or later), not the Pi terminal agent. Once the package is published, run:

```sh
pi-roam plugin install npm:@firstpick/pi-roam-people-chat
```

Before publication, run `pi-roam plugin install "$PWD"` from this package directory instead. Use only one source per plugin ID. If Pi Roam reports that npm is unavailable, see the [folder install option](TECHNICAL.md#install-from-an-npm-tarball).

Run `pi-roam plugin off firstpick.people-chat` to hide it. The messages stay and are there again when you turn it on.

## How to use it

1. Invite someone to the session with Pi's own **Share**.
2. Press the button with the two people in the title bar. The window opens at the bottom left of the chat, above Pi's message box.
3. Choose a password for the chat, at least 12 characters. The others enter the same one.
4. Write, and press Enter. Shift+Enter starts a new line.

Tell the others the password yourself: in person, by phone or in another messenger. **Don't write it in the session**, where Pi reads along. Each page asks for it again after a reload. The lock in the window's title forgets it at once.

On a wide screen the window stays open until you close it. On a phone, or beside an open pane, a press outside closes it. **+ → People chat** opens the same chat as a tab.

### Send something to Pi

1. Press the robot on a message. Nothing is sent yet.
2. Tick more messages if you like, and write what Pi should do with them.
3. Press **Send to Pi**.

Pi gets the ticked messages with their writers' names, as a message from you, and starts to work. Everyone sees which messages were sent and by whom.

![Picking a message for Pi](docs/screenshots/send-to-pi-dark.png)

### Let Pi ask

Write to Pi, for example:

> Ask us for what we agreed on in the people chat.

Pi opens a request in the session. Press **Open the people chat…**, enter the password, tick the messages and press **Send to Pi**, or decline. If the chat has no password yet, the request lets you choose one. Pi never gets the password and sees nothing you didn't tick.

![Pi's request, with the chat open and one message ticked](docs/screenshots/ask-dark.png)

## Who can read it

Everyone who can read the session **and** knows the password, including the messages from before they were invited. Viewers can read but not write.

Messages are encrypted in your browser. Pi Roam's database and backups hold only the encrypted text, so neither someone with those files nor an agent that runs commands on that machine can read it there. What stays visible is who wrote, when, and roughly how long the message is.

Keep in mind:

- **A lost password can't be recovered.** An Editor of the session can only delete all messages and start over.
- **It is as strong as the password.** Someone with the files can try guesses, so use several random words.
- **What you send to Pi is no longer encrypted.** It is then an ordinary message in the session.
- **It doesn't protect a machine that is taken over.** An agent or program that can change Pi Roam or its plugins, or look into your browser, could get at the password when you type it.
- Your browser can only decrypt on `https` addresses and on `localhost`.

See the [technical reference](TECHNICAL.md) for access, storage and limits.
