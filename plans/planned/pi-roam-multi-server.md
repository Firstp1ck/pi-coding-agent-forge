# One Pi Roam window for several servers

- **Status:** Planned, product decisions made. Nothing is built yet, and building needs approval.
- **Package:** `@firstpick/pi-roam-servers`, plugin `firstpick.servers` (new), plus a minor release of `@firstpick/pi-roam-thread-sidebar`
- **Written:** 1 January 2027, from two independent plans (GPT-6.3 Astra and Claude Opus 5.6), two rounds of mutual review and throwaway probes
- **Checked against:** Pi Roam 1.10.0 and 1.12.0, T3 Code `v0.1.19-nightly.20261228.6952`

At the moment every Pi Roam server is its own browser window. I want one window that lists the threads of all my servers, opens any of them and starts new ones, over Tailscale, with a setup that feels familiar after T3 Code.

In this plan, **A** is the Pi whose window is open and **B** is another Pi shown in it. Every Pi can be both. Addresses are examples: A is `https://device.example.ts.net:8799`, B is `https://host.example.ts.net:8799` and is called "big-box".

## Result

- **B draws its own threads.** A shows a page of B inside its main area. A's sidebar, title bar and address stay. Chat, files, terminals, uploads and approvals run directly between the browser and B, in B's own version.
- **The thread list is merged.** A tiny hidden page from each server, the *connector*, sends its thread rows to A's page. Thread Sidebar sorts them in among the local ones.
- **Each browser signs in once per server**, with Pi's normal sign-in. It stays in the browser under B's address. A's server never holds a sign-in for B, never calls B and never passes on B's data.
- **No change to Pi Roam itself is needed** for this version.

This isn't T3 Code's architecture. T3's page connects to every server and draws all threads itself. Pi Roam refuses connections from another server's page, and its views read from one server per page. Doing it T3's way needs a change in Pi Roam. What it would add is listed under [What needs Pi Roam itself](#what-needs-pi-roam-itself).

## Scope

One person with a handful of machines on one tailnet, in a desktop browser and on an Android phone.

### What "feels like T3" means

| Flow | What you do |
| --- | --- |
| Turn on Tailscale | Servers → Sharing & access → Tailscale HTTPS → Turn on. The address appears with Copy. |
| Create a pairing link | On B: Servers → Sharing & access → Create pairing link. You get a link, a QR code and a countdown. |
| Add a server | On A: Servers → Add server → paste the link or type B's address. B opens in a new tab, signs this browser in and asks "Allow this window to show this Pi?". Press Allow and go back. B's threads are in the list. |
| See its status | The Servers screen says for each server whether it is connected and, if not, why and what to do. |
| Choose a server for a new thread | New opens on the server you used last. **Run on** beside Send changes it. Another server's own start composer opens in the same place. |
| Use merged threads | One list. Each remote card names its server. Pin, snooze and settle work from the card. |
| Lose and regain a connection | Nothing for 2 seconds, then a notice with Retry. An open thread stays readable. Other servers aren't affected. |
| Revoke | On B: stop allowing a window, or sign out a browser. |
| Remove | On A: switch a server off and keep it, or remove it. |

### Not in version 1

| Left out | Reason |
| --- | --- |
| Signing in to B automatically through A | A would need the right to create sign-ins on B. Whoever controls A would then control every machine. T3 doesn't do this without its cloud either. |
| Reading threads of a server that is off, after a reload | B's page comes from B. T3 keeps copies in the browser. See [What needs Pi Roam itself](#what-needs-pi-roam-itself). |
| Several addresses per server, plain HTTP, other tailnets, `localhost` windows | A sign-in belongs to one address. Tailscale already finds the direct LAN route. |
| Merging projects by Git remote | The list is flat, with the project on each card. |
| Load balancing, moving threads, agents working across machines, a message queue for offline servers | Large separate features. T3's web client has no message queue either. |
| Renaming, moving, archiving or deleting remote threads from A | "Open on big-box" has the full menu. |
| Notifications, theme sync, moving a draft to another server | Pi Roam has no supported way, or nothing to forward. |

## T3 Code and Pi Roam side by side

