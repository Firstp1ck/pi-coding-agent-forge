# Development guide: Overview

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

Use Node.js 26.15.1 or newer and a running Pi Roam for interactive checks. From this package directory:

```sh
npm ci
npm run check
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm test
CHROMIUM_BIN=/usr/bin/chromium npm run screenshots
```

The development lockfile uses the public Pi Roam 1.12.0 SDK. Runtime Pi Roam supplies its own host packages. To live-link the checkout rather than install a copy, follow the [Forge development sync instructions](../DEVELOPMENT.md#pi-roam-plugin-development). To inspect exactly what npm will ship, run `npm pack --dry-run` from the package directory.

Tests that open a terminal run only in a sandbox, since a terminal in a test is a real one. The others leave the machine without a shell for scripts, which also tests the background runs:

```sh
CHROMIUM_BIN=/usr/bin/chromium npm run test:terminal
```

`runScript` asks the session worker for a terminal first (`script-terminal.ts`, `run-script.ts`) and falls back to `scripts.ts`. `terminal.ts` is the same file as in Message Actions, whose [development guide](../pi-roam-message-actions/DEVELOPMENT.md) says what it relies on. Change both; a test compares them.

Browser tests use a throwaway Pi. The overlay finds the transcript by `data-transcript`, which is outside Pi Roam’s plugin API. If that marker changes, the overlay may stop working; the side tab is independent.

For commit drafts, the Overview server checks session Configure and machine Use, reads Git without staging, and calls a server-only object on the session worker. The worker uses the chosen session provider’s revision-bound definition on Pi Roam 1.10 and sends one request without tools or prompt caching. The browser gets the draft, not the patch or provider credentials. Draft collection checks Git attributes before reading a patch when clean filters are configured and rejects configured partial clones. The browser sends a nonblank message directly to the commit action. A blank submission calls the draft action first, then the commit action with the generated message and the original branch and HEAD. A draft error never triggers the commit action. If Git fails after generation, the form keeps the message for review or retry without another model request. The server compares the checkout before and after committing and inspects the porcelain push result for the branch it meant to send. This is a best-effort check, not a lock against another Git client. The browser fixture uses a loopback model endpoint and local bare Git remotes.

## Changes breakdown

The Git snapshot carries a `base.breakdown` with aggregate line counts only. `change-counts.ts` reads the NUL-delimited tracked numstat and matching records for untracked files, discarding an incomplete tail if the shell output reaches its limit. The row and tooltip use the same totals. `parse.test.ts` checks classification and parsing, and `changes.test.ts` checks hover, keyboard focus and opening the Changes pane over a real repository.

## Drawer, panel and surfaces

| Part | Where | What |
| --- | --- | --- |
| Buttons and commands | `web/floating.tsx` | `TitleBarItem`s after the overview's; tell the grid the session |
| Which pane belongs where | `web/panels.ts` | `partsOf`, `intoPanel` (pure), the stored choice, and the channel between buttons and grid, by the area's key |
| Hiding | `web/pane-layout.tsx` | replaces the `PaneLayout` token |
| Launcher, Browser | `web/surfaces.tsx`, `web/browser.tsx`, `web/facts.ts` | side entries of `SessionParts`, and what they read while shown |
| Browser addresses | `web/local-url.ts`, `web/approved.ts` | which are allowed, how the page's address names one (base64url: Pi's server refuses `%2F`), and which the person opened |
| Side chat | `side-chats.ts`, `side-chat.ts` | an object on the session's worker, which the page calls |

**Hiding.** Pi Roam's grid takes no room for a pane its tree names but its host doesn't list. The replacement renders the grid it found in `Components`, minus the hidden panes, so the tree, its sizes and the history stay Pi Roam's. The token has no `BuiltIn` prop, so the original is taken from the registry before the replacement is contributed. Another plugin that replaces `PaneLayout` conflicts with this one. A new view that Pi Roam puts beside the terminals alone is moved to the panel, unless the person picked it from that group's **+** menu, whose clicks the replacement notes. What is new is read against a stored list of the panes drawn last, so a view named by a link counts too.

**Side chat.** `side-chat.ts` is the same code as in Cite, whose [development guide](../pi-roam-cite/DEVELOPMENT.md) says what it relies on. Change both; a test compares them.

These aren't promised by Pi Roam's docs. Run the tests after an upgrade.

| What | If it goes |
| --- | --- |
| Items of a group's **+** menu having the role `menuitem`, `data-coding-add-item` or `data-coding-add-thing`, and rendering inside `groupEnd` | a view added to the drawer goes to the panel |
| `data-pane-layout` on a grid | a launcher's letters also work from another session shown on the page |
| Pane ids `side:<part>` and `thing:<id>` in a session's tree | the drawer counts as part of the panel, and the launcher's tab stays open |
| `Components`' value holding the grid's implementation before the replacement | no buttons |

The panel tests run on Pi Roam 1.10.0 and 1.12.0.
