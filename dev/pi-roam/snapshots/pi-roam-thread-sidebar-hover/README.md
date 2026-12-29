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
- **Archive** is Pi's own Archive.
- **The filter icon** limits the list to one project and switches to Pi's project folders. The layers icon in the foot also opens the folders, with all things shown.
- **The folder icon** opens Pi's New menu, with New project and New thing. **The pen icon** starts a session.

A card's menu is Pi's own: Pin, Rename, Move, Share, Settings, Archive and Delete, as far as your role allows.

## Session details

![Details beside a card](docs/screenshots/hover-dark.png)

- **Mouse:** rest on a card for 0.6 seconds. The next card then shows its details at once. You can move into the details, also diagonally across the card below.
- **Keyboard:** details show as soon as a card has the focus. Escape closes them and leaves the focus where it is.
- **Touch, or to read at leisure:** open the card's ⋯ menu and choose **Session details**.

They show the full title, project, machine, branch, working folder, model, provider and status, with the reason if the session failed. A line is left out when Pi doesn't know it or your role doesn't let you see it. They close when you open the session, open a menu, rename, drag or press Escape. Scrolling dismisses mouse previews; a keyboard preview stays while its focused card is in view.

## What isn't like T3 Code

- **No Settled, no snooze and no dragging to reorder.** Pi has no such states. Archive takes Settled's place without a count, because Pi doesn't publish one.
- **Unread instead of Done.** Pi marks answers you haven't seen. It doesn't say whether a task is finished, and an unread answer may need your reply.
- **No running time beside Working.** Pi's lists don't carry when a run started.
- **No pull requests or project icons.** A project's badge shows the letters of its name.
- **Details have no pull requests, terminals, handoffs or branch warnings.** The model shows by its id, because looking up its title could make Pi contact the provider. T3 Code also loads a thread ahead while you hover. This list doesn't.
- **Search opens Pi's command menu** instead of filtering the list in place.
- **The foot has Pi's destinations:** Settings, Inbox, things and Home.
- Only the sidebar changes. The rest of Pi keeps its colours and type.

In a browser without CSS `reading-flow`, New and its menu come before the filter and Search, so the Tab key always follows what you see.

## What it reads

The server gives you only the sessions, projects and names your role lets you see, 50 sessions at a time. The branch comes from a read-only git query through Pi's version control plugin. Pi decides each query by session and machine, so every card asks for its own session, when it comes into view and again after new activity in that session. Nothing is shared between cards. A refused query shows no branch, and a branch goes as soon as the session's folder or your access to the machine changes. The query only looks at this device, so the list never connects to another machine. A branch switched outside Pi shows after the session's next activity.

Someone whose role covers only some projects, and not Pi as a whole, sees Pi's project folders instead of the cards.

Details on hover ask the server for nothing new. They show what the card already holds, and the machine, folder and branch lines go at once if you lose access to the machine.

The view, the filter and the shelf's fold are kept in your browser. The plugin stores nothing on the server and changes no session itself.

## Upgrading Pi Roam

The list, the foot and the lists' data use documented extension points. The styling and the hidden project folders rely on `data-coding-*` markers in the sidebar's markup, which Pi's docs don't promise. The lists also read Pi's own pin mark, `pi.coding.pinned`. Run the tests after an upgrade.

## Development

`@earendil-works/pi-roam` 1.10.0 is not on npm, so `npm install` can't fetch it. Link the installed copy as [docs/verification.md](docs/verification.md) shows, then:

```sh
npm run check
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm test
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm run screenshots
```

The tests start a throwaway Pi with made-up sessions and call no model. They set the browser's language themselves, so the machine's doesn't matter. Without the two variables only the logic tests run.

No T3 Code source, icons, name marks or images are included. The icons are this plugin's own. The font is Inter, under the [SIL Open Font License](fonts/LICENSE-Inter.txt).