| T3 Code | Here | Why |
| --- | --- | --- |
| The browser connects directly to each server | Same | No relay, and A can restart without disturbing B. |
| One client draws all servers | Adapted: each server draws its own threads | One server per page in Pi Roam. It also removes most version problems. |
| Environment ID, public descriptor | Same: random ID, protocol number, capabilities | Needed for duplicates, clones and clear errors. |
| Pairing link with a one-time code, 5 minutes | Adapted: Pi's own one-time sign-in link, 10 minutes, plus one Allow click on B | Pi issues and checks the link. We add one small piece that hands it to Pi's link route and stores the result as Pi's own page does. The click gives B's owner the decision which window may show it. |
| Host and pairing code fields | Adapted: one field that takes a link or an address | Pi's secret is too long to type. |
| Scopes such as "Read only" | Left out | Pi sign-ins carry a person's full rights. Pi's roles do this job. |
| Environments, and Sharing & access | Same, as two sections of **Servers** | "Machines I use" and "who may use mine" are different questions. |
| Switch off or remove | Same | Laptops come and go. |
| Ordered routes, map, SSH, T3 Connect, linked environments | Left out | Cloud, desktop-only, or a different feature. |
| Merged thread list, machine name on each thread | Same | The reason for this plugin. |
| Filter by environment, hidden with one machine | Same | It stores hidden servers, so a new one shows up by itself. |
| "Run on" beside the composer, locked after the first message | Same place, text stays on its server | A page can't read another server's composer. |
| Reconnect notice after 2 s, "Disconnect server" after 20 s | Same timing, the button says "Switch off" | |
| Cached threads offline | Left out, see above | |
| Settings for a chosen machine | Left out | "Open on big-box" leads to B's settings. |
| Tailscale Serve switch in the desktop app | Adapted: a switch on each Pi's own page | T3's web client doesn't offer it. |

## Architecture

```text
Browser, page of A  https://device.example.ts.net:8799
├─ A's sidebar (Thread Sidebar: local rows + remote rows), title bar, Servers screen
├─ connector, hidden, one per switched-on server   https://host.example.ts.net:8799/x/firstpick.servers/connector
│     uses the sign-in this browser keeps for B ── WebSocket ──▶ B's plugin, acting as that person
│     ◀── postMessage, exact addresses both ways ──▶ A's page
└─ companion, visible, made when a thread of B is first opened
      a small unlisted app in B's own Pi page: one thread or the start composer ── /chord ──▶ B

A's server: list of servers, allowed frame addresses. No sign-in, no traffic of B.
B's server: its ID, the windows allowed to show it, connector page and socket, Tailscale helper.
```

### The connector feeds the list

It is one static HTML page of a few KB on B, not a Pi page. It reads the sign-in Pi already keeps in this browser for B, opens a WebSocket to B's plugin and passes rows to A.

- B's plugin holds Thread Sidebar's own shelves as the signed-in person, so Pi's roles decide which rows exist. Thread Sidebar publishes these shelf contracts for that.
- A row has: session ID, title, project ID and name, time, status, pinned, settled and snooze facts. B works out the status, so A never interprets B's internal format. No message text, paths, drafts or model names.
- A can send only these requests: watch or extend a shelf, pin or unpin, snooze or wake, settle or reopen. B checks the person's rights for each one. There is no "send", no generic call and no "create sign-in". On every reconnect B's ID, protocol, person, sign-in and window permission are checked again before rows or actions count.
- Messages have a fixed schema and size limits on both sides, and names are always drawn as plain text. Both pages check the other's exact address and window. B's server sees only its own connector, so the connector names the window it serves and the server checks that this window is still allowed.

### The companion draws the thread

It is an app the plugin adds to B's page, hidden from B's app switcher. It draws Pi's public `SessionFrame` for a thread or `StartComposer` for a new one, with B's own header, tabs and composer. It uses no private markup.

