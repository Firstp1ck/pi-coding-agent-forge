# Verification

Checked on 2026-12-29 with Pi Roam 1.10.0, Node 26.15.1, TypeScript 6.0.3 and Chromium 159 on Arch Linux. All data was made up. Session tests used only Pi's scripted test model, and the live Pi was not changed.

## Local setup

`npm view @earendil-works/pi-roam@1.10.0` answers 404, so the checks used the installed copy, linked into the ignored `node_modules/`. `MODULES` is the `node_modules` folder that holds the running Pi Roam:

```sh
mkdir -p node_modules/@earendil-works node_modules/@types
ln -s "$MODULES"/@earendil-works/{pi-roam,elanor-react} node_modules/@earendil-works/
ln -s "$MODULES"/{react,react-dom} node_modules/
ln -s "$MODULES"/@types/{node,react,react-dom} node_modules/@types/
```

The plugin itself needs none of these links. A copy without them installed and loaded.

## Results

| Check | Result |
| --- | --- |
| `tsc -p .` | passed |
| `pi-roam plugin check .` | exit 0, one warning: the dash in `thread-sidebar` reads `_` in tool names. The plugin declares no tools |
| `PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm test` with the machine in German (`de_CH`) | 111 passed, 0 failed, 0 skipped |
| The same with the machine in English (`en_US`) | 111 passed, 0 failed, 0 skipped |
| Startup upgrade from 0.2.1 → 0.4.0, startup with the plugin absent, rollback to 0.2.1, then back to 0.4.0 on one disposable data directory | Native Archive stayed intact; no older sessions were auto-settled; the settlement created on 0.4.0 was still present when it was restored |
| `npm run screenshots` (same variables) | wrote the images below |
| Install, off and on in a throwaway Pi with a page open, from a copy without `node_modules` | list and 256 px, then Pi's 304 px, then the list again, without a reload or page errors |
| The toolbar without `reading-flow` (0.2.0) | looked at in a copy whose `@supports` never matches: New, its menu, the filter, Search |

The tests set the browser's language over DevTools (`acceptLanguage`), English unless a case says otherwise. Before 0.2.1 they followed the machine's language and failed on a German one.

The tests cover:

- the flat order, pins first, the Working shelf and its count
- each card's project, branch or machine, provider and status against the fixture's real git repositories and model settings
- the geometry in the next section
- the status as rendered text at a card's top right (Unread, Failed, Working), "No project" and Settled, in English and in German
- the branch rules in the section below
- settling and reopening, in the section below
- opening from anywhere on a card; plain, hover, selected and focus states
- Pin, Unpin, Rename and Archive through Pi's row menu, and where the focus goes after an archive
- the project filter, its reload, and More on a list of 67
- Tab order, Pi's search, New and the New menu
- the switch to Pi's folders and things, and back
- Settings, Inbox, Home, and the focus as the collapse control moves
- the dragged width, the phone's drawer and its targets of at least 40 px
- another plugin's header action and group
- a Viewer of one project: no other project's name or session is in the page. That person gets Pi's folders, not the cards
- no element outside the sidebar matched by the host stylesheet

## The branch rules

Pi's version control plugin decides each read by session and machine. Up to 0.2.0 the plugin kept one result per folder for all cards and could show it before a session's own read. Now each card reads for its own session and keeps the result only in that card, bound to the hold, the folder and the person's access it was read with.

| Rule | Checked by |
| --- | --- |
| Another session in the same folder, or the same place held anew, shows nothing until its own read | logic test |
| An answer to an ended read is dropped, so an older one never covers a newer one | logic test |
| A refusal, a broken call, no repository and a detached head show no branch | logic test |
| Cards that share a folder each send one read, and cards out of view send none | browser, counted on the page's socket |
| A session moved to another folder shows that folder's branch, or the machine without a repository | browser |
| A refused later read takes the branch away, and the next one that succeeds brings it back | browser |
| Losing access to the machine takes the branch away at once, with no new activity | browser, signed in as a Viewer |

With the scope rule taken out of the code, the first and the last check fail.

## Settled

Before any of it was built, a disposable copy proved the three things it rests on. They are checked again on the plugin itself, on a real server with real session workers and Pi's scripted test model.

