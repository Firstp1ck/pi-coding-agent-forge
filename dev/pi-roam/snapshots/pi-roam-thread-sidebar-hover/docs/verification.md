# Verification

Checked on 2026-12-29 with Pi Roam 1.10.0, Node 26.15.1, TypeScript 6.0.3 and Chromium 159 on Arch Linux. All data was made up. No model ran, and the live Pi was not changed.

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
| `PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm test` with the machine in German (`de_CH`) | 54 passed, 0 failed, 0 skipped |
| The same with the machine in English | 54 passed, 0 failed, 0 skipped |
| `npm run screenshots` (same variables) | wrote the images below |
| Install, off and on in a throwaway Pi with a page open, from a copy without `node_modules` | list and 256 px, then Pi's 304 px, then the list again, without a reload or page errors |
| The toolbar without `reading-flow` (0.2.0) | looked at in a copy whose `@supports` never matches: New, its menu, the filter, Search |

The tests set the browser's language over DevTools (`acceptLanguage`), English unless a case says otherwise. Before 0.2.1 they followed the machine's language and failed on a German one.

The tests cover:

- the flat order, pins first, the Working shelf and its count
- each card's project, branch or machine, provider and status against the fixture's real git repositories and model settings
- the geometry in the next section
- the status as rendered text at a card's top right (Unread, Failed, Working), "No project" and Archive, in English and in German
- the branch rules in the section below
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
| Last shelf | y 835 | y 835, within 1 |
| Foot | y 880 | y 880, within 1 |

Colours are not sampled from the image. In the dark the sidebar is almost black with fills of the text's colour, following the roles in T3 Code's stylesheet. They are mixed from Pi's theme tokens, plus plain black and white.

A long branch is cut in its middle, as in the reference, but the cut can leave a gap of up to one letter.

## Screenshots

Made with `npm run screenshots`: English, 1280 × 900, or 390 × 844 with touch for the phone. The provider mark is Pi's own test provider's, since a real one needs a sign-in. To show a running session, its row was set to working after it was opened.

- `docs/screenshots/desktop-dark.png`
- `docs/screenshots/desktop-light.png`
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
- a Pi with thousands of sessions
- Biome, which is not installed here