- A controls it through Pi's host bridge, the documented interface Radius uses to show a Pi in its own page.
- **Leaving a thread unmounts it.** Only hiding it would be wrong: Pi would count you as present and mark new answers as read.
- It shows nothing unless its parent window is on B's list, checked live.
- A frame that moves in the document reloads, so A keeps companions in a fixed place (`pageHold`) and lays the active one over the Servers view.
- Frames run in a sandbox that stops B from replacing the whole window. Microphone and clipboard reading stay off until a feature that needs them is tested.
- **Limit:** three companions on a desktop and one on a phone, counting the open one. At the limit A closes the one left longest ago without asking only if nothing was typed, attached or sent in it since it was opened. Otherwise it warns about unsent files and unanswered messages and offers Close, Cancel or Open on big-box. Time alone never closes one.

### Addresses, Back and titles

- An open remote thread has an address on A: `/w/<root>/t/<servers>/-/<server id>/thread/<session id>?app=pi.coding.app`. New threads use `/new/<place id>`. Reload and bookmarks work. There is never a secret or a web address in it.
- A alone writes history. It adds one step per selection and moves the companion with `replace`, so Back returns to the previous thread, local or remote. Menus and sheets inside B may use Back first, as they do today.
- A thin line above the frame shows the server's name, its state and a menu, outside B's control. On a phone, A's title bar shows the server and B's header the thread. This uses the replaceable `CodingScreenTitle`, because a title declared inside the Servers view isn't drawn.
- A link inside B that leaves the companion is covered with "Open on big-box".
- Ctrl+K / ⌘K inside the companion asks A to open its own menu. Terminal shortcuts stay with the terminal.

### Who owns what

| Data | Owner | Stored |
| --- | --- | --- |
| Threads, drafts, pins, read marks, settled, snoozed | B | As today |
| B's server ID and the windows allowed to show it | B's plugin | Plugin tables on B |
| Sign-in to B | The browser | Under B's address, listed on B under Your settings → Sign-ins |
| List of servers: ID, address, name | A's plugin | One fixed **Servers** item in Global. Only owners read or change the list. |
| Switched-off servers, hidden servers, server used last | The browser | Pi's page storage, under A's address |
| Rows | Nobody | Memory of the open page. Cleared on removal, sign-out and loss of access. |

Rows, cards, filters and actions are always keyed by server ID and session ID together, because a restored or copied Pi repeats session IDs.

### Evidence

Measured on 1 January 2027 with throwaway Pis, temporary data and headless Chromium on one machine. A ran 1.12.0 and B ran 1.10.0.

| Question | Result |
| --- | --- |
| Can A's page connect to B directly? | No. Pi and plugin sockets answer 403 to another server's page, even with a valid sign-in. |
| Can A show B's page, sign in there and use it? | Yes. 1.3 s with a one-time link, 0.2 to 0.5 s later. A message sent in the frame got B's answer. |
| Does the connector work? | Yes. First rows after 14 ms. About 6 MB for one, 7 to 48 MB for four. |
| What does a full Pi page in a frame cost? | 205 MB for the first one on an almost empty Pi. |
| Do rows follow B live, with roles? | Yes. Changes arrived at once. A person allowed into one thread only was refused the full list. |
| Does the companion draw a thread with public components? | Yes, without a sidebar or second title bar. |
| Do companions survive switching? | Yes. Five trips away and back, one load. A's phone drawer and a dialog stayed above the frame. |
| Who owns Back? | `replace` adds no history step. `push` inside B does, so A uses `replace`. |
| What ends access? | After a sign-out the connector socket closed within 0.6 s, because the probe checked it. Pi closes only its own connections, not a plugin's. Taking a window off B's list does **not** affect an open frame until it reloads. |
| Can frames be limited to one tailnet? | Yes, with local test names over HTTP. A wildcard for one domain allowed any port there and refused another domain. Real `ts.net` addresses are checked in step 0. |
| Can the browser tell why B can't be added? | Mostly. It separates "nothing answers" from "something answers, but without a readable descriptor". The version is part of the descriptor. Browser rules can also block an answer. |
| Can the framed page take over the window? | No, the sandbox blocked it. |

Where this is in the source: admission of foreign pages in Chord's `dist/node/http/http.js` and `admission.js`; frame and content rules in `headers.js`; the bridge in `plugins/host-bridge/spec/README.md`; `SessionFrame` and `StartComposer` in `plugins/coding/contract.web.ts`; recorded connections in `dist/src/server.js`.

