# Development guide: Cite

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

Use Node.js 26.15.1 or newer and a running Pi Roam for interactive checks. From this package directory:

```sh
npm ci
npm run check
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm test
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm run screenshots
```

The development lockfile uses the public Pi Roam 1.12.0 SDK. Runtime Pi Roam supplies its own host packages. To live-link the checkout rather than install a copy, follow the [Forge development sync instructions](../DEVELOPMENT.md#pi-roam-plugin-development). To inspect exactly what npm will ship, run `npm pack --dry-run` from the package directory.

## Upgrading Pi Roam

Most of it uses documented extension points: a mention type of its own, a composer part, a worker object and the exported session and subagent contracts. It also relies on these, which Pi's docs don't promise. Run the tests after an upgrade.

| What | Where | If it goes |
| --- | --- | --- |
| `data-transcript-answer`, `data-transcript-markdown`, `data-attach-drop` in the transcript's markup | `answers.ts` | no toolbar |
| Pi's transcript answers the page's copy event with its chips' words, and `data-tex` holds a formula's TeX | `answers.ts` | chips and formulas are cited as they are drawn |
| Durable's agent document (`AgentDoc`), which Pi's harness writes from the settings | `side-chat.ts` | no side chats |
| The composer's `below` row keeps its parts mounted on a phone, and `data-composer-below` names it | `citing.tsx`, `cite.module.css` | no toolbar, or a small gap under the composer |
| Chips stand in the prompt in the draft's order | `chip.tsx` | the pencil does nothing |
| Pi reads 20 mentions per message | `own.ts` | a citation past the limit reaches the agent as its words alone |
| `beforeTool` hooks run for a script's calls too, and a throw blocks the call | `side-chat.ts` | a side chat could run a tool before its tools are checked |
| A fork owned by a finished background task keeps working, as Pi's own subagents do | `side-chat.ts` | no side chats |

The citation's data is stored in drafts and messages, so its schema may only grow by optional fields.

Tests use a scripted provider, not a real model. The browser tests require both variables above; otherwise only non-browser tests run. See the [original verification](docs/verification.md).