| Rule | Checked by |
| --- | --- |
| Server code's, a custom kind's and a person's input reopen a session with no page open. A retried or refused send doesn't | server test |
| Old inputs read again after a restart reopen nothing. A later one does | server test |
| A worker killed right after it took an input: the session is back with the worker's next start, or with a server restart alone | server test, SIGKILL on 4 sessions |
| An input taken while the plugin was off counts once the plugin is back | server test, the server started without the plugin and with it again |
| Settle and send at the same moment never leave a settled session with an input after it | 40 races from 3 ms before to 6 ms after, and a test of the store's order |
| Settle is refused during a run, a queued input, a subagent's run, a call parked on an approval and an open question | server test, with Pi's own `rc-approvals` example |
| Settling and reopening are an Editor's: refused for a Participant, a Viewer and a stranger | server test |
| The three shelves hold each session once, on full pages, with 132 settled sessions before the active ones | server test |
| The settled shelf alone opens Pi's whole list. The active list and the question about one session don't | server test, counted on the objects the server holds |
| It says one thing while it reads and then everything at once, never how far it is | server test with 2,000 sessions |
| Let go of on the way, it stops reading at once and Pi's list goes with its last reader. The next opening starts at Pi's first page | server test: the reading stopped before the 2,000th session and didn't move again |
| The active list stops after 200 settled sessions in a row, says that more may follow and goes on when asked | server test |
| Whether one session is settled is told only to someone present in it, and only for a place above it | server test |
| A Viewer of one project gets that project's rows and count. Another project, the whole Pi and a stranger are refused | server test |
| What a reader is told, page by page and in order, is the same with and without 130 newer hidden settled sessions: in another project, in a private project inside the same one, and private ones right in it, each for an empty, a sparse (among 120 others) and a dense shelf over three presses of Show more | server test, 9 cases, each on a server of its own |
| An open shelf (settled, active, working) gets no update while hidden sessions are settled and reopened | server test |
| A project made private leaves an open shelf's rows and number, made open again it is back, and a role taken away ends the shelf | server test, and in the browser as a Viewer |
| Archive and restore put a settled session back under Settled and an active one in the list | server test and browser |

In the browser:

- Settle and Reopen in the row menu, on a phone too, and the button under the pointer beside the menu's and the details
- the focus on a neighbour, or on the shelf's head when none is left
- the open session staying open, and reading it not reopening it
- a pinned session leaving the top and coming back to it
- the reason of a refusal, in German
- folded: no number and none of Pi's lists read for it, as the page opens, on another session, after a change of place and after it was open once
- folded while it still reads 1,500 sessions: nothing is held any more within two seconds (Pi keeps other holds of a page for 30)
- a change of place while it is open: no row and no number of the old place in any state the page went through
- "No settled sessions" only once that is known
- ten, then 35, then 40 settled sessions
- Archive out of the page, the Tab order and the accessibility tree until Show Archive is on, that choice after a reload, and Archive always in the project folders

- the open session on the folded shelf although 44 were settled after it, with nothing else read; open, below the ten newest, and once in its place after Show more

Each of these rules was taken out of the code once and its test failed: the shelves' live admission, reading on past pages of settled sessions, the limit on it, letting go at once, holding the list only while the shelf is open, the fold after a reload, saying nothing about the reading, "No settled sessions" only once known, the check after the plugin was off, the question check, custom input kinds, the settlement a reopen names, the store's order, and the two rules below.

The worker's report loop has tests of its own: 500 wakes leave one listener for its end and none after it. It ends at once while it waits or reports. A commit during a report is not lost, a failed report is tried again after longer waits, and the worker stays up while it is apart from the server with something unreported.

With 2,000 sessions in reach, on one machine and with nothing else running:

| | 20 settled | 1,900 settled |
| --- | --- | --- |
| Folded, the open session asked about | 20 ms, no list open | 4 ms, no list open |
| Opened, until the server knew everything, three times | 88, 53, 55 ms | 54, 45, 45 ms |
| Sent to the browser | 10 rows, 3.9 KB | 10 rows, 3.9 KB |
| In the browser, from the press to ten cards | 79, 76, 77 ms | not measured |

The time grows with the sessions a person can see in that place, settled or not. While Settled is open the server follows that list. Two connections for the same person and scope shared one list; closing the first left it live for the second, and closing the second released it. More than 2,000 sessions, many concurrent readers and timing differences caused by hidden data were not tested. Settling a session whose worker had stopped took 235 ms.

## Drafts

Added after the results above, on an unmodified Pi Roam 1.10.0: `tests/drafts.test.ts`, 12 browser cases.

| Rule | Checked by |
| --- | --- |
| A new thread's text, then another thread: a card with place and first line, which opens the same start screen with the text, in the same document and with no session made | browser |
| Spaces alone, a cleared and a sent message have no card | browser, the scripted test model |
| After a reload the card is gone and Pi's text is there, and the card is back with the composer | browser |
| Global and two projects each keep their own draft, name and place in the filter, also from one start screen straight to the next and with another Where picked | browser |
| Words written in the same task as the change of screen stay with their own place | browser |
| A file and a long pasted text show as their chips say | browser |
| A session's card gets the mark without the words; a clear and a send take it away | browser |
| Other markup, a subagent's or a thing's composer inside a session, and a bad id give nothing | browser, made-up markup |
| No card where the reader may start no session | browser, as a Viewer, made-up markup |
| The words are in Pi's own record alone: in nothing the page sends, its address, history, title or console | browser, listening on the page's sockets, requests and beacons |
| Keyboard, German, plain, hovered and current; on a phone the drawer closes, also over the draft's own screen | browser |