**Not tested:** two real machines over Tailscale, Android, Firefox, Safari, menus and tooltips above the frame, uploads, terminals and downloads inside the frame, unsent work while switching, presence and read marks when parked.

### Rejected alternatives

| Alternative | Why not |
| --- | --- |
| Only open the other Pi in a tab | Works today and stays as the fallback. No common list, status or window. |
| A page that connects to every server, as in T3 | Pi Roam refuses it and its views read from one server. |
| A's server holds a token for B and feeds the list | It works, also with a narrow token. But it puts a stored key for B on A, needs its own revocation and stops when A restarts, and the browser needs its own sign-in for the thread anyway. If the connector fails on real devices, this is the next candidate, but only after approving a changed trust model. |
| A full hidden Pi page per server for the list | About 205 MB against 6 MB for the same rows. |
| Showing B's whole Coding app and hiding its sidebar | Depends on private markup and needs two histories kept in step. |
| A passes on B's connection or page | No supported interface for the first. In the second B's code would run with A's rights. |
| Running A's session workers on B (`WorkerRunnerWraps`), SSH hosts, Radius machines | The sessions still belong to A. B's own threads stay invisible. |

## Adding a server

One flow for a pasted link and a typed address. Both planners signed it.

1. On A, **Add server** takes B's pairing link or address. It must be `https`, in A's own tailnet, and not A itself. If A's page is open at `localhost`, the dialog asks you to open A at its Tailscale address first.
2. The browser reads B's public descriptor: ID, plugin protocol and capabilities, no name. This happens before anything is spent and while you are still on A, so a sleeping B gives a clear message instead of a browser error page.
3. A shows B's address and opens B's **connect page** in a new tab on your click. A's page stays open, so pending work there isn't interrupted. A one-time secret from a pasted link travels in the part of the address after `#`, which the browser doesn't put into the request. B's page removes it at once and hands it only to B's own sign-in route.
4. B's page signs this browser in through Pi's own link route. Without a pasted link it asks for one. If the browser is already signed in, the link isn't used. If it is signed in as someone else, the page says who and stops.
5. B asks: "Allow `https://device.example.ts.net:8799` to show this Pi? It can show this Pi's pages, see thread names and pin, snooze or settle threads." Only an owner of B can allow, through a signed-in request from this page. B accepts only an exact `https` address in its own tailnet. Focus starts on Cancel. This page can't be shown in a frame.
6. You return to A. On focus, or with **Check**, A loads the connector, compares ID, address and protocol, and saves the server. The name comes from the connector and can be changed on A. Until then the texts use the address.

If it stops halfway, entering the address again continues. Allow can be repeated without harm. Cancel after step 4 leaves the sign-in, and the text says so.

| Case | What happens |
| --- | --- |
| Second browser | The server is already in the list with "Sign in". The same trip, without the Allow question. |
| A browser that already uses B | Nothing to do if the window is allowed. |
| Phone | Scan the QR code on B with the browser you use for A. Then open A and press Check. If this window isn't allowed yet, B asks for it. |
| B doesn't have the plugin | "This address answers, but not as a Pi with the Servers plugin. Check that the plugin is installed and that this host name is allowed there." with the package name and Open in new tab. |
| B doesn't answer | "This browser can't reach big-box. Is it on, and is Tailscale on there?" |
| Different protocol | Which side needs the update. |
| Link used or expired | "Create a new one on big-box." |

### Identity

- B's ID is random and made once. It finds mistakes. It doesn't prove anything, because a server only claims it. The proof is the address, its Tailscale certificate and the browser's own separation of addresses.
- **Same ID, new address:** refused, with "Change address" for a renamed machine.
- **Another ID at a saved address:** blocked until you decide.
- **A copied or restored Pi** has the same ID and also copies of sign-ins. "Reset server identity" on the copy makes a new ID and clears its window list, and points to the copied sign-ins, which must be ended too.
- A name can be reused by another machine. Remove the old server and its browser data first, because the browser can't tell the difference.

## Trust

