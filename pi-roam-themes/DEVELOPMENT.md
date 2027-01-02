# Development guide: Themes

Contributor-only implementation, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

Use Node.js 26.15.1 or newer. From this package directory:

```sh
npm ci
npm run check
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm test
CHROMIUM_BIN=/usr/bin/chromium npm run test:terminal
CHROMIUM_BIN=/usr/bin/chromium npm run screenshots
```

`test:terminal` opens a real terminal, so it runs only in the [sandbox](../dev/pi-roam/sandbox.sh), which needs Linux with bubblewrap.

To link the checkout into a Pi, follow the [Forge development sync instructions](../DEVELOPMENT.md#pi-roam-plugin-development).

## Parts

| File | What |
| --- | --- |
| `src/color.ts` | mixing and contrast on `#rrggbb`; pure |
| `src/pi-theme.ts` | the 21 colors of a theme, and Pi's theme files read and written; pure |
| `src/tokens.ts` | those colors as Pi Roam's CSS variables, and the style sheet; pure |
| `src/draft.ts` | the colors of a theme being made, for each mode apart; pure |
| `src/palettes.ts` | generated from `pi-package-themes-bundle/themes` |
| `src/theme.ts` | the stored shape, Pi Roam's own colors, which themes share a card |
| `src/look.ts` | what a person chose, and the sheet from it |
| `src/own.ts` | `Mine`, the remote object of a person's look and own themes |
| `src/server.ts`, `src/store.ts` | serves and stores them |
| `src/head.ts` | the script in every page's head |
| `src/web/look-hold.tsx` | puts the sheet into the page |
| `src/web/appearance.tsx`, `theme-editor.tsx`, `font-field.tsx`, `preview.tsx` | the section in the person's settings |
| `src/web/tried.ts` | what is shown before it is saved |
| `src/web/mine.ts` | what is stored, once it is known, and the ways to change it |

## How the page gets its colors

Pi Roam has no interface for themes. Its Theme preference is System, Light or Dark, and writes `data-color-scheme` on `<html>`. Every color is a `--semantic-color-*` variable of its design tokens.

The plugin adopts one constructed style sheet that sets those variables for light and for dark. The page's CSP refuses a `<style>`. Its selectors repeat `:root` to win over the page's own. Code needs nothing more, as its highlighter writes the same variables.

- **Before the first paint,** the head script adopts the sheet that `localStorage` has. The hold takes over the same sheet, found on `window` under the storage key.
- **Until `Mine` answers,** the hold changes nothing and the section shows nothing. A browser with no kept sheet shows Pi Roam's own colors for that long, as the page isn't held back.
- **Terminals** read the page's text and canvas when `data-color-scheme` is written, and measure their font when `[data-terminal-screen]` changes its size. After a change, the hold writes the same scheme again and makes the screens a quarter of a pixel shorter for a frame.
- **The browser's bar** has `theme-color` tags that the chrome plugin writes. The hold puts the canvas's color in them and keeps what was there.

One text color is used on every strong fill (`text-on-primary-fill`). `tokensOf` picks it for the accent, then moves the other fills until it can be read on them.

The Thread Sidebar plugin mixes a near-black surface and brings its own font, so the variables above don't reach those. The sheet also sets variables for it: `--firstpick-theme-sidebar`, `--firstpick-theme-sidebar-quiet`, `--firstpick-theme-sidebar-selected` and `--firstpick-theme-sidebar-selected-edge` with a theme, and `--firstpick-theme-font` with an interface font. Neither package depends on the other. `tests/sidebar.test.ts` runs both together, as the names are written in each.

The quiet text is checked on the tints of a diff as well, as Pi Roam writes its line numbers in it. What Pi Roam mixes from a variable itself, such as the time beside a message (88 % quiet text in the canvas), isn't checked.

Above 100 %, `stronger` moves a color toward black or white, whichever is further from what it stands on. Mixing it with the theme's text instead can lower its contrast.

`near` keeps the sidebar and the fills where black or white text can be read, for themes made of colors that don't go together. `tests/tokens.test.ts` checks 3,000 made-up themes.

## Storage

Pi Roam's preferences replace a value whole, so two pages would undo each other's changes. The plugin has a store of its own instead: a row per person for the look, and one per theme.

| Method of `Mine` | What it does |
| --- | --- |
| `change(part)` | merges a part of the look |
| `keep({ themes, look })` | adds or changes themes and merges the look, in one transaction. A theme that is for the other mode now leaves the place it still has. Refuses more than 60 themes, and one whose mode isn't its background's |
| `remove({ id })` | deletes a theme and takes it out of the look |

An agent is refused. The rows of a person removed from the Pi are deleted. A page sends its changes one after the other. A slider is stored when it is let go, and a font's name when its field is left. If a change is refused after the settings were closed, the page goes back to what is stored without a message.

## Palettes

`npm run generate` writes `src/palettes.ts` after a change to the theme bundle, and `npm run check` fails if it differs. To put two new themes on one card, add them to `PAIRS` in `src/theme.ts`.

A saved file has the theme's own name in `vars` as `pi-roam-name`, because Pi refuses members it doesn't know and any `/` in `name`. No color uses the variable. It counts only while `name` is still the one made from it.

The canvas is the bundle's `cardBg` and the sidebar its `pageBg`, as in the Web UI.

## After a Pi Roam upgrade

`tests/tokens.test.ts` compares the variables with the installed Pi Roam's. It fails for a variable that is gone, and for a new color that is neither set nor listed in `LEFT`. To check another version:

```sh
TOKENS=/path/to/@earendil-works/design-tokens/dist/pi/tokens.css npm test
```

If Pi Roam gets an interface for themes, use it and drop the sheet, the head script and the terminals' nudge.

## Design

The arrangement of the page, the balls and the miniature follow [T3 Code](https://github.com/pingdotgg/t3code) (MIT License, Copyright (c) 2026 T3 Tools Inc.). The code here is written anew. T3 Code's glass opacity, panel and chat widths and thread details are left out, as Pi Roam's page has nothing they could change through this plugin.
