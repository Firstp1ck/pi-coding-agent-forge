# Thread Sidebar

Turns the sidebar of Pi Roam's Coding app into a flat list of threads, in the layout of T3 Code's sidebar: one card per session with its project, status, title, git branch and model provider.

![The thread list in the dark theme](docs/screenshots/desktop-dark.png)

## Install

Start Pi Roam first. This plugin requires Pi Roam 1.x (1.10.0 or later), not the Pi terminal agent. Once the package is published, run:

```sh
pi-roam plugin install npm:@firstpick/pi-roam-thread-sidebar
```

If Pi Roam reports that npm is unavailable, see the [folder install option](TECHNICAL.md#install-from-an-npm-tarball). Before publication, run `pi-roam plugin install "$PWD"` from this package directory instead. Use only one source per plugin ID. Check **Plugins** in Pi Roam to see that Thread Sidebar is loaded.

`pi-roam plugin off firstpick.thread-sidebar` brings Pi's own sidebar back at once.

## What you see

- **Cards**, newest activity first, pinned ones on top. The status is Pi's own, Working, Failed or Unread, or **Needed**. Otherwise the card shows the session's age.
- **Unread** marks a session with an answer you haven't seen, also the first answer of one you started and left right away. It goes once the answer was on your screen.
- **Needed** marks a session that waits for your answer, such as questions from the [Questionnaire](../pi-roam-questionnaire/README.md) plugin or an approval. It moves to the very top, above pinned ones and drafts, and returns to its place once the question is answered.
- **The third line** is the git branch of the session's folder on this device. Where there is none, or you may not read it, it is the machine. A session without a project has no third line unless its folder has a branch.
- **Working** collects running sessions on a shelf at the bottom, without the ones that need you. Folded, it still shows the one you are reading.
- **Snoozed** collects the sessions you put off, each with the time left until it comes back. It shows while you have any. See [Snooze](#snooze).
- **Settled** collects the sessions you are done with for now, the last one settled first. It is folded each time you load the page. Open, it shows their number and the first ten.
- **Drafts** are messages you wrote and haven't sent. See [Drafts](#drafts).
- **Archive** is Pi's own Archive. The list leaves it out until you turn on **Show Archive** in the sidebar's options.
- **The filter icon** opens the sidebar's options: one project or all, Show Archive, and Pi's project folders. Use the folders to browse what's inside each project, and **Show thread list** to return to your cards.
- **The layers icon** changes which of Pi's things appear below your cards without switching layouts. It cycles through **Show content**, **Show all things**, and **Hide things**.
- **The folder icon** opens Pi's New menu, with New project and New thing. **The pen icon** starts a session.

A card's menu is Pi's own: Pin, Rename, Move, Share, Settings, Archive and Delete, as far as your role allows. This plugin adds Snooze, Wake, Settle or Reopen, and Session details.

## Snooze

![The snooze menu on a card, and two snoozed sessions at the bottom](docs/screenshots/snoozed-dark.png)

**Snooze** a session to take it out of your list until later. Use the clock that shows while the pointer is on its card, or **Snooze…** in its ⋯ menu. Choose a time from the menu, **Indefinitely**, or **Custom…** for a date and time or a duration of your own.

- **It comes back on top at its time**, right below your pinned threads, marked **Woke** until you have opened it and moved on to another session.
- **It comes back early** when its agent gets a message, when a run fails, and while it has a new question or approval that you can answer. A question or failure that was there when you snoozed it doesn't count, nor does chat between people. While a message has it working, it is under Working like any other session.
- **Its work goes on.** You can snooze a running session. An answer alone doesn't bring it back.
- **Wake** brings it back by hand: the alarm on its card in Snoozed, or its ⋯ menu.
- **Snoozes are yours alone.** Nobody else's list changes, and anyone who sees a session can snooze it. Settling a session ends every snooze of it.

To change the times in the menu, open **Custom…** and choose **Edit snooze options**. They are kept in this browser.

## Settled and Archive

![Settled sessions with Archive below them](docs/screenshots/settled-dark.png)

**Settle** a session from its ⋯ menu, or with the check mark that shows while the pointer is on its card. It moves to Settled for everyone who sees the session. It stays open to read, search and write to.

- **Any new message brings it back**, whether it comes from you, another person, another agent or a plugin, and whether or not a browser is open. Reading, renaming, moving, pinning and chat messages to people only do not.
- **Reopen** is in the same places.
- **A session that still has something going on can't be settled:** a run, a queued message, a subagent, a waiting approval or timer, or a question nobody has answered. The menu says why.
- **Who may:** people with the Editor role or above in the session. Others see the shelf and can't change it.
- **Pins stay yours.** A pinned session leaves the top while it is settled and returns there when it reopens. Pinning a settled session doesn't reopen it.

Archive is separate. Pi hides an archived session and it can't get messages. Restoring one that was settled puts it back under Settled. Show Archive only changes what your list shows, and the project folders always have Pi's Archive.

Nothing is settled for you, and no existing session changes when you install this version.

## Drafts

Write a message for a new session, open a thread instead, and the list shows a **Draft** card on top: the place you started from and how the message begins. Click it, or press Enter on it, and Pi's start screen opens there with your text. Pi makes no session before you send. The card goes when you send or clear the message.

A session whose message you haven't sent gets a **Draft** mark on its own card, without the words.

- **A reload of the page takes the cards and marks away, never your text.** Pi keeps that itself, as it did before. Open the start screen or the session again and the text is there, and so is the card.
- **One draft per starting place:** one for Pi as a whole ("No project") and one per project. A place, folder or model you picked on the start screen isn't restored.
- **Permission to start:** the card appears only where you can start a session at the place you opened the composer. If you can't start at Global and pick a project from there, Pi still keeps your text; open that same start screen and pick the project again to get back to it.
- **The filter** applies to drafts as well. The project folders show none.
- **Not covered:** subagents' messages. A message Pi gives back because its send failed after you had left the screen has no card until you open that screen again.

## Session details

![Details beside a card](docs/screenshots/hover-dark.png)

- **Mouse:** rest on a card for 0.6 seconds. The next card then shows its details at once. You can move into the details, also diagonally across the card below.
- **Keyboard:** details show as soon as a card has the focus. Escape closes them and leaves the focus where it is.
- **Touch, or to read at leisure:** open the card's ⋯ menu and choose **Session details**.

They show the full title, project, machine, branch, working folder, model, provider and status, with the reason if the session failed. A line is left out when Pi doesn't know it or your role doesn't let you see it. They close when you open the session, open a menu, rename, drag or press Escape. Scrolling dismisses mouse previews; a keyboard preview stays while its focused card is in view.

## What isn't like T3 Code

- **Settling is by hand only.** T3 Code also settles after a week without activity or once a pull request is merged, closes idle terminals, runs cleanup actions, settles by dragging and queues the change while offline. This plugin does none of that and has no Undo. Reopen takes its place.
- **Pins and Settled don't change each other.** T3 Code unpins a thread as it settles and reopens it when pinned. In Pi a pin belongs to one person and Settled to everyone.
- **Snoozing has no Undo**, no snooze until a usage limit resets, and its times are kept per browser. **Wake** takes the place of Undo.
- **No dragging to reorder.**
- **Settled has no number while it is folded** and doesn't stay open over a reload. T3 Code shows the number always and remembers the fold. Here both would mean reading every session on each page load.
- **Unread instead of Done.** Pi marks answers you haven't seen. It doesn't say whether a task is finished, and an unread answer may need your reply.
- **No running time beside Working.** Pi's lists don't carry when a run started.
- **No pull requests or project icons.** A project's badge shows the letters of its name.
- **Details have no pull requests, terminals, handoffs or branch warnings.** The model shows by its id, because looking up its title could make Pi contact the provider. T3 Code also loads a thread ahead while you hover. This list doesn't.
- **Search opens Pi's command menu** instead of filtering the list in place.
- **The foot has Pi's destinations:** Settings, Inbox, things and Home. Plugins can add icons of their own, as [Usage](../pi-roam-usage/README.md) does.
- **The collapse button stays at the top left.** Collapse the sidebar and press the same spot to open it again.
- Only the sidebar changes. The rest of Pi keeps its colours and type. With a theme or an interface font from the [Themes](../pi-roam-themes/README.md) plugin, the sidebar uses those too.

In a browser without CSS `reading-flow`, New and its menu come before the filter and Search, so the Tab key always follows what you see.

## What it reads

The sidebar only shows sessions and projects you are allowed to see. It never connects to a remote machine to look up a branch. Draft previews are kept in this browser page, not uploaded or saved by the plugin. If you turn Thread Sidebar off, settlement records are kept and the standard sidebar shows your sessions.

No T3 Code source, icons, name marks or images are included. The icons are this plugin's own. The font is Inter, under the [SIL Open Font License](src/fonts/LICENSE-Inter.txt).

See the [technical reference](TECHNICAL.md) for configuration, privacy and limitations.