| Taken over | Can do | Can't do |
| --- | --- | --- |
| A's server, or a plugin or agent with a shell there | While a signed-in browser has A open: see B's rows, use the listed row actions, move or cover B's frame, and trick you with a false screen. During pairing it can also take a pasted link, which is a full sign-in. | Find a key for B on A. Read transcripts or files of B. Do anything to B while no browser has A open, unless it caught a pairing link before. |
| B | Everything it can today, plus show anything inside its frame and false rows under its name. | Read A's page or storage, or other servers. |
| The browser profile or an unlocked phone | Your full rights on every server signed in there. | Use sign-ins of other browsers. |
| Another device on the tailnet | Read B's ID, protocol and capabilities. | Anything else without a sign-in. |

Two limits belong in the README:

- **Add a server only to windows you trust like your own desktop.** The safest way to pair is to open B's link directly in the browser and type only the address on A.
- If the browser runs under the same user as Pi A, an agent with a shell there can read the browser's data, and with it the sign-ins of all servers. The plugin adds no new key, but it doesn't protect a user from their own account.

On A, pages are allowed to frame and contact HTTPS services of the own tailnet only, not scripts from them. On B, only exact window addresses are allowed. Both apply to the whole Pi, so only owners set them.

### Four different actions

| Action | Where | Effect | What stays |
| --- | --- | --- | --- |
| **Switch off** | A, this browser | Frames close, rows leave the list | Everything else |
| **Remove** | A | B is forgotten on A, in all its open pages | B still allows this window, and browsers stay signed in there. The dialog says so and links to B's page for both. |
| **Stop allowing this window** | B | New frames are refused. Open connectors close and open companions go blank through a live check. | Sign-ins on B |
| **Sign out browser** | B, Your settings → Sign-ins | Pi ends its connections, the connector closes, the companion shows signed out. Also ends B's own tab in that browser. | Window permission |

Switch off and Remove ask first if something was typed, attached or sent in an open page of that server since it was opened. B keeps text, but not files and unanswered messages.

The plugin's socket watches the sign-in, the person and the window from before the first row. It closes when one of them ends, and also when it can no longer check.

**Gap in Pi Roam:** from reading the source, a terminal connection that is already open may survive signing out that browser. This would affect every Pi today, with or without this plugin. Step 1 tests it. After a suspected break-in, also close terminals and restart that Pi.

## Connection states

Each server is on its own. The connector reconnects the list. An open thread reconnects through Pi's own page. Losing the list never closes a working thread.

| State | When | What you see |
| --- | --- | --- |
| Connecting | No answer yet: 10 s for the connector page, then 15 s for the first rows | Nothing for 2 s, then "Connecting" |
| Connected | First rows arrived | "Connected" in Servers, nothing in the sidebar |
| Reconnecting | After 2 s without connection | Rows dimmed, a line in the sidebar and above an open thread, Retry |
| Offline | After 20 s | "big-box is offline", last seen, next try, Retry, Switch off |
| No network | The browser reports it and a check fails | One line for all servers |
| Sign-in needed | Signed out or never signed in | Blocked: "Sign in to big-box in this browser" |
| Not allowed | B's owner removed this window | Blocked: how to allow it again |
| Another Pi answers | ID differs | Blocked until you decide |
| Update needed | Protocol differs | Blocked, says which side |

- **Retry:** 1, 2, 4 and so on up to 60 s, each shortened by a random 0 to 50 %. It starts again at 1 s after 30 s of stable connection. It continues as long as the page is visible, pauses while hidden and tries at once on focus, network return and Retry. A laptop that wakes up appears within about a minute.
- A live connection is checked every 20 s of silence, with 10 s to answer. Focus checks it first and doesn't replace it.
- If the connector stays silent, A reads the descriptor again. No answer means offline, another ID or protocol has its own state, and a matching answer means the window is probably not allowed.
- Blocked states wait for you.
- **Row actions are never repeated.** Without an answer in 10 s the card says "Not confirmed by big-box", and the next rows show what happened.
- **A is down:** open remote threads keep working, because nothing runs through A. After a reload, open B directly.
- **B is down after a reload:** its rows are gone until it returns. Opening a bookmark shows "big-box is offline" with Retry.

## Different versions

