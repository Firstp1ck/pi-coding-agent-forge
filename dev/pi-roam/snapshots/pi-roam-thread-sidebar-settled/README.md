# Thread Sidebar

> Historical development snapshot. Use the [current Thread Sidebar package](../../../../pi-roam-thread-sidebar/README.md) for normal installation. This snapshot shares its plugin ID and must not be loaded alongside it.

Turns the sidebar of Pi Roam's Coding app into a flat list of threads, in the layout of T3 Code's sidebar: one card per session with its project, status, title, git branch and model provider.

![The thread list in the dark theme](docs/screenshots/desktop-dark.png)

## Install

Made for Pi Roam 1.10.0. From this folder:

```sh
pi-roam plugin check .
pi-roam plugin install "$PWD"
```

`pi-roam plugin off firstpick.thread-sidebar` brings Pi's own sidebar back at once.

## What you see

- **Cards**, newest activity first, pinned ones on top. The status is Pi's own: Working, Failed or Unread. Otherwise the card shows the session's age.
- **The third line** is the git branch of the session's folder on this device. Where there is none, or you may not read it, it is the machine. A session without a project has no third line unless its folder has a branch.
- **Working** collects running sessions on a shelf at the bottom. Folded, it still shows the one you are reading.
- **Settled** collects the sessions you are done with for now, the last one settled first. It is folded each time you load the page. Open, it shows their number and the first ten.
- **Archive** is Pi's own Archive. The list leaves it out until you turn on **Show Archive** in the sidebar's options.
- **The filter icon** opens the sidebar's options: one project or all, Show Archive, and Pi's project folders. The layers icon in the foot also opens the folders, with all things shown.
- **The folder icon** opens Pi's New menu, with New project and New thing. **The pen icon** starts a session.

A card's menu is Pi's own: Pin, Rename, Move, Share, Settings, Archive and Delete, as far as your role allows. This plugin adds Settle or Reopen, and Session details.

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

## Session details

![Details beside a card](docs/screenshots/hover-dark.png)

- **Mouse:** rest on a card for 0.6 seconds. The next card then shows its details at once. You can move into the details, also diagonally across the card below.
- **Keyboard:** details show as soon as a card has the focus. Escape closes them and leaves the focus where it is.
- **Touch, or to read at leisure:** open the card's ⋯ menu and choose **Session details**.

They show the full title, project, machine, branch, working folder, model, provider and status, with the reason if the session failed. A line is left out when Pi doesn't know it or your role doesn't let you see it. They close when you open the session, open a menu, rename, drag or press Escape. Scrolling dismisses mouse previews; a keyboard preview stays while its focused card is in view.

## What isn't like T3 Code

- **Settling is by hand only.** T3 Code also settles after a week without activity or once a pull request is merged, closes idle terminals, runs cleanup actions, settles by dragging and queues the change while offline. This plugin does none of that and has no Undo. Reopen takes its place.
- **Pins and Settled don't change each other.** T3 Code unpins a thread as it settles and reopens it when pinned. In Pi a pin belongs to one person and Settled to everyone.
- **No snooze and no dragging to reorder.**
- **Settled has no number while it is folded** and doesn't stay open over a reload. T3 Code shows the number always and remembers the fold. Here both would mean reading every session on each page load.
- **Unread instead of Done.** Pi marks answers you haven't seen. It doesn't say whether a task is finished, and an unread answer may need your reply.
- **No running time beside Working.** Pi's lists don't carry when a run started.
- **No pull requests or project icons.** A project's badge shows the letters of its name.
- **Details have no pull requests, terminals, handoffs or branch warnings.** The model shows by its id, because looking up its title could make Pi contact the provider. T3 Code also loads a thread ahead while you hover. This list doesn't.
- **Search opens Pi's command menu** instead of filtering the list in place.
- **The foot has Pi's destinations:** Settings, Inbox, things and Home.
- Only the sidebar changes. The rest of Pi keeps its colours and type.

In a browser without CSS `reading-flow`, New and its menu come before the filter and Search, so the Tab key always follows what you see.

## What it reads

The server gives you only the sessions, projects and names your role lets you see, a page at a time.

- **Active and working sessions** come from Pi's own list, read in your name, without the settled ones. If a page is short because many settled sessions came first, the server reads on, up to 200 sessions. **Show more** goes on from there. Until the whole list was looked at, the Working number has a `+`, and an empty list says that older sessions may follow.
- **Settled sessions** are found in the same list. Pi can't filter it by what a plugin knows, so the server reads all sessions you can see in the place you are looking at. It does that only while Settled is open. Your browser gets the ones that show and their number, nothing about how far the reading is. Folding Settled ends it.

With 2,000 sessions, opening Settled took under 0.1 seconds on the machine it was measured on. It takes longer with more sessions.

The branch comes from a read-only git query through Pi's version control plugin. Pi decides each query by session and machine, so every card asks for its own session, when it comes into view and again after new activity in that session. Nothing is shared between cards. A refused query shows no branch, and a branch goes as soon as the session's folder or your access to the machine changes. The query only looks at this device, so the list never connects to another machine. A branch switched outside Pi shows after the session's next activity.

Someone whose role covers only some projects, and not Pi as a whole, sees Pi's project folders instead of the cards.

Details on hover ask the server for nothing new. They show what the card already holds, and the machine, folder and branch lines go at once if you lose access to the machine.

The view, the filter, the Working fold and Show Archive are kept in your browser.

The plugin keeps one small record per session on the server: whether and when it was settled, and how far its messages were looked through. It holds no text. Each session's own worker reports its new messages, by number only. Settling starts that worker for a moment if it isn't running. A deleted session's record is deleted with it. With the plugin off the records stay and Pi's lists show every session. When it is back, settled sessions that were active meanwhile are checked for messages they got.

If a session's worker is killed in the instant after it took a message, the session can stay under Settled until the worker starts again. Pi doesn't run that message until then either. The next look at the session or a restart of Pi starts it.

## Upgrading Pi Roam

The list, the foot, the lists' data and settling use documented extension points. The styling and the hidden project folders rely on `data-coding-*` markers in the sidebar's markup, which Pi's docs don't promise. The lists also read Pi's own pin mark, `pi.coding.pinned`. Run the tests after an upgrade.

## Development

`@earendil-works/pi-roam` 1.10.0 is not on npm, so `npm install` can't fetch it. Link the installed copy as [docs/verification.md](docs/verification.md) shows, then:

```sh
npm run check
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm test
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm run screenshots
```

The tests start a throwaway Pi with made-up sessions and call no model. They set the browser's language themselves, so the machine's doesn't matter. Without the two variables only the logic tests run.

No T3 Code source, icons, name marks or images are included. The icons are this plugin's own. The font is Inter, under the [SIL Open Font License](fonts/LICENSE-Inter.txt).
