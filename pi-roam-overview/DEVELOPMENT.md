# Development guide: Overview

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

Use Node.js 26.15.1 or newer and a running Pi Roam for interactive checks. From this package directory:

```sh
npm ci
npm run check
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm test
CHROMIUM_BIN=/usr/bin/chromium npm run screenshots
```

The usage limits come from `@firstpick/pi-utils`, which Pi Roam bundles into the plugin. To try unpublished changes of it here, install a packed copy; `npm ci` takes the published one again:

```sh
npm pack --pack-destination /tmp ../pi-utils
npm install --no-save /tmp/firstpick-pi-utils-*.tgz
```

Don't link it: tests and Pi Roam are to see what npm ships. Publish `pi-utils` before this package. Until its version in the lockfile is on npm, `npm ci` fails; its entry there has no `integrity` yet, which `npm install` adds after the release. Pi Roam marks a linked plugin with a packed copy as **Needs install**, because the lockfile names another source; **Apply** builds and loads it all the same.

The development lockfile uses the public Pi Roam 1.12.0 SDK. Runtime Pi Roam supplies its own host packages. To live-link the checkout rather than install a copy, follow the [Forge development sync instructions](../DEVELOPMENT.md#pi-roam-plugin-development). To inspect exactly what npm will ship, run `npm pack --dry-run` from the package directory.

Tests that open a terminal run only in a sandbox, since a terminal in a test is a real one. The others leave the machine without a shell for scripts, which also tests the background runs:

```sh
CHROMIUM_BIN=/usr/bin/chromium npm run test:terminal
```

`runScript` asks the session worker for a terminal first (`script-terminal.ts`, `run-script.ts`) and falls back to `scripts.ts`. `terminal.ts` is the same file as in Message Actions, whose [development guide](../pi-roam-message-actions/DEVELOPMENT.md) says what it relies on. Change both; a test compares them.

Browser tests use a throwaway Pi. The overlay finds the transcript by `data-transcript`, which is outside Pi Roam’s plugin API. If that marker changes, the overlay may stop working; the side tab is independent.

## The start screen

`Overview` is held at a workspace: a session, or the place a start screen makes one in. Its server asks the session's worker for a terminal only at a session (`WorkspaceKindOf`); a script started elsewhere runs through `scripts.ts`. A `Card` says which it is by `of`, and moves its folder through `move`.

Pi Roam has no part to add to its start screen, and keeps the picked folder and model to itself. `web/start.tsx` replaces two of its components that draw nothing with themselves plus ours (`web/around.ts`): `LocationCommand`, whose `kind: "start"` props give the place, the folder and the way to pick another, renders the card; `MakeDefaultCommand` gives the model. Models and message boxes are kept by place, so two start screens for the same place on one page would share them; the coding app shows one at a time. Another plugin replacing either conflicts with this one. The card lies over the element marked `data-coding-start` or `data-coding-project` and measures `data-coding-start-composer`. None of this is promised by Pi Roam's docs: if it goes, the card is missing on the start screen and nothing else changes. `start.test.ts` covers it, on Pi Roam 1.10.0 and 1.12.0.

## Commit drafts

For commit drafts, the Overview server checks session Configure and machine Use, reads Git without staging, and calls a server-only object on the session worker. The worker uses the chosen session provider’s revision-bound definition on Pi Roam 1.10 and sends one request without tools or prompt caching. The browser gets the draft, not the patch or provider credentials. Draft collection checks Git attributes before reading a patch when clean filters are configured and rejects configured partial clones. The browser sends a nonblank message directly to the commit action. A blank submission calls the draft action first, then the commit action with the generated message and the original branch and HEAD. A draft error never triggers the commit action. If the commit fails after generation, the form keeps the message for review or retry without another model request. A commit that was made is never an error: `commit` answers it with `unpushed` when its push was refused, failed, never ran or isn't confirmed, so the page closes the form and says so. What an action came to stands at the card's foot, which sticks to its lower edge while the card scrolls. The server compares the checkout before and after committing and inspects the porcelain push result for the branch it meant to send. This is a best-effort check, not a lock against another Git client. The browser fixture uses a loopback model endpoint and local bare Git remotes.

`tryPush` tells a push that the remote refused for being behind (`[rejected]` in the porcelain output, asked for in English) from one a hook refused (`[remote rejected]`). Only for the first, and only where `@{push}` is `@{upstream}`, it fetches.

## New worktrees

The form of a worktree that was sent is kept in `web/worktree-form.ts`, by conversation (on a start screen by place), not in the card. Cards close, open again and can show twice, while the request goes on and moves the session at its end. Until then every card shows that form frozen and offers no other.

## Usage limits

Reading, renewing, waiting and keeping are `@firstpick/pi-utils/usage-limits`, which the Usage plugin shares; its [development guide](../pi-utils/DEVELOPMENT.md#usage-limits) has the rules and why they are so. Each plugin has readings of its own: two that ask for one account in the same minute send two requests. What is left here:

| File | What |
| --- | --- |
| `object.ts` | who may read what, and the machine or the worker to ask |
| `plan-usage.ts`, `worker.ts` | a Google AI plan's allowance, asked by the session's worker |
| `store.ts` | the table `usage-readings`, what of the readings outlasts a restart |
| `web/session.tsx` | which subscription the conversation's model uses, and its rows |

**Google AI.** The server never gets the sign-in: `PlanUsage` has the worker authorize a request to the session's model as a commit draft does, sends its headers to `v1alpha:getUsagePerUserQuota` and answers numbers. The readings keep it by the model provider's id in place of a machine's, so each read first asks the worker whether this session has that provider (`held`): kept numbers may come from another session. Google's public documentation doesn't name the endpoint; oh-my-pi, which Google lists for the plan too, uses it. Antigravity's limits are another quota: on 2027-01-02 one prompt through `agy` lowered them, and the same prompt twice through Pi Roam's plan provider didn't. The page finds the plan by the provider's name, since `SessionModels` has no type; the worker checks the type. `usage-plan.test.ts` covers it with a stand-in provider and endpoint.

`Usage` is `ready` with `at` and, when the last read failed, `failed`. `next` is when the provider is asked again, left out where only the person can help. A page reads every 60 s, and every 15 s while that fails and `next` is less than a minute away; the server answers those without a request until its wait is over. The server keeps an answer of Anthropic's for 5 minutes and one of ChatGPT's for 1, both less 5 s, or every other read would find the old one.

The table `usage-readings` has a row per machine, provider and account hash, with the last good numbers and the failure. A place (machine and provider) is read from it once, then memory is what counts; each change writes the place's rows in one transaction, in order, and a failed write is logged and tried again with the next read. Restored rows pass through `switchTo` like any other, so a stored account that isn't signed in loses its numbers before anything is shown. The store writes nothing for a machine and provider nobody allows, since an answer can come after the last person stopped it. Its cells have schemas of their own: changing one needs a new version, so it isn't the contract's `UsageWindow`.

The times count from when the read reaches the server, so a slow machine or renewal before the request doesn't cost a turn. The page keeps no numbers after **Stop reading the sign-in**, and the server asks again whether they are allowed once a read ends.

## Changes breakdown

The Git snapshot carries a `base.breakdown` with aggregate line counts only. `change-counts.ts` reads the NUL-delimited tracked numstat and matching records for untracked files, discarding an incomplete tail if the shell output reaches its limit. The row and tooltip use the same totals. `parse.test.ts` checks classification and parsing, and `changes.test.ts` checks hover, keyboard focus and opening the Changes pane over a real repository.

## The compared branch

Pi Roam's git backend always takes the default branch, and its Changes pane has no setting or part for another. Two pieces add one:

- `compare.ts` contributes a second backend to `VcsBackends`, in front of `git` and made from it. It replaces `stack` alone, when `pickedBase` finds a pick. Files and patches stay the git backend's, since a range names commits. It is there only while `git` is, so without that one the pane still asks to turn Git on.
- `web/compare.tsx` replaces `ConversationPicker` with itself and a picker beside it. The pane renders that component right above its review, which tells the picker the conversation and where the head is.

`git.ts` keeps the pick in the repository's configuration because a backend gets a machine's environment and a folder, never which machine or session it is. The configuration is untrusted: only a value that is a branch's full ref is passed to Git.

A backend can't name the commit a range starts from: the git backend diffs from the parent of the oldest listed commit. After a merge of the base that is earlier than the merge base, so the pane shows more than the card.

`Git.defaultBranch` stays the automatic one whatever is picked, since **Create PR** is offered by it.

| What isn't promised by Pi Roam's docs | If it goes |
| --- | --- |
| `data-vcs-pane` beside the conversation picker, with `data-vcs-branch` and the base as its second `span` with a `title` | the pane shows its own base's name and no picker |
| `data-vcs-refresh` | a pick shows after the next refresh |
| `data-vcs-scope="branch"` | a pick leaves the pane on Uncommitted |
| The backend's name `git` | picks have no effect in the pane |

`compare.test.ts` covers it, on Pi Roam 1.10.0 and 1.12.0.

## Subagent details

`web/subagent-details.tsx` is the tooltip of a row under Lineage. It shows what the row already holds (`SubagentRow`) and, only while it is open, reads the session's models and the provider's name for the model line. A finished run has no duration there, only when it was last active, because Pi Roam reports a start time for busy runs alone. `lineage.test.ts` covers a running, a finished and a failed run, by pointer and by keyboard. The lockfile's SDK has `shownChoice` and `useFailureWords` for the model and the failure, but Pi Roam 1.10 doesn't export them, so this file does without. The test passes on 1.10.0 and 1.12.0.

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

**On a phone** there is no pane grid, so no controls. The launcher is then a view like any other, from the strip's **+** or the command. What is picked there replaces it, and its tab closes once it is left: closing the tab in view is a move in the history of its own, which would lose the step back to the chat.

**Ctrl+Alt+B in the message box.** Elanor's composer calls `preventDefault` on Ctrl+B, I and U whether or not Alt is held, so Pi Roam's key dispatcher leaves the press alone.

**Side chat.** `side-chat.ts` is the same code as in Cite, whose [development guide](../pi-roam-cite/DEVELOPMENT.md) says what it relies on. Change both; a test compares them.

These aren't promised by Pi Roam's docs. Run the tests after an upgrade.

| What | If it goes |
| --- | --- |
| Items of a group's **+** menu having the role `menuitem`, `data-coding-add-item` or `data-coding-add-thing`, and rendering inside `groupEnd` | a view added to the drawer goes to the panel |
| `data-pane-layout` on a grid | a launcher's letters also work from another session shown on the page |
| Pane ids `side:<part>` and `thing:<id>` in a session's tree | the drawer counts as part of the panel, and the launcher's tab stays open |
| `Components`' value holding the grid's implementation before the replacement | no buttons |

The panel tests run on Pi Roam 1.10.0 and 1.12.0.