- B draws its threads in its own Pi Roam version, so A and B may differ.
- The plugin has one protocol number, which must match, and a list of capabilities. An action B doesn't know isn't shown.
- The plugin needs a Thread Sidebar version with the new contracts on both sides, and the host bridge on B.
- The host bridge isn't frozen yet. If the companion gives no sign within 10 s, A shows "big-box can't be shown here" with Open in new tab. Each release is tested against the oldest supported and the newest Pi Roam.

## Screens

All text is in the plugin's message catalog. State is always text, never only a colour.

### Servers

Opens from the sidebar's foot and from the command menu. Full screen on a phone.

```text
Servers                                                          ×
[In this window]  [Sharing & access]               [+ Add server]

This Pi
big-box     Connected                                  [on]   […]
laptop      Offline · last seen 09:12 · next try 30 s  [Retry] […]
mini        Sign in to mini in this browser         [Sign in] […]

[…]  New thread here · Open on big-box · Rename · Change address ·
     Copy diagnostics · Remove…
```

Without servers it shows the two steps: turn on Tailscale HTTPS here, then create a pairing link on the other Pi. Diagnostics never contain secrets or thread names.

```text
Sharing & access
Tailscale HTTPS        https://host.example.ts.net:8799  [Copy]  [on]
Add to a window        [Create pairing link]
     https://host.example.ts.net:8799/…#…  [Copy]  QR   9:41 left
     This link signs a browser in as you, with full access to this Pi.
Windows that may show this Pi
     https://device.example.ts.net:8799   since 2 Jan   [Stop allowing]
Browsers signed in     → Your settings · Sign-ins
Advanced               Server ID · Reset server identity
```

### Sidebar

- Remote threads stand among the local ones, within Thread Sidebar's shelves: pinned, recent, Working, Snoozed, Settled. Times are each server's own. Ties are ordered by server and session.
- A remote card has the project, status, title and the server's name where a local card has the branch.
- **All loaded rows are shown.** A server with more says "More on big-box". One press loads more from all of them and keeps your place in the list. No server hides or delays another's rows.
- Settled threads are read from B only while that shelf is open.
- The filter gets a **Servers** group once a server is added. A filter on a local project shows only that project.
- Remote threads appear in Pi's existing search by title, project and server, as far as they are loaded. Message text isn't searched.
- **Card menu:** Open, Open on big-box, Copy link, New thread here, Pin, Snooze, Settle or Reopen. Settling is shared with everyone who uses that thread and ends their snoozes, so B checks for the Editor role.
- Without servers the sidebar looks and behaves exactly as now.

### New thread

- **Run on** stands beside Send on the start screen, only when a server is added. Servers that can't be reached are greyed with the reason.
- **New starts on the server where this browser last started a thread**, at first This Pi. Its name is always visible before you send. New inside a local project, or with a filter on one, stays in that project.
- If that server can't be reached, New says so and offers Retry and Use This Pi. It never changes the server by itself.
- Another server starts without a project. You choose the project in B's own place picker. Equal project names on two servers never decide anything.
- Choosing big-box shows B's start composer with B's models, folders and defaults. Changing servers never moves text, files, uploads or unanswered messages.
- **New thread here** on a card opens its exact project. On a server it starts without a project.
- After the first message the thread belongs to B. An unanswered message is never sent again by itself, on any server.

### Open remote thread and phone

```text
┌ sidebar ────────┐ ┌ big-box · Connected                      […] ┐
│ npm-packages    │ │ Fix the release script                       │
│ Fix the release…│ │ Chat  +                                      │
│ big-box    2 min│ │ … B's transcript …                           │
│                 │ │ [ Message Pi…                              ] │
└─────────────────┘ └──────────────────────────────────────────────┘
```

On a phone the thread fills the screen, ☰ opens the merged list as a drawer and menus are sheets. A swipe that starts inside the frame can't open the drawer. Controls are at least 44 px. The keyboard must not cover the composer.

## Tailscale

Each Pi sets up only itself, on a click by an owner. Signing in to Pi stays separate. Tailscale's identity headers are never trusted, because any local program can send them.

