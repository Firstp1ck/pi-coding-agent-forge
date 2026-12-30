# Development guide: Questionnaire

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

Use Node.js 26.15.1 or newer. From this package directory:

```sh
npm ci
npm run check
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm test
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm run screenshots
```

Without the two variables the browser tests are skipped. To live-link the checkout, follow the [Forge development sync instructions](../DEVELOPMENT.md#pi-roam-plugin-development).

## How a call runs

1. `questionnaire` is a direct tool (`direct: true`, `scope: "main"`), given by the nearest `firstpick.questionnaire.tools` thing while its `ask` switch is on. The same part adds the `questionnaire` prompt section, which says when to use it.
2. `execute` checks the questions and parks for no time. Awake again, it raises a `firstpick.questionnaire.questions` request from the call (`raiseAsAgents`), keeps the request's id in the task's memo, and parks on `RequestSettled`.
3. The type is `notice: false`, so the settlement wakes that call and starts no turn. `execute` runs again from the top and returns the answers.
4. `cancel` (Stop) withdraws the request. Durable runs it only for a call that has parked, hence the park before the raise.

Durable looks a sleeping call's tool up by name when it wakes or is stopped. So when the switch goes off, the tool refuses new calls but stays installed until Durable's task graph holds no tool call any more (`src/unfinished.ts`). Turning off the whole plugin takes the tool away at once; its waiting calls then fail.

The tool sets its own output limit, because Durable's default cuts the JSON of long answers.

Raising again from the same call gives the same request, so the tool is `replay: "safe"`. A wake while the type isn't back yet, such as during a plugin reload, parks again.

## Tool contract

Input: `{ questions: Question[] }`, the format of `pi-package-questionnaire` plus `recommended` on an option. An `action: "start"` is accepted and ignored, because that package's skill teaches it.

```json
{
  "questions": [
    {
      "id": "db",
      "label": "Database",
      "prompt": "Which database should the project use?",
      "type": "single",
      "options": [
        { "id": "sqlite", "label": "SQLite", "description": "One local file.", "recommended": true },
        { "id": "pg", "label": "PostgreSQL" }
      ]
    }
  ]
}
```

Output: `{ status: "answered", answers: [{ question, selected: [{ id, label }], other? }] }`, or `status` `declined`, `expired` or `closed` with a `note`.

## Source layout

| File | What it holds |
| --- | --- |
| `src/questions.ts` | Schemas, limits, validation, drafts and the agent's result. Pure. |
| `src/contract.ts` | The tools thing and the request type. |
| `src/worker.ts`, `src/server.ts` | The tool and its prompt section; the switch and the request type. |
| `src/unfinished.ts` | When the tool, once switched off, may go. |
| `src/dock.tsx`, `src/open-questions.ts` | The panel's place above the field; which request it shows, read from the Inbox. |
| `src/form.tsx` | The form for the panel and the sheet, and the card's part in the transcript. |
| `src/docked.ts`, `src/keys.ts` | Which requests have a panel on the page; the commands behind Alt and a digit. |

The request's input and answer are stored, so a changed schema needs a new version of the type with a `migrate`.

## Upgrading Pi Roam

Most of it uses documented extension points. It also relies on these, which Pi's docs don't promise. Run the tests after an upgrade.

| What | Where | If it goes |
| --- | --- | --- |
| `data-composer`, `data-composer-field` and `data-composer-below` in the composer's markup, and that an element placed before the field stays there | `dock.tsx` | no panel; the card offers the form |
| The composer's `below` row keeps its parts mounted at every width | `dock.tsx` | no panel |
| `data-composer-below` names the row that must take no room | `questionnaire.module.css` | a small gap under the composer |

The SDK of Pi Roam 1.10.0 is no longer on npm. To test against it, put the `node_modules` of an installed 1.10.0 into a temporary copy of this package and its `dev/pi-roam` neighbor, and add the matching `@esbuild/<platform>` package there.

Tests use a scripted provider, not a real model. How reliably a real model picks the questionnaire over asking in prose is not measured.
