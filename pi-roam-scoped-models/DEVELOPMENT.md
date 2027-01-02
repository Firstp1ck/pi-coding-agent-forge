# Development guide: Scoped Models

Contributor-only implementation, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

Use Node.js 26.15.1 or newer. From this package directory:

```sh
npm ci
npm run check
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm test
CHROMIUM_BIN=/usr/bin/chromium npm run screenshots
```

To link the checkout into a Pi, follow the [Forge development sync instructions](../DEVELOPMENT.md#pi-roam-plugin-development).

## Parts

| File | What |
| --- | --- |
| `src/models.ts` | the providers' models as the picker lists them, the search, and the changes to the favorites; pure |
| `src/levels.ts` | the thinking levels of a model; pure |
| `src/terminal-scope.ts` | Pi's `enabledModels` matched with the offered models; pure |
| `src/own.ts` | the `favorites` preference and the remote object `TerminalScope` |
| `src/server.ts` | declares the preference, and reads Pi's settings file for an owner |
| `src/web/picker.tsx` | the button in its three looks, and the popover |
| `src/web/window.tsx` | the window: search, list, keys |
| `src/web/rail.tsx`, `levels.tsx`, `scope-offer.tsx` | its side, its levels, and the offer while it is empty |
| `src/web/choices.tsx`, `commands.tsx` | the models in the command menu |
| `src/web/favorites.ts` | the stored favorites, and a change shown before it is saved |

## What it replaces

Pi Roam's page has component tokens for its model controls. This plugin replaces three of them:

| Token | Why |
| --- | --- |
| `ModelPicker` | the picker. A replacement gets the picker's props and no way to draw the original, so this one has to cover every variant (`ghost`, `field`, `rows`), reading only, loading, and no model |
| `ModelChoices` | the models of **Set default model…** |
| `ModelCommands` | the handlers of **Change model…** and **Thinking level…**. The original draws its own list for the first, not `ModelChoices` |

`ModelCommands` names Pi Roam's commands by their IDs, `pi.providers.change-model` and `pi.providers.thinking-level`, which its contract doesn't export. `tests/page.test.ts` fails if the first one changes.

The button keeps the attributes `data-providers-picker` and `data-providers-model-trigger` of the original, as Pi Roam's composer styles the first.

Pi Roam 1.12.0 is the oldest version that works: earlier ones don't say which thinking levels a model has. After an upgrade, compare `ModelPickerProps` and `ModelCommandsProps` in its providers plugin with what is used here.

## The window

- The list is Elanor's `SearchableDropdown`, inline, with the search's own results as `filteredItems`. Base UI would close or clear on a choice, so clicks and Enter are handled here.
- The picker's keys are commands handled with `useCommand` in the popover's scope, so Pi Roam's dispatcher runs them, keys of two steps too. The search field, the side and the levels ask `useCommandTakes` and leave such a press alone, as they would take an arrow first.
- The commands are handled only while the focus is in the window. Otherwise the command menu, opened from the picker, would list them, and a pick there would run after the window closed.
- Base UI marks a place in the list, not a model. After a move, the window sends the list an arrow key so the mark follows the model.
- The preference is stored whole. `useFavorites` makes each change from the one before, also when that isn't saved yet, and sends them one after the other. A star is announced once its change is saved.
- `useFavorites` is held by the button, not by the window. Otherwise the window would open before the favorites are known.

## Access

`TerminalScope` admits owners only (`admitOwner`), since it reads a file of the account the server runs as. It answers the `enabledModels` strings and nothing else of the file. A file that is missing or can't be read counts as empty.

## Design

The arrangement of the window follows [T3 Code](https://github.com/pingdotgg/t3code) (MIT License, Copyright (c) 2026 T3 Tools Inc.). The code here is written anew. It differs on purpose in three points: the side stays in place during a search, Right goes to the levels without choosing the marked model, and favorites have an order of their own.