1. Opening the screen reads `tailscale status` and `tailscale serve status`, with time limits. Nothing runs in the background.
2. An existing route that already leads to this Pi is used as it is and never counted as ours.
3. Otherwise the port defaults to Pi's own port and can be changed. Port 443 isn't the default, because T3 Code often has it.
4. A confirmation shows the exact command, the address and what becomes reachable. Then the plugin runs `tailscale serve --bg --https=<port> http://127.0.0.1:<Pi's port>`. Copying the command and running it yourself stays possible.
5. The plugin allows this one host name on Pi, through its own contribution. If the name is already allowed, the plugin adds nothing and later removes nothing. Pi's Public address isn't changed. The screen says that Pi's own invite links use Public address.
6. "On" appears only after this Pi's own ID answers at the new address, with up to five tries because the first certificate is slow.

**The plugin never takes a port that is in use**: another app, another path on the same port, TCP, Funnel, a route it can't read, or a leftover route to something that no longer runs. It names the conflict and asks for another port. Routes are read again right before and after each change.

**Turn off** removes only the route this plugin made and that is still unchanged, with its exact port and path, and the host name. It first lists the windows that will lose access. Uninstalling the plugin doesn't remove the route, so the README says to turn it off first.

Known problems get their own text and fix: Tailscale missing or stopped, MagicDNS or HTTPS off, and on Linux the one-time `sudo tailscale set --operator=$USER`.

## Delivery

Each step is usable on its own. Every step is tested with two isolated Pis in separate processes, with temporary data. The live Pi is never used for tests.

### Step 0. Prove it on real devices

A throwaway plugin joins the pieces that were proven one by one: connect page, connector, companion, parking, Back. Two real tailnet machines and the Android phone, with test Pis on their own ports and temporary Serve routes that are removed afterwards. Permission is given for this step once building is approved. Live Pis and existing routes stay untouched.

Acceptance:

- One sign-in works in B's own tab and in the frame, in Chromium on the desktop and on Android, in the browser and in the installed app. Firefox is checked and reported.
- The trip to B's connect page and back works, including Cancel and a wrong account.
- Local thread, B thread 1, B thread 2, local thread, then Back and Forward three times each: the right thread and address every time.
- A parked companion counts as not present, and an answer that arrives then stays unread.
- Leaving right after sending, and during an upload, loses and duplicates nothing. It is known whether "nothing in flight" can be detected.
- Memory is measured with real threads and two servers. This sets the phone limit to one or two.
- On Android the composer stays above the keyboard and Back behaves.

**Stop or change course:** if frames don't share the sign-in made on the connect page, the one-time link is opened inside the frame on A instead, which worked in the probe. The connect page then only asks for Allow, and B's own tab needs its own sign-in. If the connector fails on a phone, stop and get approval for a changed trust model before any key for B is stored on A. If frames don't work over real Tailscale HTTPS, or Back or the keyboard can't be fixed, stop.

### Step 1. Another Pi in this window

Server ID, descriptor, connect page, list of servers, connector with its states, companion with one thread, Switch off, Remove, Stop allowing, sign-out. Tailscale by hand: one documented `tailscale serve` command, and the host name with its port added to Pi's Public address. Until step 2 the connector sends a simple list of recent threads, shown in the Servers screen. Step 2 replaces it with Thread Sidebar's shelves.

Acceptance:

- Adding works by link and by address. A used or expired link, an own address, a duplicate, a changed ID and a missing plugin give their own texts.
- After Stop allowing or a sign-out, the connector is closed and the companion is blank within 2 s while online, also if the change happens during connecting.
- A marker value used as B's secret is found nowhere in A's database, logs or requests.
- A wrong window, a wrong address, oversized and malformed messages are refused. A person without the owner role can't allow a window or read A's list.
- Stock Pi's terminal behaviour after a sign-out is tested and reported.
- An independent security review of pairing, messages and revocation has no open blocker.

### Step 2. The merged list, first version for daily use

Thread Sidebar publishes its shelf contracts and a `RemoteThreads` registry, and is released first. The Servers release raises its minimum version to that one. Remote cards, filter, search, row actions, notices.

Acceptance:

- A change on B shows on A within 1 s. Order and counts match each Pi's own list.
- Equal session IDs on A and B stay apart. An empty page with more rows behind it hides nothing.
- Each connection state can be forced and shows its text and timing. B stopped and started again recovers without a reload, and one sleeping server doesn't delay the others.
- Each row action changes only B, is refused without the right, and is never repeated after a lost answer.
- With A stopped, an open thread of B still works.
- Thread Sidebar's existing tests pass unchanged without servers.

