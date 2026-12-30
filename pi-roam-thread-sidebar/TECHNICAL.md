# Technical reference: Thread Sidebar

[Back to README](README.md)

## What it reads

The server gives you only the sessions, projects and names your role lets you see, a page at a time.

- **Active and working sessions** come from Pi's own list, read in your name, without the settled ones. If a page is short because many settled sessions came first, the server reads on, up to 200 sessions. **Show more** goes on from there. Until the whole list was looked at, the Working number has a `+`, and an empty list says that older sessions may follow.
- **Settled sessions** are found in the same list. Pi can't filter it by what a plugin knows, so the server reads all sessions you can see in the place you are looking at. It does that only while Settled is open. Your browser gets the ones that show and their number, nothing about how far the reading is. Folding Settled ends it.

The branch comes from a read-only git query through Pi's version control plugin. Pi decides each query by session and machine, so every card asks for its own session, when it comes into view and again after new activity in that session. Nothing is shared between cards. A refused query shows no branch, and a branch goes as soon as the session's folder or your access to the machine changes. The query only looks at this device, so the list never connects to another machine. A branch switched outside Pi shows after the session's next activity.

Someone whose role covers only some projects, and not Pi as a whole, sees Pi's project folders instead of the cards.

Details on hover ask the server for nothing new. They show what the card already holds, and the machine, folder and branch lines go at once if you lose access to the machine.

Drafts are read off Pi's composers while they show on the page. The start of a new session's message, up to 120 characters, stays in the page's memory for the signed-in person, and for a session only that there is one. The plugin never reads or writes Pi's saved drafts, stores or sends nothing of them, and changes nothing in the composer. While there is a draft it asks the server where you may start a session, without saying why. A draft has a card only there.

The view, the filter, the Working fold and Show Archive are kept in your browser. The layers button and Pi's **Show content**, **Show all things**, and **Hide things** commands change the same visibility setting, not the sidebar layout. In the thread view, things from the current sidebar root (usually Global) appear below your cards. The project filter narrows only the cards. To browse things inside nested projects, open **Show project folders and things** from the filter menu. **Show thread list** restores the cards and keeps your project filter.

The plugin keeps one small record per session on the server: whether and when it was settled, and how far its messages were looked through. It holds no text. Each session's own worker reports its new messages, by number only. Settling starts that worker for a moment if it isn't running. A deleted session's record is deleted with it. With the plugin off the records stay and Pi's lists show every session. When it is back, settled sessions that were active meanwhile are checked for messages they got.

If a session's worker is killed in the instant after it took a message, the session can stay under Settled until the worker starts again. Pi doesn't run that message until then either. The next look at the session or a restart of Pi starts it.

## Install from an npm tarball

If the running Pi Roam cannot find npm, use the npm CLI on the Pi Roam host to download the published package and register the extracted folder. Keep that folder: Pi Roam runs the plugin from there and does not manage updates for it.

```sh
base="$HOME/.local/share/pi-roam-plugins"
mkdir -p "$base"
plugin_dir=$(mktemp -d "$base/pi-roam-thread-sidebar.XXXXXX")
artifact=$(npm pack --silent --pack-destination "$plugin_dir" @firstpick/pi-roam-thread-sidebar)
tar -xzf "$plugin_dir/$artifact" --strip-components=1 -C "$plugin_dir"
pi-roam plugin install "$plugin_dir"
```

To replace this copy later, remove the old folder source in **Plugins** before installing the new one. This keeps plugin data but avoids loading the same ID from two locations.

See the [development guide](DEVELOPMENT.md) for contributor setup and validation.
