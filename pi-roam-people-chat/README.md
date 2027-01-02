# People Chat

An encrypted chat window for the people in a Pi Roam session. The agent gets a message only when someone sends it to Pi.

![The chat window beside a session](docs/screenshots/window-dark.png)

## What you can do

- Talk to the other people in a session in a window over the chat, without starting the agent.
- Keep that talk out of the agent's context. Pi's own chat mode passes it on with the next message to the agent; this window doesn't.
- Keep it encrypted without sharing a password: everyone chooses their own, and people you invite get access by themselves.
- Pick the messages Pi should see and send only those, with a note on what to do.
- Let Pi ask for messages. You open the chat on your own page and choose what it gets.
- See who has the session open, and a dot on the button when something new was written.

## Install

Start Pi Roam first. This plugin requires Pi Roam 1.x (1.10.0 or later), not the Pi terminal agent. Once the package is published, run:

```sh
pi-roam plugin install npm:@firstpick/pi-roam-people-chat
```

Before publication, run `pi-roam plugin install "$PWD"` from this package directory instead. Use only one source per plugin ID. If Pi Roam reports that npm is unavailable, see the [folder install option](TECHNICAL.md#install-from-an-npm-tarball).

Run `pi-roam plugin off firstpick.people-chat` to hide it. The messages stay and are there again when you turn it on.

## How to use it

1. Press the button with the two people in the title bar. The window opens at the bottom left of the chat, above Pi's message box.
2. The first time, choose **your own** password, at least 12 characters. It is for all your people chats on this Pi.
3. Press **Start the chat**, write, and press Enter. Shift+Enter starts a new line.
4. Invite someone to the session with Pi's own **Share**. They open the chat and choose a password of their own.

![Choosing your own password for people chats](docs/screenshots/password-dark.png)

**Nobody shares a password.** Don't tell anyone yours, and don't write it in a session, where Pi reads along. Each page asks for it again after a reload. The lock in the window's title forgets it at once.

### Letting people in

A new person sees **Waiting for access** until someone who can already read the chat has the session open and has entered their password. That person's browser then hands over the chat's key by itself. This is needed once per person and chat, and the chat shows a line such as "Ben can now read this chat".

Someone who has used a people chat on this Pi before can be let in even while they are away.

When someone loses access to the session, the chat gets a new key the next time a person who can write has it open. What is written from then on can't be opened with the old one.

On a wide screen the window stays open until you close it. On a phone, or beside an open pane, a press outside closes it. If another view covers the chat there, such as Files, the button takes you back to the chat and opens the window. **+ → People chat** opens the same chat as a tab.

### Send something to Pi

1. Press the robot on a message. Nothing is sent yet.
2. Tick more messages if you like, and write what Pi should do with them.
3. Press **Send to Pi**.

Pi gets the ticked messages with their writers' names, as a message from you, and starts to work. Everyone sees which messages were sent and by whom.

![Picking a message for Pi](docs/screenshots/send-to-pi-dark.png)

### Let Pi ask

Write to Pi, for example:

> Ask us for what we agreed on in the people chat.

Pi opens a request in the session. Press **Open the people chat…**, enter your password, tick the messages and press **Send to Pi**, or decline. If nobody has started the chat yet, you can do it there. Pi never gets your password and sees nothing you didn't tick.

![Pi's request, with the chat open and one message ticked](docs/screenshots/ask-dark.png)

## Who can read it

Everyone who can read the session, once they are let in, including the messages from before they were invited. Viewers can read but not write.

Messages are encrypted in your browser. Pi Roam's database and backups hold only encrypted text and locked keys, so neither someone with those files nor an agent that runs commands on that machine can read the chat there. What stays visible is who wrote, when, and roughly how long the message is.

Keep in mind:

- **Pi decides who gets in.** Your browser gives the key to whoever Pi says may read the session. Someone who can tamper with Pi could add themselves; the chat would show a line about it, unless they hid that too.
- **If you forget your password,** choose **Forgot your password?** You get a new key, and someone else in each chat lets you in again. A chat that nobody else can read is lost; an Editor can then delete it and start over.
- **It is as strong as your password.** Someone with the files can try guesses at it, so use several random words.
- **What you send to Pi is no longer encrypted.** It is then an ordinary message in the session.
- **It doesn't protect a machine that is taken over.** An agent or program that can change Pi Roam or its plugins, or look into your browser, could get at the password when you type it.
- Your browser can only decrypt on `https` addresses and on `localhost`.

See the [technical reference](TECHNICAL.md) for access, storage and limits.