### Step 3. Run on

Picker, B's start composer in the companion, New thread here, companion limits.

Acceptance: New opens on the server used last and adds one step to Back, also when that is B. A local project stays local, and an unreachable server never leads to another one. A first message creates exactly one session on the chosen server. Switching servers keeps each text where it was typed. Greyed servers can't be chosen. Everything works with the keyboard alone.

### Step 4. Tailscale switch

Acceptance: tests with a fake `tailscale` cover a free port, our route, an existing own route, another app, a shared port, a leftover route, Funnel, missing rights, HTTPS off, unknown output and a hanging command. In one supervised run on a machine with other Serve routes, `tailscale serve status` before and after differs only in our route.

### Step 5. Release

Phone pass, accessibility, 1.10 and the newest Pi Roam in both directions, several days of daily use, README with the trust warning, TECHNICAL, DEVELOPMENT and the catalog entry. Publishing needs its own approval.

Targets: opening a listed thread under 1 s on a healthy tailnet, switching between two kept servers under 0.2 s.

**Going back:** switch the servers off, turn off Tailscale HTTPS, remove the allowed windows, then uninstall. Threads are never converted or moved, so nothing needs to be restored.

## Risks

| Risk | Answer |
| --- | --- |
| Android suspends or unloads frames | Step 0 decides before anything is built. |
| The host bridge or the sign-in link route changes with a Pi release | Both are used in one small module each, tested per Pi version. Open in new tab always works. |
| Two pages in one window feel like two apps: focus, menus cut off at the frame, different themes | The companion has no second sidebar or menu. Use step 1 for some days before building step 2. |
| Unsent work is lost when a companion closes | Nothing is closed by time. Ask when something was entered. |
| The connector grows into a second interface | Fixed list of requests. Anything new needs a review. |
| A restored backup brings back old windows or a copied identity | The list is visible, duplicates are refused, Reset server identity explains the rest. |
| Two packages must match | Protocol number, capabilities and minimum versions raised together. |

## What needs Pi Roam itself

These would close the remaining gap to T3 and are worth proposing upstream:

1. Several servers in one page, so that A draws B's threads, keeps them readable offline and has one set of shortcuts.
2. Ending terminal and plugin connections when a sign-in ends.
3. A frozen version 1 of the host bridge.
4. A documented way to return from Pi's sign-in link to another page.

## Where the two planners still differ

They agreed on the architecture, pairing, trust model, row actions, limits on a desktop and the order of work, and both confirmed this plan after corrections. These points remain:

| Question | Astra | Opus | In this plan |
| --- | --- | --- | --- |
| Where "Run on: big-box" starts | Global, with B's own place picker. A remembered place can send work to the wrong folder. | The place last used on that server in this browser, if it still exists, visible before sending. T3 also starts from the project used last. | Without a project, [decided](#decisions). |
| Who may read A's server list | Only owners, one list per person | Owners and admins, one list per Pi | Only owners, one list per Pi. Other roles get nothing in version 1. |
| Companions on a phone | One | Two | Starts with one. Step 0 measures two. |
| How the connect page opens | New tab, so A keeps its state | Same tab, returning to where you were | New tab. Step 0 checks the installed Android app. |
| Retry while a server stays away | Every 60 s | Every 5 minutes after the first ten | Every 60 s, so a laptop shows up soon. |
| Package name | `pi-roam-multi-server` | `pi-roam-servers` | `pi-roam-servers`, as the screen is called. |

## Decisions

Made on 1 January 2027.

| Question | Decision |
| --- | --- |
| How does a browser get access to other servers? | It signs in once per server. No automatic sign-in through A. |
| Which server does New start with? | The one used last, as in T3 Code. Both planners had recommended always This Pi, so the server's name must be clear before sending. |
| Where does a new thread start on another server? | Without a project. You choose it each time. |
| May step 0 use two real machines and the phone? | Yes, with separate test Pis and temporary routes. |
| Is it acceptable that threads of a server that is off can't be read after a reload? | Yes, for version 1. |

## Problems

None so far. Problems found during implementation are recorded here.