Not checked: a change of the signed-in person in a live page (by reading the code only), a real subagent's composer, text typed with an input method, and a role taken away while a draft shows.

## The hover details

They follow T3 Code's source at the commit below: `ThreadHoverCard.tsx`, `SidebarThreadRow.tsx`, `ui/shared-tooltip.tsx` and the scenario `diagonal-hover-keeps-popups.e2e.ts`. There was no picture of the original to compare with, so this is a match of rules, not of pixels. No code was copied.

| From the source | Here | Checked by |
| --- | --- | --- |
| 600 ms before the first card | the same | logic test, and timed in the page |
| 400 ms in which the next card shows at once | the same | logic test, and timed in the page |
| 100 ms of grace, a safe way into the card | the same, a triangle to the details' nearer edge | logic test, and a glide across the next card |
| Beside the row, 4 px off, tops level, at most 320 px | the same, kept inside the window | browser, also at the bottom edge and with a narrow and a wide sidebar |
| At once on keyboard focus, none on touch | the same | browser |
| Scrolling keeps a focused row's card with it | the same while the row is in view, clear of the toolbar. Details the pointer opened go with a scroll | browser: Tab through rows that scroll into view, in both directions, then scrolled under the toolbar and past the end |
| A press closes it | the same, also a menu, a rename, a drag, a move to another page and the sidebar closing | browser; a move by the browser's own keys only by reading the code |
| The title cut to one line | the whole title | browser |

Also checked in the browser:

- the details never pair one session's title, folder or branch with another's while the pointer goes from card to card, or an old branch with a new folder after a move
- three hovers in a row send nothing over the page's socket
- losing access to the machine takes its name, the folder and the branch out of details that are showing
- the details are the row's accessible description while they show, have nothing to tab to, and leave the focus alone
- the card's size and its menu button are as before
- **Session details** in the row menu on a phone (English and German) and a desktop, its Back, and that it ends with its card
- the project folders show no details and offer no such action

With the safe way taken out of the code, the glide test fails. With the folder's access rule taken out, the access test fails.

The accessible description is one word added to the `aria-describedby` of Pi's own link while the details show. Only that word is taken out again, so what others add, remove or replace meanwhile stays as they left it (checked in the browser). Pi has no property for it.

## Against the reference

The target was `repo-desktop-sidebar.png`, taken from [pingdotgg/t3code](https://github.com/pingdotgg/t3code) at `05af5bebd9a8c5c3d2b018483c7e6ae021b69872`. Both images were laid side by side at 1:1. Positions are centres in CSS pixels in a 1280 × 900 window:

| Part | Reference | Here |
| --- | --- | --- |
| Width | 256 | 256 |
| Name line | y 26 | y 26 |
| Toolbar | y 76 | y 76 |
| Toolbar icons | x 177, 205, 233 | x 177, 205, 233 |
| First card | top 102 | top 102 |
| Card height, distance | 78, 83 | 78, 83 |
| Card edges | 8 to 247 | 8 to 247 |
| Last shelf (Settled) | y 835 | y 835, within 1 |
| Foot | y 880 | y 880, within 1 |

Colours are not sampled from the image. In the dark the sidebar is almost black with fills of the text's colour, following the roles in T3 Code's stylesheet. They are mixed from Pi's theme tokens, plus plain black and white.

A long branch is cut in its middle, as in the reference, but the cut can leave a gap of up to one letter.

## Screenshots

Made with `npm run screenshots`: English, 1280 × 900, or 390 × 844 with touch for the phone. The provider mark is Pi's own test provider's, since a real one needs a sign-in. To show a running session, its row was set to working after it was opened.

- `docs/screenshots/desktop-dark.png`
- `docs/screenshots/desktop-light.png`
- `docs/screenshots/settled-dark.png` and `docs/screenshots/settled-light.png`: Settled open, Archive on, the pointer on a card
- `docs/screenshots/phone-drawer-dark.png`
- `docs/screenshots/project-folders-dark.png`: after "Show project folders and things"
- `docs/screenshots/hover-dark.png` and `docs/screenshots/hover-light.png`: details on hover
- `docs/screenshots/details-phone-dark.png`: details from a phone's row menu
- `docs/screenshots/host-default-dark.png`: Pi's own sidebar over the same rows

## Not checked

- Firefox, Safari and the native desktop and mobile apps
- right-to-left languages, forced colours, large text and a screen reader
- a session on another machine, and a real provider's logo or model
- details beside a sidebar at the right (only the logic of the way to them is tested)
- moving, sharing and deleting through the menu (seen as offered only)
- the German texts of the filter menu, More and the notes
- more than 2,000 sessions, and Settled open in many browsers at once
- how long a refusal or an opening takes, as a hint at what is hidden
- a session that waits for a timer (`sleeping`): read in the code, not run
- two people settling the same session at the same moment in two browsers. Two calls in a row were checked
- Biome, which is not installed here
